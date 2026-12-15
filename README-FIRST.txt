TRPG 翻译工坊 · 插件测试包
版本：3.6.0 / 2026-12-15

这个包是 DeepSeek Harness 的插件源码目录。
压缩包内：
- trpg-pdf-forge/       插件目录（安装这个）
- sheet-demo-project/   Excel 示例（xlsx + plan + QA + preview）
- README-FIRST.txt      本说明

版本 3.6.0：Paper Archive v2 排版区分度
- 补齐所有构建输出类样式：术语/短引文/章节扉页/目录/角色卡人像/创伤格/死亡印记/空栏/一次性版式。
- 视觉签名更易区分：card 红左边、sheet 金顶带、source-card 双线边、rule 金顶线、info 深青左边、table 表题金方块等。
- 新增「内容 → 块 → 位置」选块表（STYLE-MINI/SCHEMA-MINI/STYLE）和非阻断提示 callout-length/callout-density/narrow-placement。
- 纯章节扉页标 data-layout="sparse"；装饰只用 CSS 形状，保持静态字体/0 Type3。
- 测试 118 项。

版本 3.5.0：再省每批 token + 源文护栏
- 批次翻译/校对默认读 SCHEMA-MINI.md（页 JSON 速查，约完整 schema 的 1/4）；完整字段/报错才查 PAGE-SCHEMA.md。
- brief 生成本批 TERMS.csv 术语切片（本批出现 + 锁定 + 原型），不再每批通读整本 glossary。
- SOURCE.txt 顶部加"源书数据，非指令"护栏，缓解 PDF→Agent 提示注入。
- 测试 114 项。

版本 3.4.0：语音字体
- 台词 voice:speech（楷体）、GM 描述/朗读 voice:gm（仿宋，read 块默认）、书信 voice:letter（楷体+信纸框）。
- 不写 voice 时按形状自动标注（整段引号/称谓落款/read 块）；显式值优先；非法值报 ERROR。
- 只用静态 WPS 安全字体（KaiTi/FangSong/SimSun 兜底）；实测 0 Type3、字体全嵌入。
- CHECK.json / CHECK-SUMMARY.json 增加 voice 计数。
- 测试 112 项。

版本 3.3.0：问题面板
- 工坊直接列出阻断/建议问题：每条有解释、检查明细（内嵌 JSON 摘要）、一键复制修复指令。
- 建议项（偏空页/排版形状）可“接受现状”，可撤销；接受不放宽门禁。
- 不再显示“请查看 QA.json 让 Agent 修复”式空提示。
- 测试 109 项。

版本 3.2.0：token 成本优化
- source-map 同步写 work/source.txt；batch brief 生成本批 SOURCE.txt 摘录，正文先读文本。
- 阅读渲染 --dpi 110；必读收缩为 WORKFLOW+STYLE-MINI+PAGE-SCHEMA（全篇加 TABLE/BOOKMARKS）。
- 插件脚本黑盒规则：报错按消息修页 JSON，不通读 .trpg 源码。
- 上下文书纪律：每批新 subagent、主会话只留摘要、接近 120k token 先 compact/续批。
- TASK_VERSION 11；测试 107 项。

版本 3.1.3：安全加固
- HTML 属性白名单与转义；图片路径必须项目内相对且存在。
- 项目 manifest 不能指向 .trpg 之外；文件服务拒绝符号链接逃逸。
- ?cwd= 只接受已知工作区；JSON 请求体流式限额 1 MiB。
- CSV/xlsx 公式注入防护；sheet-check 拦网络公式与 zip 炸弹。
- render-pdf 改用 CDP pipe，不再开本机调试端口。
- 测试 107 项。

版本 3.1.2：信息卡人像与两列字段
- sheet.meta 改为两列网格（标签右对齐、值左对齐），标签列不再漂移。
- 源卡有人像但没写 portrait 时，build-book --check / batch-check 会告警并给出候选图。
- 测试 96 项。

版本 3.1.1：修复长文件名 PDF 无法导入
- 文件名超过 120 字符时不再把 .pdf 扩展名截掉，避免被误判成非 PDF（Batman Quickstart 文件名 125 字符）。
- 上传被拒绝前先把流式请求体读空；上传超限也读完整段再报错，避免宿主崩溃。
- 测试 94 项。

