import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { acceptIssue, collectIssues, unacceptIssue } from '../server/issues.mjs';
import { deriveWorkflow } from '../server/workflow.mjs';

async function fixture() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trpg-issues-'));
  await fs.mkdir(path.join(dir, 'out'), { recursive: true });
  await fs.mkdir(path.join(dir, 'work'), { recursive: true });
  await fs.writeFile(path.join(dir, 'out', 'QA.json'), JSON.stringify({
    ok: false,
    type3: 2,
    unembeddedFonts: 0,
    bookmarks: 3,
    pages: 3,
    fonts: [{ basefont: 'BadFont', type: 'Type3', pages: [1, 2] }],
  }), 'utf8');
  await fs.writeFile(path.join(dir, 'out', 'LAYOUT.json'), JSON.stringify({
    summary: { strong: 1, mild: 1 },
    pages: [
      { page: 2, level: 'strong', fill: 0.4, reason: '页底大块空白', source: 'book.pdf' },
      { page: 5, level: 'mild', fill: 0.62, reason: '偏空', source: 'book.pdf' },
      { page: 6, level: 'exempt', fill: 0.2, reason: '章节末页', source: 'book.pdf' },
    ],
  }), 'utf8');
  const project = { review: { decision: 'approve' }, titlePolicy: 'legacy', glossary: { mode: 'blank' } };
  const files = {
    source: true, taskVersion: 11,
    previewPdf: true, previewPng: true, hardPdf: true, hardPng: true, contact: true,
    pass1PreviewQa: { ok: true, type3: 0 }, pass1HardQa: { ok: true, type3: 0 },
    report: true, imageCheck: true, imageCheckOk: true, tablePlan: true, tablePlanOk: true,
    book: true, bookHtml: true,
    qa: { ok: false, type3: 2 },
    bookmarksReport: true, bookmarksReportOk: true, bookmarks: 3,
    fullImageCheck: true, fullImageCheckOk: true,
    translationReport: true, reportComplete: true,
    glossaryCsv: true, glossaryMd: true, sourceCards: true, pages: true,
  };
  return { dir, project, files };
}

test('issues carry explanations, details and fix prompts; advisories can be accepted', async () => {
  const { dir, project, files } = await fixture();
  try {
    const workflow = deriveWorkflow(project, files);
    const first = await collectIssues(dir, project, files, workflow);
    const qa = first.blockers.find((issue) => issue.code === 'final-qa-fail');
    assert.ok(qa, 'qa blocker missing');
    assert.equal(qa.detail.type3, 2);
    assert.deepEqual(qa.detail.type3Fonts, [{ font: 'BadFont', pages: [1, 2] }]);
    assert.match(qa.explain, /Type3/);
    assert.match(qa.fixPrompt, /静态/);
    assert.equal(first.advisories.length, 2, 'exempt pages must not nag');
    assert.ok(first.advisories.every((issue) => issue.accept === true));

    const key = first.advisories[0].key;
    await acceptIssue(dir, key, '留白可接受');
    const second = await collectIssues(dir, project, files, workflow);
    assert.equal(second.advisories.length, 1);
    assert.equal(second.accepted.length, 1);
    assert.equal(second.accepted[0].note, '留白可接受');
    assert.equal(second.blockers.length, first.blockers.length, 'accepting must not clear blockers');

    await unacceptIssue(dir, key);
    const third = await collectIssues(dir, project, files, workflow);
    assert.equal(third.advisories.length, 2);
    assert.equal(third.accepted.length, 0);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
