import path from 'node:path';
import { promises as fs } from 'node:fs';
import { readJson, writeJsonAtomic, httpError } from './util.mjs';

const ACCEPT_FILE = 'ISSUE-ACCEPT.json';

/** Plain-language explanation + fix guidance per issue family. */
function guidance(code) {
  if (code.includes('qa-fail') || code.includes('type3')) {
    return {
      explain: 'PDF 里出现了 Type3 字体或未嵌入字体。Type3 会让文字变成不可复制的图形，WPS/打印也会出问题；通常是因为用了变量字体（NotoSerifSC-VF 等）或 SVG 里写了文字。',
      fix: '把 book/*.html 与 .trpg/theme.css 的字体栈换回静态 SimSun / Microsoft YaHei（不要改插件脚本），删除 SVG 内的 <text>，重渲染对应 PDF 后再跑 check-pdf.py。',
    };
  }
  if (code.includes('bookmarks')) {
    return {
      explain: '交付 PDF 需要层级书签（目录跳转）。书签由 merge-pdf.py 从 outline-body.json 写入；没有书签或页码错位都会被判失败。',
      fix: '重跑 build-book.py --all 与 render-pdf.mjs --outline out/outline-body.json，再 merge-pdf.py --strict-outline；核对 BOOKMARKS.json 的页码与物理页一致。',
    };
  }
  if (code.includes('image')) {
    return {
      explain: '图片守卫要求源书可用插图至少保留 3 张进入交付 PDF（源书确实无可用图时允许 0 张并在报告说明）。',
      fix: '按 work/images/manifest.json 把 hero/scene 图嵌进对应页 JSON 的 figure 块并重渲染；确实无可用图时在 TRANSLATION-REPORT.md 写明后重跑 image-check.py。',
    };
  }
  if (code.includes('table-plan')) {
    return {
      explain: '表格/人物卡计划门禁：天然结构化内容要有表格计划，难表格化的原卡要“抽象表 + 原图”并保留原卡副本。',
      fix: '补 work/table-plan.json 的条目与 out/SOURCE-CARDS/ 原卡副本，重跑 check-card-plan.py。',
    };
  }
  if (code === 'term-gate') {
    return {
      explain: '术语门禁：页 JSON 必须使用术语表中文名，禁止整段保留源语言或用“沿用原文名”脚注绕过。',
      fix: '按 work/TERM-QA.json 的 missing/mismatched 列表补术语表并改页 JSON 用中文名，重跑 term-check.py 与 batch-check.py。',
    };
  }
  if (code === 'proof-pending') {
    return {
      explain: '还有批次没做独立校对。翻译者不能自己勾 PROOF；每批要由校对流程写 PROOF.json 且 digest 未过期。',
      fix: '对未校对批次运行 proof.py init/verify 流程（见 PROOF-BRIEF.md），完成后 batch-check.py 更新进度。',
    };
  }
  if (code === 'title-unverified') {
    return {
      explain: '书名门禁：封面/版权页/目录读完后才能把 TITLE.json 标为 verified，避免工作名混进交付。',
      fix: '用 title-review 流程读书名页/目录/章节标题，填 contentEvidence 与 rationale，运行 title.py check --require-verified。',
    };
  }
  if (code === 'final-report-placeholder') {
    return {
      explain: '交付报告里还有【】占位符没填，读者会看到半成品。',
      fix: '打开 out/TRANSLATION-REPORT.md 填完所有【】占位（统计数字以 out/QA.json、IMAGE-CHECK.json 为准）。',
    };
  }
  if (code === 'task-version') {
    return {
      explain: '任务书版本过旧，缺少新的必读清单与省 token 纪律。',
      fix: '在工坊点“刷新任务书”（或让 Agent 调用 /finalize）重新生成 TASK.md。',
    };
  }
  if (code === 'book-before-approval') {
    return {
      explain: '全篇 PDF 已存在，但预览页/难页还没审核通过；流程要求先审两页再交付全篇。',
      fix: '先审核两页（通过或提修改意见），再构建/交付全篇。',
    };
  }
  if (code.startsWith('pass1-') || code.startsWith('final-')) {
    return {
      explain: '阶段必需产物缺失：门禁按文件是否存在判定，缺哪份补哪份。',
      fix: '按 TASK.md 当前阶段命令补齐缺失产物，不要删文件或改状态绕过。',
    };
  }
  if (code.startsWith('layout-')) {
    return {
      explain: '排版体检是提示而非门禁：整页只排了一半或整栏空着才值得处理；表格旁、图前后、章节末页的常规留白不需要动。',
      fix: '把该页内容前移/与相邻页合并（改页 JSON 的分页），或确认留白可接受后点“接受现状”。',
    };
  }
  if (code === 'format-callout-length') {
    return {
      explain: '提示框内容过长：规则条、便签、朗读框或引文超过简短提示的长度，挤占版面且难扫读。',
      fix: '把长段规则改回正文（需要强调的只留 1–5 行规则条）；便签/朗读框拆短或合并到相邻页。',
    };
  }
  if (code === 'format-callout-density') {
    return {
      explain: '同一页放了太多提示框（read/rule/note/info），彼此抢视线，读者分不清主次。',
      fix: '合并重复提示，把次要的改成正文或列表；保留一个最关键的规则条/朗读框。',
    };
  }
  if (code === 'format-narrow-placement') {
    return {
      explain: '表格、图、数据块或角色卡放在半栏里，宽度不足会换行难看或溢出。',
      fix: '把这些块移到页 JSON 的 top/bottom（跨栏），或拆成更窄的对照表；不要把整张宽表塞进 col1/col2。',
    };
  }
  if (code.startsWith('format')) {
    return {
      explain: '排版形状提示：同一种内容在不同页用了不同形状（标题式 vs 段首式）。构建会确定性统一，提示用于提醒下一批直接写 term。',
      fix: '下一批页 JSON 直接用 term 块；已有页可交给 build-book 统一，或点“接受现状”。',
    };
  }
  return {
    explain: '门禁未通过；按消息与对应 JSON 的明细修复产物。',
    fix: '按消息修页 JSON/产物/术语表，重跑对应检查；不要改插件脚本。',
  };
}

