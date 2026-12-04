# 2026-12-04 模型 token 成本审计与优化（3.2.0）

## 测量方法

`tools/audit-session.mjs` + 一次性逐工具统计（会话日志 `tool/call` / `tool/result` / `usage`），
样本：batman 全篇主会话（395 steps）、ljbd、play unsafe、nobody alive 等翻译会话。

## 实测成本结构（batman 主会话）

| 项 | 实测 | 说明 |
|---|---|---|
| 主会话上下文 | 中位 **321k** / 峰值 **550k** token | 每 step 重发整段历史；主会话累积了页 JSON、源文、图、工具输出 |
| `read` 结果 | **239k 字符** | 其中约 150k 字符是**插件自身源码/文档**：build-book.py 27.7k、theme.css 17.8k、layout-check.py 14.8k、render-pdf.mjs 14.7k、INSTRUCTIONS 14.7k、termlib 13.1k… Agent 在读代码调试门禁 |
| `pwsh` 结果 | 132k 字符 / 249 次 | 反复 cat CHECK/QA JSON 与重复跑检查 |
| `read_image` | **60 次** | 协议写了“文本优先”，但 PDF 项目**根本没有源文本文件**，Agent 只能看图 |
| 必读文档 | 每次开工 ≈45 KB | WORKFLOW+INSTRUCTIONS+STYLE+TABLE-GUIDE 全量通读 |
| subagent | 10 次 | 协议要求每批新 subagent，但主会话仍自己读改页 JSON |

对照：play unsafe 会话 5 次通读 `source_raw.txt`（87k 字符）——整本源文反复进上下文。

## 根因

1. **没有源文本**：`source-map.py` 只把文字统计进 JSON，不产出可读文本；翻译/校对被迫读页图（最贵的输入）。
2. **门禁报错不够“自解释”**：Agent 通过读插件源码理解失败原因，源码进入上下文后每 step 重复计费。
3. **必读清单过大**：参考文件被当成必读通读。
4. **上下文纪律只写在文档里**：没有摘录文件、没有阅读分辨率约定、没有续批/compact 触发点。

## 3.2.0 改动

| 改动 | 预期收益 |
|---|---|
| `source-map.py` 同步写 `work/source.txt`（`===== PAGE n =====` 标记） | 文本可读，替代页图 |
| `batch-plan.py brief` 生成 `work/batches/<id>/SOURCE.txt` 本批摘录；BRIEF/PROOF-BRIEF 指向它 | 整本源文不再进上下文（对照 play unsafe 的 87k×5） |
| 阅读渲染 `--dpi 150 → 110`（BRIEF 命令与协议） | 图像像素 ≈0.54×，图 token 约 -46% |
| 必读收缩为 WORKFLOW + STYLE-MINI + PAGE-SCHEMA（全篇再加 TABLE-GUIDE + BOOKMARKS）；INSTRUCTIONS/STYLE/PIPELINE 标为按需查章节 | 开工必读 45 KB → 13 KB（pass1）/ 21 KB（full） |
| TASK/COMMON/BATCH-PROTOCOL/WORKFLOW 增加**黑盒规则**：报错按消息修页 JSON，禁止通读 `.trpg` 源码 | 消除实测 ~150k 字符的源码读 |
| `build-book`/`batch-check` 失败输出加上限与“黑盒”提示 footer | 减少 pwsh 输出与读码冲动 |
| 上下文纪律：每批新 subagent、主会话只留 CHECK-SUMMARY 一行、接近 120k token 先 /compact 或新开会话按 progress.json 续批；auto 提示支持“已有进度直接续跑” | 压制中位 321k 的上下文增长 |
| `TASK_VERSION 10 → 11`，旧项目 UI 提示刷新任务书 | 存量项目拿到新必读清单与纪律 |

## 验证

- 107 项测试通过；新增断言：SOURCE.txt 摘录只含本批页、BRIEF/PROOF-BRIEF/auto/batch/proof 提示含摘录与 dpi 110 与黑盒/120k 纪律、source-map 产出 source.txt。
- 门禁本身（PROOF/TERM/TITLE/IMAGE/TABLE/书签/Type3）**未放宽**：省的是输入重复与图像，不是校对强度。

## 残留与建议

- 模型单价与缓存命中率由 DSH/提供方决定，插件无法改；本优化只减少进入上下文的字节。
- 若仍嫌贵：优先用自动批次协议（每批新 subagent），并在主会话接近 120k 时 /compact；长书可分多个会话按 progress.json 续批。
- 扫描版 PDF（无文字层）仍必须看图；此类书建议先 OCR 出文本再进工坊。
