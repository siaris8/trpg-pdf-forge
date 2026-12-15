# Paper Archive v2：版式区分度与选块经验

日期：2026-12-15（随插件 3.6.0 发布）

## 1. 诊断：为什么"不知道什么该放哪"

- `build-book.py` 会输出 `.term`、`.term-body`、`.quote-line`、`.opener`、`.op-num`、`.op-en`、`.op-lede`、`.op-art`、`.toc-list`、`.pagename`、`.portrait`、`.track*`、`.marks-row`、`.box`、`.blank-line` 等类，`theme.css` 中此前**没有对应规则**，这些内容实际是浏览器默认样式。
- 章节扉页的样式写的是 `.section-opener`，构建器实际输出 `.opener`；STYLE.md 也以 `.section-opener` 为主，文档与实现不一致。
- `.card`、`.character-sheet`、`.source-card` 都是"纸白底 + 墨细边"，读者和 agent 都难以一眼分辨；`.term` / `.quote` 与普通正文无异。
- `STYLE.md` 只有组件说明，缺少"内容 → 块 → 位置"的决策表；`STYLE-MINI.md`（批次必读）缺少选块指引，agent 容易把规则、便签、台词、表格都塞进 `p` 或半栏。
- 硬约束：静态字体（SimSun / Microsoft YaHei / KaiTi / FangSong）、不引入变量字体、SVG 不写 `<text>`、0 Type3、WPS 可打开。

## 2. 设计决策

### 2.1 视觉签名 = 表面 + 边缘 + 标签/字族

颜色不是唯一信号：每种内容角色独占一组"表面 + 边缘 + 标签/字族"组合，灰度/黑白打印也能分辨。装饰只用 CSS 边框、背景和 `content: ""` 的空形状，不用 emoji / Unicode 图标 / SVG 文字。

| 角色 | 表面 | 边缘/标记 | 标签/字族 |
|---|---|---|---|
| 正文 `p` | 纸底 | 无 | 宋体 |
| `h3` | 无 | 左侧红线 | 雅黑 |
| `term` | 无 | 左侧细金线，正文缩进 | 粗体名 + 雅黑 |
| `read` / `voice-gm` | 浅纸底 | 左侧金色粗边 | READ 标签（浅底用深金），仿宋 |
| `voice-speech` | 无 | 无 | 楷体 |
| `voice-letter` | 浅纸底 | 墨色双线信纸框 | 楷体 |
| `rule` | 墨黑底 | 顶部金线 | RULE 金标签，白字 |
| `note` | 浅金底 | 细边 | NOTE 深金标签 |
| `info` | 青底 | 左侧深青边 | 无标签 |
| `table` | 墨黑表头 + 斑马行 | 表题前金方块 | 雅黑 |
| `statblock` | 深蓝底 | 名称下金线 | tagline 金 |
| `card` | 浅纸底 | 墨细边 + 左侧红粗边 | 红色标签 |
| `sheet` | 浅纸底 | 墨边 + 顶部金带 | 人像框/金带 |
| `source-card` | 浅纸底 | 墨色双线边 | 图注 |
| `figure` | 无框 | 图注上细线 | — |
| `quote` | 无 | 左侧点线 | 楷体（voice 可覆盖） |
| `pullquote` | 无 | 金色左边 | 大号雅黑 |
| `opener` | 无 | 金色数字 + 金线 | 大号雅黑；compact 为页首缩版 |
| `toc-list` | 无 | 点线行 | 红色部号 + 拉丁页码 |

### 2.2 放置规则

- 跨栏（`top`/`bottom`）：`table`（尤其 `wide` 或 ≥5 列）、`figure`、`statblock`、`sheet`、`.source-card`。
- 栏内（`col1`/`col2`）：`p`、`term`、`read`、`note`、`info`、`list`、`card`、`quote`、`pullquote`。
- 一页 `read/rule/note/info` 提示框 ≤3 个；`rule` 单条 ≤5 行、`note` ≤6 行、`read` ≤8 行、`info` ≤5 行；超长改回正文。

### 2.3 非阻断排版提示

`formatlib.audit` 新增（只进 FORMAT-QA / CHECK warnings / 问题面板 advisory，不阻断）：

- `callout-length`：`rule` >5 行、`note` >6、`read` >8、`quote` >3、`pullquote` >2、`info` >5（按位置估算：`top/bottom` 40 字/行，栏内 18 字/行）。
- `callout-density`：单页 `read/rule/note/info` >3 个。
- `narrow-placement`：`figure`/`statblock`/`sheet` 或 `table`（`wide` 或表头 ≥5 列）放进 `col1`/`col2`。

## 3. 经验教训

1. 输出类必须和 CSS 同步维护：本次新增 `test/style.test.mjs` 锁定"构建输出类都有样式"，避免再出现裸奔组件。
2. 同色系面板不能只靠背景区分：`card`/`sheet`/`source-card` 改用红左边、金顶带、双线边三种不同边缘。
3. 浅底上的金色小字对比不足：新增 `--gold-ink` / `--teal-ink` 作为浅底标签色，`--gold` 留在深底使用。
4. 不要用图标字体或 emoji 做标记：会导致字体回退和 Type3；统一用 CSS 形状。
5. 文档要描述构建器真实输出的类（`.opener`），不要只写设计稿里的类名。
6. 选块要先看"内容角色"而不是"看起来像什么"：说话的台词、念给玩家的朗读、必须遵守的规则、裁判建议、中性说明、可比较数据，各有专属块。
7. 纯章节扉页由构建器加 `data-layout="sparse"`，与 `layout-check.py` 的章节扉页豁免和章节末页识别对齐；`layout-check` 自身判定阈值不变。

## 4. 验证记录

- 全量测试：`node --test "test/*.test.mjs"` → **118 项全部通过**（新增 `style.test.mjs` 3 项、`format-hints.test.mjs` 1 项）。
- 全块样张渲染：`build-book.py` → `render-pdf.mjs` → `check-pdf.py`：`type3=0`、`unembeddedFonts=0`、`ok=true`；字体均为 Type0 子集（SimSun / Microsoft YaHei / KaiTi / FangSong / Arial），无新增字体族。样张见本目录 `paper-archive-v2-specimen.png`。
- demo 样张（preview/hard/tables）用新主题重新生成：preview/hard 各 1 页、tables 2 页，均 `type3=0`、字体全嵌入；tables 保留 2 条书签且 `PageMode=UseOutlines`；`image-check` 源插图 2 → 目标图 2。
- 灰度区分：样张中 read（浅纸底+金左粗边）、rule（墨黑底+金顶线）、note（浅金底）、info（青底+深青左边）、term（无底+细金左线）、card（红左边）、sheet（金顶带）、source-card（双线边）可凭表面/边缘/字族区分，不只依赖颜色。
- 选中纯章节扉页（四区都无内容）在构建 HTML 中输出 `data-layout="sparse"`；带 `bottom` 的 opener 走 `opener compact`。

### 遗留与注意

- 旧项目若改过 `.trpg/theme.css`，资产升级会保留其自定义版本；需要新视觉时把它们合并或改用 `book/book.css` 覆盖。
- `server/issues.mjs` 的新提示文案属 Host 代码，需完整重启 DSH 才生效；纯样式/文档改动在打开旧项目时随 `.trpg` 自动升级。
