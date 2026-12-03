import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createProject, loadProject } from '../server/store.mjs';
import { createSheetProject, loadSheetProject } from '../server/sheet-store.mjs';
import { configureAssets } from '../server/assets.mjs';

const BASE_FILES = {
  'INSTRUCTIONS.md': '# instructions v1\n',
  'STYLE.md': '# style v1\n',
  'theme.css': 'body{color:#000}\n',
  'build-book.py': 'print("v1")\n',
  'OLD.md': 'legacy helper\n',
};

async function fixture(version = '1.0.0', overrides = {}) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'trpg-assets-'));
  const assets = path.join(base, 'assets');
  await fs.mkdir(assets, { recursive: true });
  await writePackage(base, version);
  const files = { ...BASE_FILES, ...overrides };
  for (const [name, text] of Object.entries(files)) {
    await fs.writeFile(path.join(assets, name), text, 'utf8');
  }
  configureAssets(assets);
  return { base, assets };
}

async function writePackage(base, version) {
  await fs.writeFile(path.join(base, 'package.json'), JSON.stringify({ name: 'test-plugin', version }), 'utf8');
}

async function readManifest(dir) {
  return JSON.parse(await fs.readFile(path.join(dir, '.trpg', 'ASSETS.json'), 'utf8'));
}

async function readFile(dir, rel) {
  return fs.readFile(path.join(dir, '.trpg', rel), 'utf8');
}

async function exists(file) {
  return fs.access(file).then(() => true).catch(() => false);
}

test('a new project records the installed asset version', async () => {
  const { base, assets } = await fixture();
  try {
    const root = path.join(base, 'root');
    const project = await createProject(root, assets, { title: '测试模组', glossaryMode: 'blank' });
    const dir = path.join(root, project.id);
    const manifest = await readManifest(dir);
    assert.equal(manifest.pluginVersion, '1.0.0');
    assert.ok(manifest.files['INSTRUCTIONS.md']);
    assert.ok(manifest.files['build-book.py']);
    assert.equal(manifest.files['ASSETS.json'], undefined);

    const before = await fs.stat(path.join(dir, '.trpg', 'INSTRUCTIONS.md'));
    await loadProject(root, project.id);
    const after = await fs.stat(path.join(dir, '.trpg', 'INSTRUCTIONS.md'));
    assert.equal(after.mtimeMs, before.mtimeMs);
  } finally {
    await fs.rm(base, { recursive: true, force: true });
  }
});

test('a plugin upgrade refreshes unmodified assets and keeps project edits', async () => {
  const { base, assets } = await fixture();
  try {
    const root = path.join(base, 'root');
    const project = await createProject(root, assets, { title: '测试模组', glossaryMode: 'blank' });
    const dir = path.join(root, project.id);
    await fs.writeFile(path.join(dir, '.trpg', 'STYLE.md'), '# project style\n', 'utf8');

    await writePackage(base, '1.1.0');
    await fs.writeFile(path.join(assets, 'INSTRUCTIONS.md'), '# instructions v2\n', 'utf8');
    await fs.writeFile(path.join(assets, 'build-book.py'), 'print("v2")\n', 'utf8');
    await fs.rm(path.join(assets, 'OLD.md'));
    configureAssets(assets);

    await loadProject(root, project.id);
    assert.equal(await readFile(dir, 'INSTRUCTIONS.md'), '# instructions v2\n');
    assert.equal(await readFile(dir, 'build-book.py'), 'print("v2")\n');
    assert.equal(await readFile(dir, 'STYLE.md'), '# project style\n');
    assert.equal(await exists(path.join(dir, '.trpg', 'OLD.md')), false);

    const manifest = await readManifest(dir);
    assert.equal(manifest.pluginVersion, '1.1.0');
    assert.equal(typeof manifest.files['STYLE.md'], 'string');

    await loadProject(root, project.id);
    assert.equal(await readFile(dir, 'STYLE.md'), '# project style\n');
  } finally {
    await fs.rm(base, { recursive: true, force: true });
  }
});

test('a project without a manifest gets one migration that keeps theme.css', async () => {
  const { base, assets } = await fixture();
  try {
    const root = path.join(base, 'root');
    const project = await createProject(root, assets, { title: '测试模组', glossaryMode: 'blank' });
    const dir = path.join(root, project.id);
    await fs.rm(path.join(dir, '.trpg', 'ASSETS.json'));
    await fs.writeFile(path.join(dir, '.trpg', 'theme.css'), 'body{color:#123}\n', 'utf8');

    await writePackage(base, '1.2.0');
    await fs.writeFile(path.join(assets, 'INSTRUCTIONS.md'), '# instructions v3\n', 'utf8');
    configureAssets(assets);

    await loadProject(root, project.id);
    assert.equal(await readFile(dir, 'INSTRUCTIONS.md'), '# instructions v3\n');
    assert.equal(await readFile(dir, 'theme.css'), 'body{color:#123}\n');
    const manifest = await readManifest(dir);
    assert.equal(manifest.pluginVersion, '1.2.0');
    assert.equal(manifest.files['theme.css'], null);
  } finally {
    await fs.rm(base, { recursive: true, force: true });
  }
});

test('sheet projects upgrade their asset copy too', async () => {
  const { base, assets } = await fixture();
  try {
    const root = path.join(base, 'sheet-root');
    const project = await createSheetProject(root, assets, { title: '测试车卡', notes: '规则' });
    const dir = path.join(root, project.id);
    const manifest = await readManifest(dir);
    assert.equal(manifest.pluginVersion, '1.0.0');

    await writePackage(base, '1.3.0');
    await fs.writeFile(path.join(assets, 'INSTRUCTIONS.md'), '# instructions v4\n', 'utf8');
    configureAssets(assets);
    await loadSheetProject(root, project.id);
    assert.equal(await readFile(dir, 'INSTRUCTIONS.md'), '# instructions v4\n');
    assert.equal((await readManifest(dir)).pluginVersion, '1.3.0');
  } finally {
    await fs.rm(base, { recursive: true, force: true });
  }
});

test('a crafted manifest cannot delete files outside .trpg on upgrade', async () => {
  const { base, assets } = await fixture();
  try {
    const root = path.join(base, 'root');
    const project = await createProject(root, assets, { title: '测试模组', glossaryMode: 'blank' });
    const dir = path.join(root, project.id);
    const trpg = path.join(dir, '.trpg');
    const outside = path.join(base, 'outside.txt');
    await fs.writeFile(outside, 'precious\n', 'utf8');
    const hash = createHash('sha256').update('precious\n').digest('hex');
    const rel = path.relative(trpg, outside).split(path.sep).join('/');
    assert.ok(rel.startsWith('..'), 'fixture must address outside the project');

    const manifest = await readManifest(dir);
    manifest.pluginVersion = '0.0.1';
    manifest.files[rel] = hash;
    await fs.writeFile(path.join(trpg, 'ASSETS.json'), JSON.stringify(manifest), 'utf8');

    await writePackage(base, '2.0.0');
    configureAssets(assets);
    await loadProject(root, project.id);

    assert.equal(await fs.readFile(outside, 'utf8'), 'precious\n', 'upgrade deleted an outside file');
    const after = await readManifest(dir);
    assert.equal(after.pluginVersion, '2.0.0');
    assert.equal(after.files[rel], undefined);
  } finally {
    await fs.rm(base, { recursive: true, force: true });
  }
});