function pick(source, keys) {
  const out = {};
  for (const key of keys) {
    if (source && source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

async function detailFor(dir, code) {
  if (code.includes('qa-fail')) {
    const file = code.startsWith('pass1-preview') ? 'out/pass1/preview-qa.json'
      : code.startsWith('pass1-hard') ? 'out/pass1/hard-qa.json'
        : 'out/QA.json';
    const qa = await readJson(path.join(dir, file), null);
    if (!qa) return null;
    const type3Fonts = (qa.fonts || []).filter((font) => font.type === 'Type3')
      .map((font) => ({ font: font.basefont, pages: (font.pages || []).slice(0, 12) }));
    return {
      file,
      ...pick(qa, ['type3', 'unembeddedFonts', 'embeddedFonts', 'bookmarks', 'pages', 'pageMode']),
      type3Fonts,
    };
  }
  if (code.includes('bookmarks')) {
    const report = await readJson(path.join(dir, 'out/BOOKMARKS.json'), null);
    return report ? { file: 'out/BOOKMARKS.json', ...pick(report, ['ok', 'error', 'issues', 'missing', 'mismatched', 'bookmarks', 'pageMode']) } : null;
  }
  if (code.includes('image')) {
    const file = code.startsWith('pass1') ? 'out/pass1/IMAGE-CHECK.json' : 'out/IMAGE-CHECK.json';
    const check = await readJson(path.join(dir, file), null);
    return check ? { file, ...pick(check, ['ok', 'sourceUsableIllustrations', 'targetImages', 'required', 'note']) } : null;
  }
  if (code.includes('table-plan')) {
    const plan = await readJson(path.join(dir, 'out/TABLE-PLAN.json'), null);
    return plan ? { file: 'out/TABLE-PLAN.json', ...pick(plan, ['ok', 'errors', 'issues', 'missing']) } : null;
  }
  if (code === 'term-gate') {
    const term = await readJson(path.join(dir, 'work/TERM-QA.json'), null);
    return term ? {
      file: 'work/TERM-QA.json',
      errors: (term.errors || []).slice(0, 6),
      missing: (term.missing || []).slice(0, 6),
      mismatched: (term.mismatched || []).slice(0, 6),
    } : null;
  }
  if (code === 'proof-pending') {
    const progress = await readJson(path.join(dir, 'work/progress.json'), null);
    return progress ? {
      file: 'work/progress.json',
      pending: (progress.batches || []).filter((batch) => !batch.proofed).map((batch) => batch.id).slice(0, 12),
    } : null;
  }
  if (code === 'final-report-placeholder') {
    const text = await fs.readFile(path.join(dir, 'out/TRANSLATION-REPORT.md'), 'utf8').catch(() => '');
    const holes = (text.match(/【[^】\n]{0,40}】/g) || []).slice(0, 8);
    return { file: 'out/TRANSLATION-REPORT.md', holes };
  }
  return null;
}

function fixPromptFor(dir, issue, detail) {
  const { fix } = guidance(issue.code);
  const lines = [
    `请修复 TRPG 项目「${dir}」的这个问题：${issue.message}${issue.file ? `（${issue.file}）` : ''}。`,
  ];
  if (detail) lines.push(`检查明细：${JSON.stringify(detail)}`);
  lines.push(`要求：${fix}`);
  lines.push('只改页 JSON/产物/术语表/字体设置，不要改插件脚本；修完重跑对应检查，只汇报结果一行。');
  return lines.join('\n');
}

/** Aggregate blockers + advisory issues with explanations, details and fix prompts. */
export async function collectIssues(dir, project, files, workflow) {
  const accept = await readJson(path.join(dir, 'work', ACCEPT_FILE), {});
  const blockers = [];
  for (const issue of workflow.issues || []) {
    const detail = await detailFor(dir, issue.code);
    const { explain, fix } = guidance(issue.code);
    blockers.push({
      key: `block:${issue.code}:${issue.file || ''}`,
      code: issue.code,
      severity: 'blocker',
      title: issue.message,
      file: issue.file || '',
      explain,
      fix,
      detail,
      fixPrompt: fixPromptFor(dir, issue, detail),
      accept: false,
    });
  }

  const advisories = [];
  const accepted = [];
  for (const rel of ['out/LAYOUT.json', 'out/pass1/LAYOUT.json']) {
    const layout = await readJson(path.join(dir, rel), null);
    if (!layout) continue;
    const sparse = (layout.pages || []).filter((page) => page.level === 'strong' || page.level === 'mild');
    for (const page of sparse.slice(0, 12)) {
      const key = `layout:${rel}:${page.page}`;
      const { explain, fix } = guidance(`layout-${page.level}`);
      const entry = {
        key,
        code: `layout-${page.level}`,
        severity: 'advisory',
        title: `${rel === 'out/LAYOUT.json' ? '全篇' : '首轮'} 第 ${page.page} 页偏空（填充 ${Math.round(Number(page.fill || 0) * 100)}%）`,
        file: rel,
        explain,
        fix,
        detail: pick(page, ['page', 'fill', 'reason', 'kind', 'blankHeightMm']),
        fixPrompt: fixPromptFor(dir, { code: `layout-${page.level}`, message: `第 ${page.page} 页偏空`, file: rel }, pick(page, ['page', 'fill', 'reason'])),
        accept: true,
      };
      if (accept[key]) accepted.push({ ...entry, acceptedAt: accept[key].at || '', note: accept[key].note || '' });
      else advisories.push(entry);
    }
    if (sparse.length > 12) {
      advisories.push({
        key: `layout-more:${rel}`,
        code: 'layout-more',
        severity: 'advisory',
        title: `另有 ${sparse.length - 12} 页偏空提示，见 ${rel}`,
        file: rel,
        explain: guidance('layout-strong').explain,
        fix: guidance('layout-strong').fix,
        detail: { total: sparse.length },
        fixPrompt: '',
        accept: false,
      });
    }
  }
  const format = await readJson(path.join(dir, 'work/FORMAT-QA.json'), null);
  for (const issue of (format?.issues || []).slice(0, 8)) {
    const issueCode = issue.code || 'mixed';
    const key = `format:${(issue.pages || []).join(',')}:${issueCode}`;
    const { explain, fix } = guidance(`format-${issueCode}`);
    const isHint = ['callout-length', 'callout-density', 'narrow-placement'].includes(issueCode);
    const entry = {
      key,
      code: `format-${issueCode}`,
      severity: 'advisory',
      title: `${isHint ? '排版提示' : '排版形状'}：页 ${(issue.pages || []).join(', ')}（${issueCode}）`,
      file: 'work/FORMAT-QA.json',
      explain,
      fix,
      detail: issue,
      fixPrompt: '',
      accept: true,
    };
    if (accept[key]) accepted.push({ ...entry, acceptedAt: accept[key].at || '', note: accept[key].note || '' });
    else advisories.push(entry);
  }
  return { ok: true, blockers, advisories, accepted, generatedAt: new Date().toISOString() };
}

export async function acceptIssue(dir, key, note = '') {
  if (typeof key !== 'string' || !key || key.length > 200) throw httpError(400, '问题编号无效。');
  const file = path.join(dir, 'work', ACCEPT_FILE);
  const current = await readJson(file, {});
  current[key] = { at: new Date().toISOString(), note: String(note || '').slice(0, 200) };
  await writeJsonAtomic(file, current);
  return { ok: true, key };
}

export async function unacceptIssue(dir, key) {
  if (typeof key !== 'string' || !key) throw httpError(400, '问题编号无效。');
  const file = path.join(dir, 'work', ACCEPT_FILE);
  const current = await readJson(file, {});
  delete current[key];
  await writeJsonAtomic(file, current);
  return { ok: true, key };
}
