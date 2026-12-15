# 页 JSON 规范

`work/pages/*.json` 是翻译与排版之间的唯一数据结构；`build-book.py` 只认这个 schema，不再每个项目现写构建脚本。

> 不知道内容该用哪个块、放哪里：看 `.trpg/STYLE-MINI.md` 的「内容 → 块 → 位置」对照表；视觉签名（表面/边缘/标签）见 `.trpg/STYLE.md` §2.2。

## 顶层字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `src` | 是（`kind=toc` 除外） | 来源 PDF 页号数组，如 `[22,23]`；一个输出页可合并多个源页 |
| `kind` | 否 | `text`（默认）、`opener`、`card`、`table`、`toc` |
| `dense` | 否 | 紧凑页，给 `section` 加 `dense` |
| `eyebrow` | 否 | 页眉小字（如“第 2 章 · 创建你的英雄”） |
| `h1` | 否 | 页内一级标题（会进书签） |
| `h2` | 否 | 页名（无 h1 时使用） |
| `dek` | 否 | 导语 |
| `opener` | 否 | 章节扉页：`{number,en,title,lede,art:{src,alt}}` |
| `top` | 否 | 全宽块（表格前） |
| `col1` / `col2` | 否 | 左右栏块；给 1/2/3 个 `.col` 都能等分 |
| `bottom` | 否 | 全宽块（栏后） |
| `abridged` | 否 | 明确声明这是速查/摘要页（允许译文明显短于源页；仍会检查整段英文） |
| `toc` | 否 | 目录页；允许译文短于源页，不触发漏译比例 |
| `noToc` | 否 | 不进目录 |
| `perPage` | 否 | 目录页每页行数（默认 68） |

## 块类型

| `type` | 关键字段 |
|---|---|
| `p` | `text`、`voice`（可选：speech/gm/letter） |
| `h2` / `h3` / `h4` | `text`、`sec` |
| `term` | `name`、`text`（术语条目：能力名、规则名等，渲染为 h4 + 正文） |
| `read` | `label`、`text`、`voice`（默认 gm；label 含书信/信件时 letter） |
| `rule` | `label`、`text` |
| `note` | `label`、`text` |
| `info` | `text` |
| `table` | `caption`、`head[]`、`rows[][]`、`widths[]`、`align[]`、`compact`、`wide`、`sheet` |
| `figure` | `src`、`caption`、`alt`、`height`、`fullBleed` |
| `statblock` | `name`、`tagline`、`stats[[k,v]]`、`text` |
| `list` | `items[]` |
| `quote` | `text`、`voice`（整段引号包裹时自动 speech） |
| `pullquote` | `text`、`cite` |
| `card` | `label`、`title`、`role`、`fields[[k,v]]` |
| `sheet` | `name`、`role`、`meta[[k,v]]`、`portrait`、`left[]`、`right[]`、`bottom[]`、`track`、`marks` |
| `display` | `text`、`class`、`style` |
| `footnote` | `text` |

## 信息卡（`sheet`）

`sheet` 是重新排版的角色卡：`name` 与 `role` 在头部，`meta` 是标签/值两列，`left` / `right` / `bottom` 放属性、攻击、道途等表。

- `portrait`：源卡右上角的人像，取 `work/images/` 里该页的 `small` 图（`manifest.json` 中 `kind: "small"`，约 262×337），写成 `work/images/pNNN-xxxx.jpeg`。**源卡有人像就必须写**，否则卡片头部只剩文字，名字和身份会跟右边的字段脱开。
- `meta`：写成 `[["真实身份","蝙蝠女侠"], …]`，渲染为 `<dl>` 两列（标签右对齐、值左对齐）。不要自己拼成「标签：值」的一整句。

```json
{
  "type": "sheet",
  "name": "凯特·凯恩",
  "role": "职阶：犯罪斗士",
  "portrait": "work/images/p042-f62199a887c7.jpeg",
  "meta": [["真实身份", "蝙蝠女侠"], ["活动范围", "哥谭暗影"]],
  "left": [],
  "right": [],
  "bottom": []
}
```

## 语音字体（voice）