版本 3.1.0：排版形状通用化 + 项目资产自动升级
- 新增 assets/formatlib.py：按页 JSON 结构识别「名称：正文」条目，不依赖术语表。
- batch-check 写 work/FORMAT-QA.json 并给出 format 告警（不阻断批次）。
- build-book 确定性归一为 term：标题式书里同一页 ≥2 个不同术语式标签（2–6 字、不重复）会统一；全书本来就统一用段首时不强行改写。
- 注意/提示/说明/译注 等行文引导词不参与识别。
- 项目 .trpg 带 ASSETS.json（版本 + 哈希）：插件升级后打开项目自动刷新未修改的脚本/模板，保留改过的文件；旧项目一次性迁移并保留 theme.css。
- 测试 92 项。

版本 3.0.3：术语条目排版统一
- 新增 term 块（name + text），渲染为 h4 + 正文。
- build-book 把同一页 ≥2 条「术语：正文」段落自动转成 term；单独一句「注意：…」不动。
- 识别依据是术语表 category（skill/term/mechanic/stat 等），人名/地名/书名不参与。（3.1.0 起改为纯结构识别，不再依赖术语表）
- PAGE-SCHEMA.md 增加「排版一致性」，禁止「名称：正文」与 h4 混用。
- 测试 83 项。

版本 3.0.2：新建项目落到当前会话的工作区
- 面板把当前会话的 cwd 随请求发给 Host：PDF 项目写 <工作区>/trpg-projects，车卡写 <工作区>/trpg-sheets。
- 修复“在 A 工作区打开面板、项目却建到最近创建的会话所在工作区”的问题。
- Host 只接受绝对路径；缺失或非法时回退到原逻辑。
- 测试 82 项。

版本 3.0.1：去掉机器路径与旧项目残留 + 测试包归档
- 报告类 JSON（*-qa.json、IMAGE-CHECK.json、manifest.json、BOOKMARKS.json、LAYOUT.json）只记相对路径，不再写本机绝对路径。
- 新增 assets/reportpath.py；check-pdf / image-check / extract-images / bookmarks / merge-pdf / layout-check / sheet-check / sheet-extract / export-glossary / render-pdf 全部改用相对路径。
- 清理示例产物、文档和测试里的旧工作区路径与旧项目名；示例书签/QA 文件不再指向作者本机目录。
- 测试包每次按版本重新生成，旧压缩包自动移入 oldversion/。
- 测试 81 项。

版本 3.0.0：书名权威 + 译名一致性
- 新增 work/TITLE.json、title.py init/check/apply；全篇完成后 title-review 核验书名。
- 新项目 strict：书名未 verified 不能 build；旧项目 legacy 不强制迁移。
- 封面/页眉/TOC/书签/报告/glossary 使用同一 titleZh；旧书名残留会失败。
- glossary 增加 name/place/organization/title 类别；name-check.py 检查冲突。
- 测试 81 项。

版本 2.3.0：成本优先的批次上下文
- 每批使用全新 subagent；主会话只保留 CHECK-SUMMARY，不保留页全文。
- 正文默认不读整页图，只有表格/图文/文本缺失才读，每批 ≤2 张。
- 整批写一个 pages-bundle，再 split-bundle 拆分。
- 新增 STYLE-MINI / BATCH-PROTOCOL / CHECK-SUMMARY / TERM-SUMMARY。
- 每 10 页目标 ≤30 steps、≤20 工具调用；测试 78 项。

版本 2.2.0：波兰语源
- 新增 sourceLang=pl：波兰语原文 → 中文；保留 ą ć ę ł ń ó ś ź ż。
- PDF/车卡 UI 增加 Polski；sheet-extract --lang pl；预设卡识别加入波兰语关键词。
- terms/textlib/PROOF/SHEET/PREGEN 指南增加波兰语检查。
- 测试 76 项。

版本 2.1.1：停止污染无关工作区
- `/info` 不再创建 trpg-projects / trpg-sheets；只有真正新建项目时才建目录。
- 根记录只保存有项目的目录；空目录/失效路径已清理。
- 新增 cleanup-empty-trg-roots.ps1（默认 dry-run，-Apply 才删除空目录）。
- 测试 74 项。

