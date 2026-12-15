# TRPG 翻译工坊

**DeepSeek Harness 插件**：把一份 TRPG 模组 PDF 变成一本可读的中文排版书，另附一个独立的 Excel 人物卡面板。

当前版本 **3.6.0**（插件页标题旁会显示版本号） · 开发者：希亚蕾丝

📦 **[下载最新版 v3.6.0](https://github.com/siaris8/trpg-pdf-forge/releases/latest)**：`local-mystery-atelier-ui-3.6.0.tgz`（DSH 插件页可直接安装）或完整测试包 zip，均附 SHA-256。

![Excel 车卡示例](sheet-demo-project/sheet-demo-preview.png)

## 它做什么

工坊不直接翻全篇。它先把资料整理成项目，生成一份只讲当前阶段的任务书，让 Agent 先做「预览页 + 难页」；你审核通过后再继续全篇。

- 上传模组 PDF，可选上传术语表；首轮只产出 `out/pass1/preview.pdf/png` 与 `hard.pdf/png` + `REPORT.md`。
- 源语言支持**英语 / 德语 / 波兰语** → 中文：保留 ä ö ü ß 与 ą ć ę ł ń ó ś ź ż，带对应语言的术语表、整段残留检测和校对清单。
- **书名权威**：`work/TITLE.json` + `title.py` 管住书名，封面、页眉、TOC、书签、报告、术语表用同一个译名；新项目书名未核实不能构建。
- **译名一致性**：术语表分 `name` / `place` / `organization` / `title` 类别，`name-check.py` 检查冲突。
- **成本优先的批次上下文**：每批起新 subagent，主会话只留摘要；正文默认不读整页图（每批 ≤2 张），整批写一个 bundle 再拆分，每 10 页目标 ≤30 steps。
- 「纸本档案」版式：奶油纸、黑墨、金线、红色菱形、深表头表格、朗读框、规则条、便签、数据块。
- 表格优先：人物卡、武器/护甲、法术/能力、随机表、房间钥匙优先做表；原卡难以表格化时保留原图到附录。
- 术语门禁：英文特技/道途清单、原型名不一致、术语表缺条目会直接阻断。
- 全书 PDF 书签（WPS/Adobe 可展开），A4 打印、0 Type3 检查。
- 报告类 JSON（QA、书签、图片清单）只写**相对路径**，项目目录可以整个搬走或分享。
- 侧栏另有独立实验面板 **Excel 车卡**：生成带资源、车卡步骤、公式和固定版式的 `.xlsx`；自动识别 Quickstart / 模组里的**预设角色**（pregen / NPC），≤8 张合成一个工作簿，>8 张拆成多文件 + 索引，空白人物卡与预设卡分开。

详细说明见 [`trpg-pdf-forge/README.md`](trpg-pdf-forge/README.md)，阶段与门禁见 [`assets/WORKFLOW.md`](trpg-pdf-forge/assets/WORKFLOW.md)。

## 版本与更新报告

- 更新日志：[`CHANGELOG.md`](CHANGELOG.md)
- 2.0.1 → 2.2.0 详细报告：[`docs/UPDATE-REPORT-2.2.0.md`](docs/UPDATE-REPORT-2.2.0.md)（预设卡、德语 / 波兰语源、工作区目录修复）
- 3.0.0 更新报告与 10 页试点数据：[`docs/3.0.0-report/`](docs/3.0.0-report/)
- 2.3.0 / 3.0.0 / 3.0.1 / 3.0.2 / 3.0.3 / 3.1.0 / 3.1.1 / 3.1.2 / 3.1.3 / 3.2.0 / 3.3.0 / 3.4.0 / 3.5.0 / 3.6.0 的改动见更新日志（成本优先批次、书名权威、相对路径报告、按工作区建项目、术语条目统一、排版形状通用化与资产升级）

## 仓库结构

```
trpg-pdf-forge/         插件本体（安装这个目录）
  index.js  client.js    Host / Client 入口
  server/                工坊后端（项目、路由、批次、回收站、资产升级）
  assets/                排版脚本、模板、演示样张、文档
  test/                  118 项 node:test 测试
sheet-demo-project/     Excel 车卡示例产出（xlsx + plan + QA + 预览图）
tools/                  发版与维护脚本（export-test-package.ps1 等）
docs/                   更新报告、故障诊断
```

测试包和历史归档不进 Git，放在仓库同级：`..\releases\`（最新 zip / tgz + `.sha256`）、`..\oldversion\`（旧包）、`..\_archive\`（profile / 旧插件快照）。

## 安装

1. 从 [Releases](https://github.com/siaris8/trpg-pdf-forge/releases/latest) 下载 `local-mystery-atelier-ui-<版本>.tgz`（推荐），
   或下载测试包 zip 解压，或 `git clone` 本仓库（不要只下载仓库 zip 里的单个文件）。
2. DeepSeek Harness → 设置 → 插件 → 从本地目录安装：选 tgz 文件，或选中 **`trpg-pdf-forge/`** 文件夹。
3. 重启 DSH，侧栏出现「翻译工坊」与「Excel 车卡 · 实验」。

运行环境：DSH 桌面版（Windows）。PDF 打印使用本机 Chrome/Edge；Python 辅助脚本通过 `assets/run-python.mjs` 自动寻找 DSH 自带运行时，无需另装 Python。

> 升级到 3.6.0：Paper Archive v2 版式（补齐全部构建输出类样式、各内容块视觉签名/区分度、选块与放置指引、非阻断排版提示）；资产脚本/样式有改动，旧项目打开时 .trpg 自动升级，需完整重启 DSH，**必须完整重启 DSH**，只刷新页面不会加载新代码。重启后打开旧项目时，`.trpg` 里的脚本/模板会自动升级到当前版本（项目改过的文件会保留）；项目自己的样式请放 `book/book.css`。

## 开发与测试

```powershell
cd trpg-pdf-forge
node --test test/*.test.mjs
```

3.6.0 下 118 项全部通过。

## 发版

1. 改 `trpg-pdf-forge/package.json` 的 `version`，同步 `client.js` 的 `FALLBACK_VERSION`、插件 `README.md`、根 `README.md`、`README-FIRST.txt`、`CHANGELOG.md`。
2. 在仓库根目录运行：
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\export-test-package.ps1
   ```
   脚本会先跑测试；通过后把 `..\releases\` 里的旧包移入 `..\oldversion\`，再生成两个产物：
   - `TRPG-Studio-plugin-test-<日期>-v<版本>.zip`：人工分发的测试包（插件 + 车卡示例）
   - `local-mystery-atelier-ui-<版本>.tgz`：`npm pack` 出来的可安装 bundle，DSH 插件页可直接选它
   两个文件都带 `.sha256`。
3. 重启 DSH 验证版本号；旧项目打开时 `.trpg` 会自动升级（见上方升级说明）。

`tools\audit-session.mjs` 用于审计会话日志成本；`tools\cleanup-empty-trg-roots.ps1` 用于清理其他工作区里空的 `trpg-projects` / `trpg-sheets`（默认 dry-run，`-Apply` 才删除）。

桌面端宿主崩溃（`AbortError` / `ERR_STREAM_PREMATURE_CLOSE`）不是插件问题，诊断与处置见 [`docs/troubleshooting/2026-12-01-host-crash.md`](docs/troubleshooting/2026-12-01-host-crash.md)。

## 状态与限制

- 实验 / beta：复杂规则、特殊版式仍需人工校对。
- 预设卡提取由 Agent 对照源页写入 `work/pregens.json`，插件负责检测、生成和 QA，不是全自动版面解析。
- 书名核实、德语 / 波兰语源仍需 PROOF 语义校对；自动门禁不能替代逐段校对。
- 波兰语本轮只覆盖“波兰语源 → 中文”，不包含完整波兰语目标排版。
- openpyxl 不计算公式；Excel 打开时由 `fullCalcOnLoad` 重算。只生成 `.xlsx`，不含宏。
- 演示样张 [`assets/demo/`](trpg-pdf-forge/assets/demo) 为原创迷你模组，不含任何商业模组正文或插图。

## 许可

见 [LICENSE](LICENSE)。
