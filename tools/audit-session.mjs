#!/usr/bin/env node
/**
 * Read-only audit of a DSH session log.
 * Usage: node audit-session.mjs <session.v4.jsonl.zstd | session-dir> [--json]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { zstdDecompressSync } from 'node:zlib';

const input = process.argv[2];
if (!input) {
  console.error('usage: node audit-session.mjs <session.v4.jsonl.zstd | session-dir>');
  process.exit(2);
}

function sessionFiles(target) {
  if (statSync(target).isFile()) return [target];
  const found = [];
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    if (entry.isDirectory()) found.push(...sessionFiles(path.join(target, entry.name)));
    else if (entry.name === 'session.v4.jsonl.zstd') found.push(path.join(target, entry.name));
  }
  return found;
}

function decode(file) {
  const bytes = readFileSync(file);
  const starts = [];
  for (let index = 0; index < bytes.length - 4; index += 1) {
    if (bytes[index] === 0x28 && bytes[index + 1] === 0xb5 && bytes[index + 2] === 0x2f && bytes[index + 3] === 0xfd) {
      starts.push(index);
    }
  }
  let text = '';
  for (let index = 0; index < starts.length; index += 1) {
    const end = index + 1 < starts.length ? starts[index + 1] : bytes.length;
    try {
      text += zstdDecompressSync(bytes.subarray(starts[index], end)).toString('utf8') + '\n';
    } catch {
      // A magic-looking sequence inside a frame; skip it.
    }
  }
  return text.split(/\r?\n/).filter(Boolean).map((line) => {
    try { return JSON.parse(line); } catch { return null; }
  }).filter(Boolean);
}

function audit(file) {
  const events = decode(file);
  const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 0 };
  const tools = {};
  let steps = 0;
  let calls = 0;
  let images = 0;
  let maxContext = 0;
  let session = null;
  for (const event of events) {
    if (event.type === 'session') session = event;
    if (event.type === 'assistant/message' && event.data?.usage) {
      steps += 1;
      const value = event.data.usage;
      for (const key of Object.keys(usage)) usage[key] += Number(value[key] || 0);
      maxContext = Math.max(maxContext, Number(value.cacheReadTokens || 0));
    }
    if (event.type === 'tool/call') {
      calls += 1;
      const name = event.data?.name || event.data?.toolName || '?';
      tools[name] = (tools[name] || 0) + 1;
      if (name === 'read_image') images += 1;
    }
  }
  return {
    file,
    id: session?.id || null,
    cwd: session?.cwd || null,
    steps,
    calls,
    images,
    maxContext,
    tools,
    usage,
    estimatedInputCostUnits: Math.round(usage.inputTokens / 1000),
    note: 'Read-only local audit; cache-read prices vary by provider.',
  };
}

const files = sessionFiles(path.resolve(input));
const rows = files.map(audit);
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(rows.length === 1 ? rows[0] : rows, null, 2));
} else {
  for (const row of rows) {
    console.log(`${path.basename(path.dirname(row.file))}: steps=${row.steps} calls=${row.calls} images=${row.images} `
      + `maxContext=${row.maxContext} input=${row.usage.inputTokens} output=${row.usage.outputTokens} `
      + `cacheRead=${row.usage.cacheReadTokens}`);
    console.log(`  tools=${JSON.stringify(row.tools)}`);
  }
}
