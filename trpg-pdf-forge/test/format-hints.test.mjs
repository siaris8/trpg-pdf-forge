import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const runner = path.join(root, 'assets', 'run-python.mjs');
const assets = path.join(root, 'assets');

function python(args, cwd) {
  return execFileSync(process.execPath, [runner, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

test('formatlib reports non-blocking layout hints', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trpg-format-hints-'));
  try {
    const specs = [
      {
        _file: 'p1.json',
        src: [1],
        top: [{ type: 'rule', text: '规'.repeat(300) }],
      },
      {
        _file: 'p2.json',
        src: [2],
        col1: [{ type: 'note', text: '便'.repeat(130) }],
      },
      {
        _file: 'p3.json',
        src: [3],
        col1: [
          { type: 'figure', src: 'work/images/x.png' },
          { type: 'table', head: ['a', 'b', 'c', 'd', 'e'], rows: [['1', '2', '3', '4', '5']] },
          { type: 'read', text: '短' },
          { type: 'rule', text: '短' },
          { type: 'note', text: '短' },
          { type: 'info', text: '短' },
        ],
      },
      {
        _file: 'p4.json',
        src: [4],
        top: [{ type: 'p', text: '正常正文。' }],
      },
    ];
    const probe = path.join(dir, 'probe.py');
    await fs.writeFile(path.join(dir, 'specs.json'), JSON.stringify(specs), 'utf8');
    await fs.writeFile(probe, `
import json, sys
try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass
sys.path.insert(0, ${JSON.stringify(assets)})
import formatlib
specs = json.load(open(sys.argv[1], encoding="utf-8"))
audit = formatlib.audit(specs)
print(json.dumps({
    "ok": audit["ok"],
    "issues": audit["issues"],
    "warnings": [formatlib.warning_text(issue) for issue in audit["issues"]],
}, ensure_ascii=False))
`, 'utf8');
    const output = python([probe, path.join(dir, 'specs.json')], dir);
    const result = JSON.parse(output);
    assert.equal(result.ok, false);
    const codes = result.issues.map((issue) => issue.code);
    assert.ok(codes.includes('callout-length'), codes.join(','));
    assert.ok(codes.includes('callout-density'), codes.join(','));
    assert.ok(codes.includes('narrow-placement'), codes.join(','));
    assert.ok(!result.issues.some((issue) => (issue.pages || []).includes('p4.json')), 'clean page got a hint');
    assert.ok(result.warnings.every((text) => text.startsWith('排版提示：')), JSON.stringify(result.warnings));
    assert.ok(result.warnings.some((text) => text.includes('rule 约 8 行')));
    assert.ok(result.warnings.some((text) => text.includes('4 个提示框')));
    assert.ok(result.warnings.some((text) => text.includes('figure')));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
