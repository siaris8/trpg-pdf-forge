import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { zstdDecompressSync } from 'node:zlib';

function decode(file) {
  const bytes = readFileSync(file);
  const starts = [];
  for (let i = 0; i < bytes.length - 4; i += 1) {
    if (bytes[i] === 0x28 && bytes[i + 1] === 0xb5 && bytes[i + 2] === 0x2f && bytes[i + 3] === 0xfd) starts.push(i);
  }
  let text = '';
  for (let i = 0; i < starts.length; i += 1) {
    const end = i + 1 < starts.length ? starts[i + 1] : bytes.length;
    try { text += zstdDecompressSync(bytes.subarray(starts[i], end)).toString('utf8') + '\n'; } catch {}
  }
  return text.split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

function files(target) {
  if (statSync(target).isFile()) return [target];
  const out = [];
  for (const e of readdirSync(target, { withFileTypes: true })) {
    if (e.isDirectory()) out.push(...files(path.join(target, e.name)));
    else if (e.name === 'session.v4.jsonl.zstd') out.push(path.join(target, e.name));
  }
  return out;
}

for (const target of process.argv.slice(2)) {
  for (const file of files(path.resolve(target))) {
    const events = decode(file);
    const byTool = {};
    const reads = {};
    const readChars = {};
    const inputs = [];
    let images = 0;
    let imageBytes = 0;
    let subagents = 0;
    const callArgs = new Map();
    for (const e of events) {
      if (e.type === 'tool/call') {
        const name = e.data?.name || '?';
        callArgs.set(e.data?.callId, { name, args: e.data?.arguments });
        if (name === 'read_image') images += 1;
        if (name === 'subagent' || name === 'subagent_fork') subagents += 1;
        if (name === 'read' || name === 'grep' || name === 'glob') {
          try {
            const a = JSON.parse(e.data?.arguments || '{}');
            const key = a.file_path || a.path || a.pattern || '?';
            reads[`${name} ${key}`] = (reads[`${name} ${key}`] || 0) + 1;
          } catch {}
        }
      }
      if (e.type === 'tool/result') {
        const call = callArgs.get(e.data?.message?.toolCallId || e.data?.toolCallId);
        const name = call?.name || '?';
        const content = e.data?.message?.content || [];
        let chars = 0;
        for (const part of content) {
          if (part.type === 'text') chars += (part.text || '').length;
          if (part.type === 'image') imageBytes += 1;
        }
        const row = byTool[name] || (byTool[name] = { calls: 0, chars: 0 });
        row.calls += 1;
        row.chars += chars;
        if (call?.name === 'read' || call?.name === 'read_image') {
          try {
            const a = JSON.parse(call.args || '{}');
            const key = a.file_path || '?';
            readChars[key] = (readChars[key] || 0) + chars;
          } catch {}
        }
      }
      if (e.type === 'assistant/message' && e.data?.usage) inputs.push(Number(e.data.usage.inputTokens || 0) + Number(e.data.usage.cacheReadTokens || 0));
    }
    const top = Object.entries(byTool).sort((a, b) => b[1].chars - a[1].chars).slice(0, 10);
    const repeat = Object.entries(reads).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 12);
    inputs.sort((a, b) => a - b);
    console.log(`\n=== ${path.basename(path.dirname(file))} (${path.basename(path.dirname(path.dirname(file)))})`);
    console.log('steps-with-usage:', inputs.length, 'median-context:', inputs[Math.floor(inputs.length / 2)] || 0, 'max-context:', inputs[inputs.length - 1] || 0, 'images:', images, 'subagents:', subagents);
    console.log('tool result chars:', top.map(([n, r]) => `${n}=${r.calls}/${r.chars}`).join(' '));
    console.log('repeated reads:', repeat.map(([k, n]) => `${n}x ${k}`).join(' | ') || '(none)');
    console.log('top read chars:', Object.entries(readChars).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, n]) => `${n} ${k}`).join(' | '));
  }
}
