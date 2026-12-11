import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trpg-voice-'));
  await fs.mkdir(path.join(dir, 'work', 'pages'), { recursive: true });
  await fs.mkdir(path.join(dir, 'book'), { recursive: true });
  await fs.mkdir(path.join(dir, '.trpg'), { recursive: true });
  await fs.writeFile(path.join(dir, '.trpg', 'theme.css'), 'body{color:#000}\n', 'utf8');
  const pages = {
    'v1.json': { src: [1], kind: 'text', h2: '台词', col1: [{ type: 'p', text: '「把灯放下，否则别怪我不客气。」' }] },
    'v2.json': { src: [2], kind: 'text', h2: '书信', col1: [{ type: 'p', text: '亲爱的布鲁斯：见字如面。此致 敬礼' }] },
    'v3.json': { src: [3], kind: 'text', h2: '朗读', col1: [{ type: 'read', text: '黑暗里传来脚步声。' }] },
    'v4.json': { src: [4], kind: 'text', h2: '规则', col1: [{ type: 'p', text: '规则说「掷骰」时取高值。' }] },
    'v5.json': { src: [5], kind: 'text', h2: '显式', col1: [{ type: 'p', voice: 'speech', text: '随便一句台词' }] },
  };
  for (const [name, value] of Object.entries(pages)) {
    await fs.writeFile(path.join(dir, 'work', 'pages', name), JSON.stringify(value), 'utf8');
  }
  return dir;
}

test('build-book tags speech / letter / gm voices and leaves rule prose alone', async () => {
  const dir = await fixture();
  try {
    const out = python([builder, '--root', dir, '--all', '--out', 'book/body.html', '--title', '语音测试'], dir);
    const html = await fs.readFile(path.join(dir, 'book', 'body.html'), 'utf8');
    assert.match(html, /<p class="voice-speech">「把灯放下/);
    assert.match(html, /<p class="voice-letter">亲爱的布鲁斯/);
    assert.match(html, /<aside class="read voice-gm">/);
    assert.match(html, /<p>规则说「掷骰」时取高值。<\/p>/);
    assert.match(html, /<p class="voice-speech">随便一句台词<\/p>/);
    assert.match(out, /语音字体：标注 3 处（speech 2 \/ gm 1 \/ letter 1/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('voicelib classification stays conservative', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trpg-voice-lib-'));
  try {
    const script = path.join(dir, 'probe.py');
    await fs.writeFile(script, `
import sys
sys.path.insert(0, sys.argv[1])
import voicelib
cases = [
    ({"type": "quote", "text": "“我会回来的。”"}, "speech"),
    ({"type": "p", "text": "GM：门开了。"}, "gm"),
    ({"type": "p", "text": "……阿尔弗雷德 敬上"}, "letter"),
    ({"type": "p", "text": "「好」"}, None),
    ({"type": "read", "label": "书信 · 来信", "text": "正文"}, "letter"),
    ({"type": "read", "text": "正文"}, "gm"),
    ({"type": "p", "voice": "bogus", "text": "正文"}, None),
    ({"type": "p", "text": "他说「不行」然后走了。"}, None),
    ({"type": "table", "text": "「整段引号」"}, None),
]
for block, want in cases:
    got = voicelib.classify(block)
    assert got == want, (block, got, want)
print("ok")
`, 'utf8');
    const out = python([script, path.join(root, 'assets')], dir);
    assert.match(out, /ok/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('invalid voice values fail validation', async () => {
  const dir = await fixture();
  try {
    await fs.writeFile(path.join(dir, 'work', 'pages', 'bad.json'), JSON.stringify({
      src: [9], col1: [{ type: 'p', voice: 'comic', text: 'x' }],
    }), 'utf8');
    let failed = false;
    try {
      python([builder, '--root', dir, '--check'], dir);
    } catch (error) {
      failed = true;
      assert.equal(error.status, 1);
      assert.match(error.stderr, /voice 只能是/);
    }
    assert.equal(failed, true);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
