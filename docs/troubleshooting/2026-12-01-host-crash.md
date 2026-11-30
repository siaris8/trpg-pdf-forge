# 2026-12-01 上传 PDF 直接报错 / 宿主崩溃：诊断与修复（3.1.1）

## 1. 结论

这次不是模型目录请求的问题，而是 **上传被提前拒绝 + 流式请求体没读完**：

1. 文件名 `Batman - Gotham City Chronicles RPG - Quickstart (...) -3.pdf` 长 **125 字符**；
2. `displayName()` 把文件名一律截到 120 字符，**把 `.pdf` 扩展名也截掉了**；
3. `saveUpload()` 的「源文件必须是 PDF」校验因此误判，返回 415；
4. 该 415 在读取请求体**之前**就返回了；上传路由是 `requestBody: 'streaming'`；
5. DSH 连接层对「handler 返回时仍未读完」的 streaming 请求执行 `req.destroy()`；
6. Node 24 的 webstream 适配器把这次 premature close 抛成**不可捕获的 AbortError**，宿主 exit 1；
7. 桌面端把宿主退出显示成崩溃报告，项目已建但 `source/source.pdf` 永远为空。

日志里那行 `[llm-deepseek-api-key] model listing ... loaded 2 model(s)` 只是 stderr 的最后一行，
不是崩溃原因（早前据此做的「模型目录刷新」推论是错的，已在本机回退为默认值可保留，见 §6）。

## 2. 复现链（对应代码）

| 步骤 | 位置 | 行为 |
| --- | --- | --- |
| 1 | `server/util.mjs` `displayName()` | `base.slice(0, 120)`，125 字符名变成 `…z-lib.sk)-` |
| 2 | `server/store.mjs` `saveUpload()` | `isPdfName(name)` 为 false → `httpError(415)`，此时请求体一个字节都没读 |
| 3 | `server/routes.mjs` | `/api/trpg-studio/upload` 注册为 `requestBody: 'streaming'` |
| 4 | DSH `dsh-client-connection` | `Request` 由 `Readable.toWeb(req)` 构造；handler 返回后 `requestUnread` 为 true → `req.destroy()` |
| 5 | Node 24 `internal/webstreams/adapters` | `IncomingMessage.onclose` → `handleKnownInternalErrors` 抛出 `AbortError`（cause `ERR_STREAM_PREMATURE_CLOSE`）→ 未捕获 → exit 1 |

所以现象是：**只有这个 PDF 失败**（文件名超长），其他短名 PDF 正常；失败的同时整个 DSH 退出。

## 3. 为什么不是「这类 PDF 无法导入」

PDF 本身完全正常：`%PDF-1.7` 头、27.6 MB、150 MB 限额以内。
修复后直接用 `saveUpload()` 实测同一文件：**28,984,757 字节，79 ms 上传成功**。
限制只与「文件名长度」有关，与 PDF 内容 / 页数 / 加密无关。

## 4. 修复（3.1.1）

- `displayName()`：截断时保留扩展名（`stem(120 - ext.length) + ext`），长文件名仍然以 `.pdf` 结尾。
- 新增 `assertUploadName()`：统一校验类型；上传路由在**碰请求体之前**先校验，失败也能安全收尾。
- 上传错误的兜底：`drainBody()` 在返回 4xx 前把剩余请求体读到 EOF，DSH 不再 destroy 未读完的流。
- 超限上传（`>150 MB`）不再中途 `throw`，而是继续读到 EOF 再报 413；写盘失败也先读完再抛。
- 回归测试：长文件名保留扩展名、超限流被完整消费（94 项全部通过）。

## 5. 验证

```powershell
cd D:\Ttrpg插件发布\trpg-pdf-forge-github\trpg-pdf-forge
node --test test/*.test.mjs   # 94 pass
```

重启 DSH 后，重新选这个 PDF 建项目即可；不需要压缩或改名（改名也能用，但已无必要）。

## 6. 仍然存在的上游问题

- Node 24 / Electron 44 里，被 abort 的 HTTP 流会抛出**不可捕获**的 `AbortError`（同类问题见
  [nodejs/node#64120](https://github.com/nodejs/node/issues/64120)）。插件侧已避免「主动放弃请求体」，
  但客户端中途断线（关窗口、取消上传）仍可能触发；根治要等 DSH / Node 升级。
- 本机曾把 `modelsMaxAgeMs` 调成 86400000（24h）以减少 `/models` 刷新，这与本次崩溃无关，可保留；
  想恢复默认 10 分钟就把 `%USERPROFILE%\.dsh\profiles\desktop\cordis.patch.yml` 里对应条目删掉。