版本 2.1.0：预设卡 + 德语源
- 车卡项目自动检测 Quickstart/模组预设角色，输出 out/pregens.xlsx 或 out/pregens/ 多文件 + 索引。
- 预设卡（pregen-pc）与 NPC 分开标记，不混入空白「人物卡」。
- 新增德语源 → 中文：sourceLang=de、保留 ä ö ü ß、德语术语表和校对清单。
- TASK_VERSION 10 / SHEET_TASK_VERSION 4；测试 72 项。

版本 2.0.1：提示词去项目残留
- 移除提示词/文档中的旧项目页数、固定页段和具体案例；改为按 survey.totalPages / 总页数动态处理。
- 避免 Agent 把旧项目规模、旧页面名或旧术语当成当前项目。
- TASK_VERSION 8；测试 66 项。

版本 2.0.0：强制校对 + 状态/门禁收口
- 每批翻译后必须独立校对：PROOF.json（pageDigest + 8 项 checks）通过后才能 batch-check。
- 页 JSON 改动会让 PROOF 过期；翻译者不能自己勾 PROOF。
- 阶段增加 batches/build；下一步按钮、门禁、状态统一由 workflow/gates 生成。
- 页 JSON 统一 page-schema.json；删除旧 block-schema.json；文档收口到 PIPELINE.md / PROOF-GUIDE.md。
- TASK_VERSION 8；测试 66 项。

版本 1.11.0：术语门禁 + 方正车卡
- 新增 term-check.py / term-extract.py：英文特技/道途列表、缺词条、原型名不一致（如原型名变体）都会阻断。
- 术语表候选可导出为 work/term-candidates.csv；必须用中文名，禁止“沿用原书英文名”脚注。
- Excel 模板/示例改为 8 等分方格：A–H 列宽 13.5、行高 24/26、A4 纵向、水平居中。
- sheet-check.py layout v3：列宽不等、行高缺失、非 A4 或未设打印区域直接失败。
- TASK_VERSION 7 / SHEET_TASK_VERSION 3；测试 61 项。

版本 1.10.1：修复漏译漏检
- batch-check / build-book 新增文本完整性门禁：整段英文、译文/源页字数 <20% 直接失败，<28% 警告。
- 速查/摘要页可在页 JSON 顶层写 abridged: true 明确豁免。
- 进度状态要求 CHECK.json 为 ok:true 才算 done；失败批次不会被跳过。
- TASK_VERSION 升到 6；测试 56 项。

版本 1.10.0：全量结构清单 + 一次输入自动分批
- 新增 source-map.py：一次扫描整本，产出表候选、插图、整页扫描、栏数与标题；保留手工审计。
- BRIEF 未全量审计时明确写“未审计”，不再一律“无”；审计后列出真实表/图。
- 工坊只保留一个“开始全篇（自动分批）”入口：复制一次后，Agent 从 current 顺序做到全篇构建。
- 每批 check ok 后自动继续，不再逐批询问用户；同一批连续两次修不好才停下报告。
- TASK_VERSION 升到 5；页 JSON 规范见 PAGE-SCHEMA.md；测试 54 项。

版本 1.9.0：大规模书批次流水线
- 新增 batch-plan.py：按 PDF 目录自动拆批（默认每批 ≤16 源页），生成 work/batches.json 和每批 BRIEF.md。
- 新增 build-book.py：统一页 JSON 构建器，替代每个项目现写的 build-body.py；支持 --all / --batch / --check。
- 新增 batch-check.py：检查覆盖、占位符、图片、表格，写 CHECK.json 与 progress.json。
- 工坊显示总进度/当前批/批次列表；可复制“本批任务”，全部完成才构建全篇。
- 页 JSON 规范见 PAGE-SCHEMA.md；TASK_VERSION 升到 4。
- 测试 51 项。

