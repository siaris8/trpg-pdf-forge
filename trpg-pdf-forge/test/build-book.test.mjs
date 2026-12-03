import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const runner = path.join(root, 'assets', 'run-python.mjs');
const builder = path.join(root, 'assets', 'build-book.py');

function python(args, cwd) {
  return execFileSync(process.execPath, [runner, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

async function fixture() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trpg-build-'));
  await fs.mkdir(path.join(dir, 'work', 'pages'), { recursive: true });
  await fs.mkdir(path.join(dir, 'book'), { recursive: true });
  await fs.mkdir(path.join(dir, '.trpg'), { recursive: true });
  await fs.writeFile(path.join(dir, '.trpg', 'theme.css'), 'body{color:#000}\n', 'utf8');
  const pages = {
    'a1.json': { src: [1], kind: 'opener', opener: { number: '1', title: '第一章', lede: '导语' }, col1: [{ type: 'p', text: '正文一' }] },
    'a2.json': { src: [2], kind: 'text', h2: '小节', col1: [{ type: 'table', head: ['A', 'B'], rows: [['1', '2']] }] },
    'a3.json': { kind: 'toc', perPage: 68 },
    'a4.json': { src: [3], kind: 'text', h2: '第三节', col1: [{ type: 'p', text: '正文三' }] },
  };
  for (const [name, value] of Object.entries(pages)) {
    await fs.writeFile(path.join(dir, 'work', 'pages', name), JSON.stringify(value), 'utf8');
  }
  await fs.writeFile(path.join(dir, 'work', 'page-index.json'), JSON.stringify({
    files: ['a1.json', 'a2.json', 'a3.json', 'a4.json'],
  }), 'utf8');
  await fs.writeFile(path.join(dir, 'work', 'batches.json'), JSON.stringify({
    totalSourcePages: 3,
    batches: [
      { id: 'b00', title: '第一段', pages: [1, 2] },
      { id: 'b01', title: '第二段', pages: [3, 3] },
    ],
  }), 'utf8');
  return dir;
}

test('build-book builds the full body with a TOC and respects page order', async () => {
  const dir = await fixture();
  try {
    python([builder, '--root', dir, '--all', '--out', 'book/body.html', '--title', '测试书'], dir);
    const html = await fs.readFile(path.join(dir, 'book', 'body.html'), 'utf8');
    assert.equal((html.match(/<section class="page/g) || []).length, 4);
    assert.match(html, /第一章/);
    assert.match(html, /toc-row/);
    assert.match(html, /\.\.\/\.trpg\/theme\.css/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('build-book --batch only emits that batch', async () => {
  const dir = await fixture();
  try {
    python([builder, '--root', dir, '--batch', 'b00', '--out', 'book/batches/b00.html'], dir);
    const html = await fs.readFile(path.join(dir, 'book', 'batches', 'b00.html'), 'utf8');
    assert.equal((html.match(/<section class="page/g) || []).length, 2);
    assert.match(html, /正文一/);
    assert.ok(!html.includes('正文三'));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('build-book renders a character sheet with a portrait and a two-column meta grid', async () => {
  const dir = await fixture();
  try {
    await fs.mkdir(path.join(dir, 'work', 'images'), { recursive: true });
    await fs.writeFile(path.join(dir, 'work', 'images', 'p005-abcd.jpeg'), 'not-a-real-image', 'utf8');
    await fs.writeFile(path.join(dir, 'work', 'pages', 'a5.json'), JSON.stringify({
      src: [5], kind: 'card', h2: '凯特·凯恩',
      top: [{
        type: 'sheet', name: '凯特·凯恩', role: '职阶：犯罪斗士',
        portrait: 'work/images/p005-abcd.jpeg',
        meta: [['真实身份', '蝙蝠女侠'], ['经验', '12']],
        left: [], right: [], bottom: [],
      }],
    }), 'utf8');
    python([builder, '--root', dir, '--all', '--out', 'book/body.html', '--title', '测试书'], dir);
    const html = await fs.readFile(path.join(dir, 'book', 'body.html'), 'utf8');
    assert.match(html, /<dl class="character-meta">/);
    assert.match(html, /<dt>真实身份<\/dt><dd>蝙蝠女侠<\/dd>/);
    assert.match(html, /class="portrait"/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('build-book warns when a sheet page has a portrait but the block omits it', async () => {
  const dir = await fixture();
  try {
    await fs.mkdir(path.join(dir, 'work', 'images'), { recursive: true });
    await fs.writeFile(path.join(dir, 'work', 'images', 'p006-abcd.jpeg'), 'not-a-real-image', 'utf8');
    await fs.writeFile(path.join(dir, 'work', 'images', 'manifest.json'), JSON.stringify({
      images: [{ file: 'work/images/p006-abcd.jpeg', pages: [6], width: 262, height: 337, kind: 'small', use: 'review' }],
    }), 'utf8');
    await fs.writeFile(path.join(dir, 'work', 'pages', 'a6.json'), JSON.stringify({
      src: [6], kind: 'card', h2: '蕾妮·蒙托亚',
      top: [{ type: 'sheet', name: '蕾妮·蒙托亚', role: '职阶：警探', meta: [['真实身份', '—']], left: [], right: [], bottom: [] }],
    }), 'utf8');
    const result = spawnSync(process.execPath, [runner, builder, '--root', dir, '--check'], {
      cwd: dir, encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /没有 portrait/);
    assert.match(result.stderr, /p006-abcd\.jpeg/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('attribute injection in page JSON cannot escape into HTML', async () => {
  const dir = await fixture();
  try {
    await fs.mkdir(path.join(dir, 'work', 'images'), { recursive: true });
    await fs.writeFile(path.join(dir, 'work', 'images', 'p007-x.jpeg'), 'img', 'utf8');
    await fs.writeFile(path.join(dir, 'work', 'pages', 'a7.json'), JSON.stringify({
      src: [7], kind: 'text', h2: '注入',
      top: [
        { type: 'figure', src: 'work/images/p007-x.jpeg', alt: 'x" onerror="window.pwn=1' },
        { type: 'display', text: '展示', class: 'ok" onclick="x', style: 'color:red; background:url(http://evil.example)' },
      ],
    }), 'utf8');
    const result = spawnSync(process.execPath, [runner, builder, '--root', dir, '--check'], { cwd: dir, encoding: 'utf8' });
    assert.equal(result.status, 1, 'injected class/style must fail validation');
    assert.match(result.stderr, /class 含非法 token/);
    assert.match(result.stderr, /style 含不允许的声明/);

    // With only the alt payload (legal structure) the build must escape quotes.
    await fs.writeFile(path.join(dir, 'work', 'pages', 'a7.json'), JSON.stringify({
      src: [7], kind: 'text', h2: '注入',
      top: [{ type: 'figure', src: 'work/images/p007-x.jpeg', alt: 'x" onerror="window.pwn=1' }],
    }), 'utf8');
    python([builder, '--root', dir, '--all', '--out', 'book/body.html', '--title', '测试书'], dir);
    const html = await fs.readFile(path.join(dir, 'book', 'body.html'), 'utf8');
    assert.ok(!html.includes('onerror="'), 'alt quote breakout reached the HTML');
    assert.match(html, /alt="x&quot; onerror=&quot;/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('structural fields and image paths are validated, not interpolated', async () => {
  const dir = await fixture();
  try {
    const cases = [
      { src: [8], top: [{ type: 'table', head: ['A'], rows: [['1']], widths: ['10%" onclick="x'] }] },
      { src: [8], top: [{ type: 'table', head: ['A'], rows: [['1']], align: ['num" onmouseover="x'] }] },
      { src: [8], top: [{ type: 'sheet', id: 'x" onmouseover="y', name: '卡', meta: [], left: [], right: [], bottom: [] }] },
      { src: [8], top: [{ type: 'figure', src: 'C:\\Windows\\win.ini' }] },
      { src: [8], top: [{ type: 'figure', src: '\\\\server\\share\\x.png' }] },
      { src: [8], top: [{ type: 'figure', src: 'work/images/missing.png' }] },
      { src: [8], top: [{ type: 'sheet', name: '卡', marks: 'lots', meta: [], left: [], right: [], bottom: [] }] },
    ];
    for (const [index, spec] of cases.entries()) {
      await fs.writeFile(path.join(dir, 'work', 'pages', `case${index}.json`), JSON.stringify(spec), 'utf8');
      const result = spawnSync(process.execPath, [runner, builder, '--root', dir, '--check'], { cwd: dir, encoding: 'utf8' });
      assert.equal(result.status, 1, `case ${index} should fail: ${result.stdout}`);
      await fs.rm(path.join(dir, 'work', 'pages', `case${index}.json`));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('build-book rejects unknown blocks and placeholders', async () => {
  const dir = await fixture();
  try {
    await fs.writeFile(path.join(dir, 'work', 'pages', 'bad.json'), JSON.stringify({
      src: [4], col1: [{ type: 'unknown', text: 'x' }],
    }), 'utf8');
    let failed = false;
    try {
      python([builder, '--root', dir, '--check'], dir);
    } catch (error) {
      failed = true;
      assert.equal(error.status, 1);
    }
    assert.equal(failed, true);

    await fs.writeFile(path.join(dir, 'work', 'pages', 'bad.json'), JSON.stringify({
      src: [4], col1: [{ type: 'p', text: '【待补】' }],
    }), 'utf8');
    failed = false;
    try {
      python([builder, '--root', dir, '--check'], dir);
    } catch (error) {
      failed = true;
      assert.equal(error.status, 1);
    }
    assert.equal(failed, true);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
