# 批次协议（BATCH-PROTOCOL）

> 批次翻译/校对只读本文件 + 本批 BRIEF/PROOF-BRIEF + STYLE-MINI + SCHEMA-MINI + 本批 TERMS.csv。  
> 不要每批重读完整 INSTRUCTIONS/STYLE/TABLE/BOOKMARKS。
>
> 选块先看 `STYLE-MINI` 的「内容 → 块 → 位置」表：长规则改回 `p`，宽表/图/`statblock`/`sheet` 放 `top`/`bottom`，一页 `read/rule/note/info` ≤3。

## 每批顺序

1. 读 `work/batches/<id>/BRIEF.md`。
2. 正文先读 `work/batches/<id>/SOURCE.txt`（本批源文摘录）；只有表格/图文/文本缺失才渲染源页看图：`render-pages.py source/source.pdf work/src/<id> --pages <起>-<止> --dpi 110`。
3. 翻译：写一个 `work/bundles/<id>.json`，再运行：
   ```powershell
   node .trpg/run-python.mjs .trpg/split-bundle.py --bundle work/bundles/<id>.json --batch <id>
   ```
   条目（能力、规则、术语）用 `term` 块（`name` + `text`），不要写 `名称：正文` 段落。
4. 校对：新 subagent 只读 `PROOF-BRIEF.md`、本批 SOURCE.txt、TERMS.csv、SCHEMA-MINI、页 JSON；不要读 build-book/proof.py/TASK/完整规则。只修明显错漏，写 PROOF.json。
5. 运行 `proof.py verify`、`build-book.py --batch`、`batch-check.py --batch`。
6. 只读 `CHECK-SUMMARY.json`；失败才读完整 `CHECK.json` 的相关段。
7. `CHECK.ok=true` 后立即下一批；不要询问用户。

## 上下文纪律

- 每批使用全新 subagent；主会话只保留 `CHECK-SUMMARY.json`。
- 不读全量 `source-map.json`；只看 BRIEF 切片。不通读整本 `work/source.txt`。
- 不重复读 TASK/完整规则；本批材料就够。
- 插件脚本是黑盒：报错按消息修页 JSON/产物，不要读 `.trpg` 源码。
- 每 10 页目标 ≤30 steps、≤20 次工具调用、≤2 张图。
- 主会话接近 120k token 先 /compact 或新开会话按 `progress.json` 续批。
- 超过上限先停下报告，不要继续烧 token。

## 最终构建

全部批次 done 后，才读 TASK 的 FULL 段，运行 build-book --all、渲染、合并、书签、QA、报告。
