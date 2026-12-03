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

test('exported glossary CSV neutralizes formula-leading cells', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trpg-csvinj-'));
  try {
    const source = path.join(dir, 'glossary.filled.csv');
    await fs.writeFile(source, 'source,target,category,notes,locked\n=CMD|\' /C calc\'!A0,钟,term,,0\n+1,甲,term,,0\n正常,乙,term,,0\n', 'utf8');
    const out = python([
      path.join(assets, 'export-glossary.py'),
      '--source', source,
      '--csv', path.join(dir, 'GLOSSARY.csv'),
      '--md', path.join(dir, 'GLOSSARY.md'),
    ], dir);
    const result = JSON.parse(out);
    assert.equal(result.formulaGuarded, 2);
    const csv = await fs.readFile(path.join(dir, 'GLOSSARY.csv'), 'utf8');
    assert.match(csv, /'=CMD\|/);
    assert.match(csv, /'\+1/);
    assert.match(csv, /正常,乙/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('sheet text cells stay strings; only safe formulas remain formulas', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trpg-xlsxinj-'));
  try {
    const script = path.join(dir, 'probe.py');
    const out = path.join(dir, 'probe.xlsx');
    await fs.writeFile(script, `
import sys
from openpyxl import Workbook, load_workbook
sys.path.insert(0, sys.argv[1])
from sheet_style import put_text, data_row
wb = Workbook()
ws = wb.active
put_text(ws['A1'], '=1+1')
data_row(ws, 2, ['=HYPERLINK("http://evil.example","x")', '=SUM(1,2)'])
wb.save(sys.argv[2])
again = load_workbook(sys.argv[2])
assert again.active['A1'].data_type == 's', again.active['A1'].data_type
assert again.active['A2'].data_type == 's', again.active['A2'].data_type
assert again.active['B2'].data_type == 'f', again.active['B2'].data_type
print('ok')
`, 'utf8');
    const output = python([script, assets, out], dir);
    assert.match(output, /ok/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('sheet-check rejects network formulas and zip-bomb workbooks', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trpg-sheetguard-'));
  try {
    const script = path.join(dir, 'probe.py');
    await fs.writeFile(script, `
import importlib.util
import sys
import zipfile
from pathlib import Path
from openpyxl import Workbook
assets = Path(sys.argv[1])
sys.path.insert(0, str(assets))
spec = importlib.util.spec_from_file_location('sheet_check', assets / 'sheet-check.py')
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
base = Path(sys.argv[2])
evil = base / 'evil.xlsx'
wb = Workbook()
wb.active['A1'] = '=WEBSERVICE("http://evil.example")'
wb.save(evil)
res = mod.inspect(evil, base / 'missing-plan.json')
assert any('网络/命令执行' in item for item in res['errors']), res['errors']
bomb = base / 'bomb.xlsx'
with zipfile.ZipFile(bomb, 'w', zipfile.ZIP_DEFLATED) as archive:
    archive.writestr('xl/big.xml', b'0' * (201 * 1024 * 1024))
res2 = mod.inspect(bomb, base / 'missing-plan.json')
assert res2['ok'] is False
assert any('zip 炸弹' in item for item in res2['errors']), res2['errors']
print('ok')
`, 'utf8');
    const output = python([script, assets, dir], dir);
    assert.match(output, /ok/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
