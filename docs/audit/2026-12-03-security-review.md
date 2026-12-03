# 2026-12-03 插件安全与优化审计（3.1.3）

审计范围：`trpg-pdf-forge/` 的 Host 路由与存储（`server/*.mjs`）、Client（`client.js`）、
项目内资产脚本（`assets/*.py`、`render-pdf.mjs`、`run-python.mjs`）。只读审计 + 回归测试验证。

## 威胁模型

- 恶意 PDF 文本经 Agent 进入页 JSON / 术语表 / 车卡数据（prompt injection 的下游产物）。
- 他人分享的项目目录（含可写的 `.trpg/ASSETS.json`、符号链接）。
- 本机其他进程（渲染期间的浏览器调试接口）。
- Agent 本身拥有全盘权限：本插件的加固是**纵深防御**，不是沙箱；DSH 网关鉴权与 Node 上游
  `AbortError` 缺陷不在本插件修复范围。

## 发现与处置

| # | 级别 | 位置 | 问题 | 处置（3.1.3） |
|---|---|---|---|---|
| 1 | 高 | `assets/build-book.py` | `esc()` 用 `quote=False` 却用于 `alt` 属性；`id/class/style/widths/align/height/display.style` 未转义拼进属性 → 属性逃逸注入脚本，headless Chrome 以 `file://` 执行 | `esc(quote=True)`；结构字段白名单校验（不合法报 ERROR）；`display.style` 属性白名单且禁 `url(/expression(/javascript:/@` |
| 2 | 高 | `server/assets.mjs` | 升级按项目内可写 manifest 的 key 做 `fs.rm`，`../../…` 可删项目外文件 | 所有 manifest key 经 `safeJoin(trpg, rel)`，非法 key 跳过并计 `skipped` |
| 3 | 高 | `build-book.py rel()` | 图片 `src` 接受绝对路径/UNC/scheme → 任意本地文件或网络资源进交付 PDF | 拒绝绝对/UNC/scheme；`commonpath` containment；`validate_spec` 校验存在性 |
| 4 | 高 | `export-glossary.py`、`sheet_style.py`、`pregens.py`、`sheet-check.py` | CSV 公式注入（`= + - @` 开头）；xlsx 文本被 openpyxl 当公式；检查只拦 `#REF!/#VALUE!` | CSV 危险前缀加 `'`（`formulaGuarded` 计数）； prose 单元格强制 `data_type="s"`；`data_row` 仅放行安全公式；检查新增网络/命令函数 ERROR |
| 5 | 中 | `store.mjs` / `sheet-store.mjs` file stat | 目录级符号链接可让 file 路由读项目外文件 | `containedFileStat`：realpath 后 containment 校验 |
| 6 | 中 | `config.mjs` + `?cwd=` | 任意绝对路径成为项目根 → 任意目录写入 | `validatedWorkspace`：仅接受 registry/sessions/已知 roots 的工作区，否则回退 |
| 7 | 中 | 两套 routes `bodyJson` | chunked 无 content-length 时先整读后检查 | `readJsonBody` 流式累计，超 1 MiB 立即 413 |
| 8 | 中 | `render-pdf.mjs` | `--remote-debugging-port=0` 渲染期间本机无鉴权 CDP | 改 `--remote-debugging-pipe`（fd3/fd4，`\0` 分隔），`Target.attachToTarget` 会话化 |
| 9 | 低 | `build-book.py` | `int(blank/marks/impair)` 坏值崩溃 | `count_value` 夹取 + `validate_spec` 报 ERROR |
| 10 | 低 | `util.mjs displayName` | Windows 保留设备名、结尾点/空格 | 设备名前缀 `_`；去结尾点/空格；截断保留扩展名 |
| 11 | 低 | `.upload/*.part` | 崩溃残留无清理 | `purgeStaleUploads`：load 时清理 mtime > 1 h 的 part |
| 12 | 低 | `sheet-check.py` | 上传 xlsx zip 炸弹 | 解压尺寸 > 200 MB 直接 ERROR |
| 13 | 优化 | `roots.mjs` | 每次 list 重写 roots 文件 | 内容不变不写盘；session 目录扫描 5 s 缓存 |
| 14 | 优化 | `assets.mjs` | `ready` Map 无上限 | >512 清空；`configureAssets` 清空 |
| 15 | 优化 | 两套 routes list | 4 s 轮询每次全量 stat | 2 s TTL 缓存，mutation 成功后 bust |
| 16 | 优化 | 回收站 | 无占用信息 | `listTrash` 返回 `bytes`，UI 显示；**不自动删除** |

## 已确认良好的既有防护（未改动）

- `safeJoin` 词法防穿越；`safeProjectId` / `TRASH_ID` 正则。
- file 路由 `.html` 强制 `text/plain` + `x-content-type-options: nosniff`。
- 流式上传被拒绝前 drain 请求体（3.1.1），避免 DSH destroy 未读流触发 Node 不可捕获 `AbortError`。
- `run-python.mjs` 无 shell spawn；`render-pdf.mjs` 头/脚模板转义。
- Client 无 `innerHTML` / `dangerouslySetInnerHTML`；`window.open` 均 `noopener`。
- 上传大小限额（PDF 150 MB / 术语表与图片 20 MB / 车卡源 50 MB）与魔数校验。

## 回归测试（107 项）

- `build-book.test.mjs`：alt 引号逃逸被转义；widths/align/class/id/style/图片路径/计数坏值报 ERROR。
- `assets.test.mjs`：伪造 manifest 的外部 key 升级后不删外部文件。
- `store.test.mjs`：目录 junction 逃逸 404；设备名/结尾点规范化；stale part 清理。
- `routes.test.mjs`：未知 `?cwd=` 回退且不建目录；chunked 超 1 MiB 413。
- `sanitize.test.mjs`：CSV 前缀防护；xlsx 文本/安全公式类型；网络公式与 zip 炸弹 ERROR。
- `render-pdf.test.mjs`：pipe 渲染冒烟（无 Chrome 时 skip）。

## 残留风险（接受）

- PDF 内容对 Agent 的 prompt injection 本身无法由插件消除；任务书与门禁（PROOF/NAME/TITLE）是缓解。
- 客户端中途断线仍可能触发 Node 上游 `AbortError`（见 `docs/troubleshooting/2026-12-01-host-crash.md`）。
- `--no-sandbox` 保留：部分 Windows 环境 headless 沙箱不可用；渲染输入已按上表加固。
