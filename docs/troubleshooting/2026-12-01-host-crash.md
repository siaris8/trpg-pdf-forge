# 2026-12-01 桌面端宿主崩溃诊断（插件"上传/安装"报错）

## 1. 结论

这次报错 **不是 trpg 插件的内容或打包问题**，也 **没有任何一次真正的插件安装操作被执行**。

崩溃发生在 DSH 宿主的 Node 运行时里：一个 HTTP 响应体读到一半时连接被提前关闭（或请求被 abort），
Node 的 webstreams 适配器把 `AbortError` **当作同步异常抛出**，绕过了 `fetch()` 的 promise 拒绝通道，
于是成为 `uncaughtException`，宿主以 exit code 1 退出；桌面端把"宿主退出"呈现为操作失败。

- 崩溃时间：`2026-12-01 00:42:13`、`00:43:12`（本地时间），两次 `host exited with 1`。
- 当前实例 `00:43:36` 启动后稳定运行。
- 崩溃日志：`%APPDATA%\@deepseek-ai\dsh-desktop\logs\crash-2026-11-30T16-43-12-068Z-host.log`
- 堆栈关键帧：
  ```
  dsh: fatal uncaught exception: AbortError: The operation was aborted
      at handleKnownInternalErrors (node:internal/webstreams/adapters:121:14)
      at IncomingMessage.<anonymous> (node:internal/webstreams/adapters:514:13)
      at IncomingMessage.onclose (node:internal/streams/end-of-stream:264:16)
      cause: Error [ERR_STREAM_PREMATURE_CLOSE]: Premature close
  ```

这是 Node 的已知问题类型（webstream 适配器抛出的异常无法被捕获），参见
[nodejs/node#64120 "Uncatchable exception from webstream adapter"](https://github.com/nodejs/node/issues/64120)。
当前桌面端版本 `@deepseek-ai/dsh-desktop 0.2.2-rc.1`，Electron 44.7.0 / Node 24.21.0。

## 2. 证据

| 证据 | 说明 |
| --- | --- |
| 插件操作日志最后一条是 `2026-11-19 18:58:11` | 今天没有任何 `install/remove/enable` 记录，说明"上传"没有进入 plugin-manager 流程 |
| 崩溃 stderr 里 `[llm-deepseek-api-key] model listing` 出现 24 次（第一次崩溃） | 模型目录在反复重新拉取，每次都留下一个在途 fetch |
| `[dsh-cost-meter] OpenRouter ... aborted due to timeout` 出现 4 次 | 同一时段还有别的请求被 abort，进一步放大触发概率 |
| 崩溃前 1 秒 `~/.dsh/trpg-studio-roots.json` 有写入 | 只是面板打开了工作区根列表，随后宿主被无关的 fetch abort 带崩 |
| 同一时间 `profile/package.json` 未变化 | 安装没有改动依赖，佐证没有真正安装 |

## 3. 与 trpg 插件的关系

无关。插件宿主侧只注册 HTTP 路由、读写项目文件，不发网络请求；崩溃堆栈里也没有插件的任何一帧。
当时插件两半都是加载成功的：

- Host：`include:trpg-studio`（`@local/mystery-atelier-ui`）
- Client：`sidebar.panellist` 的 `trpg-studio`、`trpg-sheets` 两个入口均为 `active`
- 版本 3.1.0，测试 92 项通过

## 4. 处理方案

### 现在

1. 不需要卸载/重装插件。当前宿主已恢复，插件可用。
2. 如果侧栏没有出现「翻译工坊」，重启 DSH 即可（Host 代码改动必须重启，刷新页面不够）。

### 降低复发（按成本从低到高）

1. **升级桌面端**：nightly feed 已有 `0.2.2-rc.5`（当前是 rc.1），新版本可能已带 Node 侧修复。
2. **减少后台请求**：在 `cordis.patch.yml` 给 `llm-deepseek-api-key` 设 `modelsMaxAgeMs: 86400000`（一天），
   把 `/models` 刷新从 10 分钟一次降到一天一次。**不要写 0**：`0` 只关闭定时器，
   `view()` 里的 `now - settledAt >= maxAgeMs` 会让每次访问都触发一次刷新，反而更频繁。
   本机已在 `%USERPROFILE%\.dsh\profiles\desktop\cordis.patch.yml` 应用该值，重启 DSH 后生效。
3. **临时停用 `dsh-cost-meter`** 观察一两天：它的 OpenRouter 价格请求会主动 abort，是同类崩溃的高发点。
4. 安装/更新插件时，避免同时频繁打开模型选择器、统计页等会触发模型目录读取的界面。

### 根治

向 DSH 反馈：宿主应对 `uncaughtException` 中的 `ABORT_ERR`（webstream 适配器抛出的 AbortError）
做收敛，或升级到修复该问题的 Node/Electron 版本。附上上面的日志与堆栈即可复现定位。

## 5. 包的问题（顺带修掉）

这次还发现发版脚本会把插件目录里的 `trpg-projects/`（手动示例脚本或 `node --test` 无参数时生成的）
一起打进 zip。已处理：

- `test/make-demo-project.mjs`：检测到 `NODE_TEST_CONTEXT` 直接退出，避免被测试运行器执行；
- `.gitignore`：忽略插件目录下的 `trpg-projects/`、`trpg-sheets/`；
- `tools/export-test-package.ps1`：打包前从暂存目录剔除 `trpg-projects`、`trpg-sheets`、`node_modules`；
- 同时新增 `npm pack` 产物 `local-mystery-atelier-ui-<版本>.tgz`：这是 DSH 可直接安装的 bundle
  （zip 仍然是给人解压/分发的测试包）。

## 6. 复现与验证

```powershell
# 崩溃日志
Get-ChildItem "$env:APPDATA\@deepseek-ai\dsh-desktop\logs" | Sort-Object LastWriteTime -Descending | Select-Object -First 5

# 插件是否加载
# 在 DSH 里执行 cordis_inspect_query → host/Config → name=@local/mystery-atelier-ui
```