角色台词、GM 描述/朗读、书信日记应当与规则正文区分开。`p` / `read` / `quote` 可写 `voice`：

| voice | 用于 | 字体（静态、WPS 安全） |
|---|---|---|
| `speech` | 角色说出口的话（整段被 「」/“”/" " 包裹） | 楷体 KaiTi |
| `gm` | GM 描述、朗读框、旁白（`read` 块默认） | 仿宋 FangSong |
| `letter` | 书信、信件、日记（亲爱的…/此致敬礼/…敬上，或 label 含书信） | 楷体 + 信纸底框 |

- 不写 `voice` 时 `build-book` 会按上述形状**自动标注**（确定性、保守：只认整段引号、明确称谓/落款、`read` 块）；规则正文里夹一句引号不会误判。
- 自动标注不够时（例如半段台词、无引号的对话）由译者显式写 `voice`；显式值优先。
- 字体栈以 SimSun 兜底；**只用静态字体**，不引入变量字体/SVG 文字，因此不会产生 Type3。
- `batch-check` 的 `CHECK.json` / `CHECK-SUMMARY.json` 带 `voice` 计数，便于核对标注覆盖率。

## 校验

`build-book.py --check` / `batch-check.py` 会检查：

- `src` 存在且为合法页号；
- 块类型在表内；表格 `rows` 每行长度等于 `head`；
- `figure` 有 `src`，`sheet` 的 `portrait` 也按图片检查，文件不存在直接报错；
- 图片路径必须是项目内相对路径：绝对路径、UNC、带 scheme 的值一律报错；
- 结构字段走白名单：`widths` 形如 `30%`、`align` 取 `num/center/left/right`、`class` 为小写 token、
  `sheet.id` 为 `[a-z0-9-]`、`blank/marks` 为 0–200 整数、`display.style` 只允许白名单属性且禁止 `url(...)`；
  不合法直接报错，不会拼进 HTML 属性；
- 本页 manifest 里有人像、但 `sheet` 没写 `portrait` 时给出警告（提醒补图，不阻断）；
- 页 JSON 内没有 `【】` / `TODO` / `待补` 占位符。

未知块类型直接报错，不会静默丢内容。

## 排版一致性

同一本书里同一种内容只能有一种形状。能力、规则、术语这类「名称 + 说明」的条目，统一用 `term` 块：

```json
{ "type": "term", "name": "护盾", "text": "格挡一次攻击，直到你的下一回合。" }
```

`term` 渲染为 `h4` + 正文，和手写的 `h4` + `p` 完全一致。**不要**把条目写成一个段落 `"名称：说明……"`——它会在段首挤出标签，和相邻页的标题式条目对不上。

`formatlib.py` 只按结构识别，不依赖术语表，所以每个项目规则相同：

- 段落以 1–12 字、不含句读的标签开头，后接 `：` / `:` 且有正文 → 视为段首条目；
- `注意 / 提示 / 说明 / 译注 / 例 / 参见 / 附 / 备注` 等行文引导词不算条目；
- 同一页有 **≥2 个不同的术语式标签**（2–6 字、不含空格与行文虚词、同一标签只出现一次）→ `build-book` 自动改写成 `term`；
- 行文里零散的一句 `这样想：…`、重复出现的 `成功：…`，或标签过长的句子，不视为条目，保持原样；
- 全书本来就统一用段首条目、没有标题式条目时，构建保持原样，不强行改写。

`batch-check` 会把形状混用的页写进 `CHECK.json` 的 `format` 与 `warnings`（完整清单在 `work/FORMAT-QA.json`），但**不阻断批次**：构建会确定性地统一，告警用于提醒作者下一批直接写 `term`。

## 示例

```json
{
  "src": [22, 23],
  "kind": "text",
  "eyebrow": "第 2 章 · 创建你的英雄",
  "h2": "个人化",
  "col1": [
    { "type": "p", "text": "正文……" },
    { "type": "read", "label": "READ · 朗读", "text": "……" }
  ],
  "col2": [
    { "type": "table", "caption": "表 2 · 属性", "head": ["属性", "数值"], "rows": [["强横", "3"]] }
  ]
}
```
