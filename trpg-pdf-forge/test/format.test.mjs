import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const runner = path.join(root, 'assets', 'run-python.mjs');
const builder = path.join(root, 'assets', 'build-book.py');
const checker = path.join(root, 'assets', 'batch-check.py');

function python(args, cwd) {
  return execFileSync(process.execPath, [runner, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

async function project(pages) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trpg-format-'));
  await fs.mkdir(path.join(dir, 'work', 'pages'), { recursive: true });
  await fs.mkdir(path.join(dir, 'book'), { recursive: true });
  await fs.mkdir(path.join(dir, '.trpg'), { recursive: true });
  await fs.writeFile(path.join(dir, '.trpg', 'theme.css'), 'body{color:#000}\n', 'utf8');
  for (const [name, spec] of Object.entries(pages)) {
    await fs.writeFile(path.join(dir, 'work', 'pages', name), JSON.stringify(spec), 'utf8');
  }
  return dir;
}

test('mixed shapes in one book are normalized to term entries', async () => {
  const dir = await project({
    'p1.json': {
      src: [1],
      h2: '能力',
      top: [
        { type: 'h4', text: '护盾' },
        { type: 'p', text: '格挡一次攻击，直到你的下一回合。' },
      ],
    },
    'p2.json': {
      src: [2],
      h2: '能力（续）',
      top: [
        { type: 'p', text: '闪避：快速闪开一次攻击。' },
        { type: 'p', text: '反击：用武器回敬一次。' },
        { type: 'p', text: '注意：这些只是示例。' },
      ],
    },
  });
  try {
    python([builder, '--root', dir, '--all', '--out', 'book/body.html', '--title', '测试'], dir);
    const html = await fs.readFile(path.join(dir, 'book', 'body.html'), 'utf8');
    assert.match(html, /<h4 class="term">闪避<\/h4><p class="term-body">快速闪开一次攻击。<\/p>/);
    assert.match(html, /<h4 class="term">反击<\/h4><p class="term-body">用武器回敬一次。<\/p>/);
    assert.match(html, /<p>注意：这些只是示例。<\/p>/);
    assert.match(html, /<h4>护盾<\/h4>/);
    assert.ok(!html.includes('>闪避：'));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('a book that is consistently inline keeps its own single shape', async () => {
  const dir = await project({
    'p1.json': {
      src: [1],
      h2: '能力',
      top: [
        { type: 'p', text: '力场：制造一面短暂的护罩。' },
        { type: 'p', text: '推进：瞬间加速冲过一段距离。' },
      ],
    },
    'p2.json': {
      src: [2],
      h2: '能力（续）',
      top: [
        { type: 'p', text: '扫描：读出附近能量波动。' },
        { type: 'p', text: '干扰：打断对方的施法。' },
      ],
    },
  });
  try {
    python([builder, '--root', dir, '--all', '--out', 'book/body.html', '--title', '测试'], dir);
    const html = await fs.readFile(path.join(dir, 'book', 'body.html'), 'utf8');
    assert.match(html, /<p>力场：制造一面短暂的护罩。<\/p>/);
    assert.match(html, /<p>扫描：读出附近能量波动。<\/p>/);
    assert.ok(!html.includes('<h4 class="term">'));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('a lone inline entry stays prose even when the label heads the book', async () => {
  const dir = await project({
    'p1.json': {
      src: [1],
      h2: '能力',
      top: [
        { type: 'h4', text: '护盾' },
        { type: 'p', text: '格挡一次攻击。' },
      ],
    },
    'p2.json': {
      src: [2],
      h2: '能力（续）',
      top: [
        { type: 'p', text: '护盾：也可以替同伴挡一次。' },
        { type: 'p', text: '注意：这是单独的一句行文。' },
      ],
    },
  });
  try {
    python([builder, '--root', dir, '--all', '--out', 'book/body.html', '--title', '测试'], dir);
    const html = await fs.readFile(path.join(dir, 'book', 'body.html'), 'utf8');
    assert.match(html, /<p>护盾：也可以替同伴挡一次。<\/p>/);
    assert.match(html, /<p>注意：这是单独的一句行文。<\/p>/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('prose colons are not mistaken for definition entries', async () => {
  const dir = await project({
    'p1.json': {
      src: [1],
      h2: '能力',
      top: [
        { type: 'h4', text: '护盾' },
        { type: 'p', text: '格挡一次攻击。' },
      ],
    },
    'p2.json': {
      src: [2],
      h2: '规则',
      top: [
        { type: 'p', text: '不妨这样想：如果另一位玩家投入了点数，她就想当那个按快门的人。' },
        { type: 'p', text: '关系还能带来资源：钱、车、许可，这些能为侦探铺路。' },
        { type: 'p', text: '成功：对目标伤害 +3。失败：侦探立刻吃 3 点冷静伤害。' },
        { type: 'p', text: '成功：对目标伤害 +1。' },
      ],
    },
  });
  try {
    python([builder, '--root', dir, '--all', '--out', 'book/body.html', '--title', '测试'], dir);
    const html = await fs.readFile(path.join(dir, 'book', 'body.html'), 'utf8');
    assert.ok(!html.includes('<h4 class="term">'));
    assert.match(html, /<p>不妨这样想：如果另一位玩家投入了点数/);
    assert.match(html, /<p>成功：对目标伤害 \+3。失败：侦探立刻吃 3 点冷静伤害。<\/p>/);
    assert.match(html, /<p>成功：对目标伤害 \+1。<\/p>/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('an explicit term block renders like a heading entry', async () => {
  const dir = await project({
    'p1.json': {
      src: [1],
      h2: '能力',
      top: [{ type: 'term', name: '护盾', text: '格挡一次攻击。' }],
    },
  });
  try {
    python([builder, '--root', dir, '--all', '--out', 'book/body.html', '--title', '测试'], dir);
    const html = await fs.readFile(path.join(dir, 'book', 'body.html'), 'utf8');
    assert.match(html, /<h4 class="term">护盾<\/h4><p class="term-body">格挡一次攻击。<\/p>/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('batch-check reports the mixed shape without blocking on it', async () => {
  const dir = await project({
    'p1.json': {
      src: [1],
      h2: '能力',
      top: [
        { type: 'h4', text: '护盾' },
        { type: 'p', text: '格挡一次攻击。' },
      ],
    },
    'p2.json': {
      src: [2],
      h2: '能力（续）',
      top: [
        { type: 'p', text: '闪避：快速闪开一次攻击。' },
        { type: 'p', text: '反击：用武器回敬一次。' },
      ],
    },
  });
  try {
    await fs.mkdir(path.join(dir, 'work'), { recursive: true });
    await fs.writeFile(path.join(dir, 'work', 'batches.json'), JSON.stringify({
      totalSourcePages: 2,
      batches: [{ id: 'b00', pages: [1, 2] }],
    }), 'utf8');
    let failed = false;
    try {
      python([checker, '--root', dir, '--batch', 'b00'], dir);
    } catch (error) {
      // Proof is absent, so the batch itself fails; the format audit must still run.
      failed = true;
      assert.equal(error.status, 1);
    }
    assert.equal(failed, true);
    const check = JSON.parse(await fs.readFile(path.join(dir, 'work', 'batches', 'b00', 'CHECK.json'), 'utf8'));
    assert.equal(check.format.style, 'heading');
    assert.ok(check.format.issues.some((issue) => issue.code === 'mixed-shapes'));
    assert.ok(check.warnings.some((warning) => warning.includes('排版形状')));
    const qa = JSON.parse(await fs.readFile(path.join(dir, 'work', 'FORMAT-QA.json'), 'utf8'));
    assert.equal(qa.style, 'heading');
    assert.equal(qa.issues[0].code, 'mixed-shapes');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