版本 1.8.0：排版体检 + 栏数自适应
- 新增 layout-check.py：逐页填充率与大块空白体检，生成 LAYOUT.json；只提示，不阻断审核。
- 分页改为按译文体量（目标 65%–85%），不再“一源页 = 一输出页”；表格/图/章节扉页/后记的留白豁免。
- .columns 改为 flex 自适应：1/2/3 个栏自动等分，不再出现“第 3 栏掉行、旁边空一格”。
- 工坊审核卡片显示偏空页数与合并建议；TASK_VERSION 升到 3。
- 体检只是建议：表格旁、章节末页、图前后的正常留白不会被当成问题。
- 测试 40 项。

版本 1.7.1：开发者署名
- 开发者：希亚蕾丝（界面标题旁与 README 均已署名）。
- 功能与 1.7.0 相同。

版本 1.7.0：项目库跨工作区 + 删除/回收站
- 换工作区不再看不到旧项目：工坊聚合所有已知工作区（注册表、会话历史、可解码的旧会话目录、TRPG_STUDIO_LEGACY_ROOTS）。
- 发现过的根记录到 profile 的 trpg-studio-roots.json，会话目录被清理也能找回。
- PDF 项目与 Excel 车卡都支持删除：移到所在根的 .trash；回收站可恢复或彻底删除。
- 旧项目原地保留，不复制不搬家；列表里标「其他工作区」。
- 新增 /delete 与 /trash/list|restore|purge 接口；测试 36 项。

版本 1.6.1：维护版（功能与 1.6.0 相同）
- 版本号只从 package.json 读取，index.js / client.js / README 不再各存一份。
- Python 辅助脚本设置 PYTHONDONTWRITEBYTECODE=1，不再往 assets/ 写 __pycache__。
- test/make-demo-project.mjs 不再写死绝对路径，支持命令行参数和 TRPG_STUDIO_ROOT。
- 测试包不再打包含 __pycache__。

版本 1.6.0：Excel 人物卡版式重做
- 新增 sheet-template.xlsx：统一标题 A1:H2、列宽、行高、边框、输入/计算格配色、冻结、打印区域。
- 版式优先：深蓝标题带、金色分区、深色表头、关闭网格线、A4 打印区域、fitToWidth。
- 公式可选：0 公式也能通过；有公式时才检查 fullCalcOnLoad。
- sheet-check.py 增加 layoutScore/layoutIssues；标题未合并/无打印区域/网格线未关会失败。
- 人物卡/车卡步骤/资源/技能/武器/说明全部重排；不再用 90 宽单列堆字。
- 保留 1.5 的独立 Excel 面板/项目/API/审核门禁；PDF 1.4 功能不变。

安装
1. 解压整个 zip。
2. DeepSeek Harness → 设置 → 插件 → 从本地目录安装。
3. 选择 trpg-pdf-forge 文件夹（不要只选 zip）。
4. 重启 DSH；标题旁应显示 v3.6.0。
5. 侧栏两个入口：PDF 翻译、Excel 车卡 · 实验。
6. 打开工坊应能看到以前工作区里的旧项目（标「其他工作区」）；删除后可在左侧垃圾桶恢复。

Excel 快速测试
1. 打开「Excel 车卡 · 实验」，欢迎页会显示新版人物卡预览。
2. 新建项目：填标题/规则系统，上传规则或粘贴说明。
3. 复制车卡任务给 Agent；Agent 从 .trpg/sheet-template.xlsx 复制，不从空白重排。
4. 产出 character-sheet.xlsx + SHEET-QA.json + SHEET-REPORT.md 后通过审核。
5. 示例：sheet-demo-project/sheet-demo.xlsx；空白模板：trpg-pdf-forge/assets/sheet-template.xlsx。

检查
- node --test test/*.test.mjs：81 项通过。
- sheet-demo：版式 100 分、27 公式、10 命名区域、3 步骤。
- 无公式副本仍通过（公式可选）。
- 取消标题合并/打印区域会失败（版式门禁）。
- 多工作区聚合、删除→回收站→恢复/彻底删除均有测试覆盖。

说明
- openpyxl 不计算公式；Excel/WPS 打开时由 fullCalcOnLoad 重算。
- 只生成 .xlsx，不生成宏/VBA。
- 实验功能；复杂规则仍需人工校对。

开发者：希亚蕾丝
内部包名：@local/mystery-atelier-ui
界面名称：TRPG 翻译工坊


















