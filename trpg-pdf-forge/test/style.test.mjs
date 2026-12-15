import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const runner = path.join(root, 'assets', 'run-python.mjs');
const builder = path.join(root, 'assets', 'build-book.py');
const theme = path.join(root, 'assets', 'theme.css');

function python(args, cwd) {
  return execFileSync(process.execPath, [runner, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

const REQUIRED_SELECTORS = [
  '.term', '.term-body', '.quote-line', '.opener', '.opener.compact', '.op-num', '.op-en',
  '.op-lede', '.op-art', '.toc-list', '.pagename', '.portrait', '.track', '.track-head',
  '.track-grid', '.track-note', '.box', '.marks-row', '.blank-line', '.display',
  '.read', '.rule', '.note', '.info', '.pullquote', '.figure', '.card', '.character-sheet',
  '.source-card', '.statblock', '.table', '.footnote', '.voice-speech', '.voice-gm',
  '.voice-letter', '.section-opener',
];

test('theme.css covers every class emitted by build-book', async () => {
  const css = await fs.readFile(theme, 'utf8');
  for (const selector of REQUIRED_SELECTORS) {
    assert.ok(css.includes(selector), `theme.css missing ${selector}`);
  }
});

test('theme.css stays on static WPS-safe fonts', async () => {
  const css = await fs.readFile(theme, 'utf8');
  assert.ok(!/@font-face/i.test(css), 'theme must not load web fonts');
  assert.ok(!/font-variation-settings/i.test(css), 'theme must not use variable font settings');
  assert.ok(!/\.woff|\.ttf|\.otf/i.test(css), 'theme must not reference font files');
  for (const face of ['"SimSun"', '"KaiTi"', '"FangSong"', '"Microsoft YaHei"']) {
    assert.ok(css.includes(face), `theme missing static face ${face}`);
  }
});

test('build-book marks a pure opener sparse and keeps compact openers', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trpg-style-'));
  try {
    await fs.mkdir(path.join(dir, 'work', 'pages'), { recursive: true });
    await fs.mkdir(path.join(dir, 'book'), { recursive: true });
    await fs.mkdir(path.join(dir, '.trpg'), { recursive: true });
    await fs.mkdir(path.join(dir, 'work', 'images'), { recursive: true });
    await fs.writeFile(path.join(dir, '.trpg', 'theme.css'), 'body{color:#000}\n', 'utf8');
    await fs.writeFile(path.join(dir, 'work', 'images', 'x.png'), 'x', 'utf8');
    await fs.writeFile(path.join(dir, 'work', 'pages', 'p0.json'), JSON.stringify({
      kind: 'toc',
      perPage: 20,
    }), 'utf8');
    await fs.writeFile(path.join(dir, 'work', 'pages', 'p1.json'), JSON.stringify({
      src: [1],
      kind: 'opener',
      opener: { number: '1', en: 'CHAPTER ONE', title: '第一章', lede: '导语' },
    }), 'utf8');
    await fs.writeFile(path.join(dir, 'work', 'pages', 'p2.json'), JSON.stringify({
      src: [2],
      opener: { title: '第二章' },
      bottom: [{ type: 'p', text: '扉页下的正文' }],
    }), 'utf8');
    await fs.writeFile(path.join(dir, 'work', 'pages', 'p3.json'), JSON.stringify({
      src: [3],
      h2: '全块样张',
      top: [
        { type: 'term', name: '护盾', text: '格挡一次攻击。' },
        { type: 'table', caption: '属性表', head: ['属性', '数值'], rows: [['强横', '3']] },
        { type: 'figure', src: 'work/images/x.png', caption: '插图' },
        { type: 'rule', text: '掷骰取高。' },
        { type: 'note', text: '裁判提示。' },
        { type: 'info', text: '中性说明。' },
        { type: 'quote', text: '「把灯放下。」' },
        { type: 'pullquote', text: '气氛句。' },
        { type: 'list', items: ['甲', '乙'] },
        { type: 'card', title: '老屋', fields: [['地点', '山脚']] },
        { type: 'statblock', name: '守卫', stats: [['生命', '10']] },
        {
          type: 'sheet', name: '凯特', meta: [['身份', '侦探']], portrait: 'work/images/x.png',
          left: [{ title: '属性', table: { head: ['属性', '值'], rows: [['强横', '3']] } }, { title: '空栏', blank: 1 }],
          track: true, marks: 3,
        },
        { type: 'display', text: '一次性版式。' },
        { type: 'footnote', text: '译注。' },
      ],
      col1: [{ type: 'p', text: '正文。' }, { type: 'read', text: '朗读文本。' }, { type: 'h3', text: '小节' }],
    }), 'utf8');
    python([builder, '--root', dir, '--all', '--out', 'book/body.html', '--title', '测试'], dir);
    const html = await fs.readFile(path.join(dir, 'book', 'body.html'), 'utf8');
    assert.match(html, /<section class="page" data-layout="sparse">/);
    assert.match(html, /<section class="page">\s*<div class="opener compact">/);
    for (const fragment of [
      'class="opener"', 'class="opener compact"', 'class="op-num"', 'class="op-en"', 'class="op-lede"',
      'class="term"', 'class="term-body"', 'class="quote-line', 'class="track"', 'class="marks-row"',
      'class="toc-list"', 'class="portrait"', 'class="blank-line"', 'class="display "',
      'class="read', 'class="rule"', 'class="note"', 'class="info"', 'class="pullquote"',
      'class="card"', 'class="statblock"', 'class="character-sheet"', 'class="figure"',
      'class="table"', 'class="footnote"',
    ]) {
      assert.ok(html.includes(fragment), `built HTML missing ${fragment}`);
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
