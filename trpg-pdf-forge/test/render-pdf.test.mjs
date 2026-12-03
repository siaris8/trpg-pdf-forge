import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const renderer = path.join(root, 'assets', 'render-pdf.mjs');

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/microsoft-edge',
  ];
  return candidates.find((candidate) => candidate && existsSync(candidate)) || null;
}

test('render-pdf prints over the CDP pipe without a debugging port', async (t) => {
  if (!findChrome()) {
    t.skip('no Chrome/Edge on this machine');
    return;
  }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trpg-pipe-'));
  try {
    const html = path.join(dir, 'page.html');
    await fs.writeFile(html, `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>pipe</title></head>
<body><section class="page"><h1>管道渲染</h1><p>正文。</p></section></body></html>`, 'utf8');
    const pdf = path.join(dir, 'page.pdf');
    execFileSync(process.execPath, [renderer, '--html', html, '--pdf', pdf, '--header', 'pipe'], {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 90000,
    });
    const stat = await fs.stat(pdf);
    assert.ok(stat.size > 1000);
    assert.ok(existsSync(path.join(dir, 'layout-report.json')));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
