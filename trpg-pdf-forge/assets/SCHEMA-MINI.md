# 页 JSON 速查（批次默认读本文件；完整字段/报错时查 PAGE-SCHEMA.md）

顶层：`{ "src":[源页…], "kind"?, "h1"?, "h2"?, "eyebrow"?, "dek"?, "opener"?, "top"?, "col1"?, "col2"?, "bottom"?, "toc"?, "abridged"? }`。
`src` 必填（来源页数组，可多页如 `[22,23]`；`kind:"toc"` 除外）；目录页 `toc:true`；速查/摘要页才 `abridged:true`。
块放在 `top`/`col1`/`col2`/`bottom` 数组里；每块用 `"type"` 选类型。

常用块（关键字段）：
- `p` 正文 `{type:"p",text}`；可加 `voice:"speech"|"gm"|"letter"`（台词楷体/GM仿宋/书信信纸框）。
- `h2/h3/h4` 标题 `{type:"h2",text,sec?}`；`term` 术语条目 `{type:"term",name,text}`（渲染 h4+正文，别写成"名称：说明"段落）。
- `read` 朗读框 `{type:"read",label?,text}`（默认 gm 仿宋；label 含书信→letter）；`quote` 引文 `{type:"quote",text}`（整段引号自动 speech）。
- `rule/note` `{type:"rule",label?,text}`；`info` `{type:"info",text}`；`list` `{type:"list",items:[…]}`。
- `table` `{type:"table",caption?,head:[…],rows:[[…]],widths?:["30%"],align?,compact?,wide?}`；rows 每行长度=head。
- `figure` `{type:"figure",src:"work/images/…",caption?,alt?,height?,fullBleed?}`；src 必须项目内相对路径。
- `card` `{type:"card",label?,title,role?,fields:[[k,v]]}`；`statblock` `{type:"statblock",name,tagline?,stats:[[k,v]],text?}`。
- `sheet` 角色卡 `{type:"sheet",name,role?,meta:[[k,v]],portrait?,left:[],right:[],bottom:[]}`；源卡有人像必须写 portrait（取该页 small 图）。
- `pullquote/display/footnote` 见完整 schema。

纪律：不编造数值；不确定标 `[待校对]`；术语用 glossary 中文名；分页按译文体量 65%–85%。
报错按消息修页 JSON；字段含义/非法值查 `.trpg/PAGE-SCHEMA.md` 对应块，不要通读。