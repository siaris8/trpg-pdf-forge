import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { resolveSheetRoot } from './config.mjs';
import { resolveSheetRoots, samePath, validatedWorkspace } from './roots.mjs';
import { configureAssets } from './assets.mjs';
import {
  createSheetProject,
  finalizeSheetProject,
  findSheetRoot,
  listAllSheetProjects,
  loadSheetProject,
  MAX_SOURCE_BYTES,
  saveSheetSource,
  sheetFileStat,
  sheetPublic,
  writeSheetReview,
} from './sheet-store.mjs';
import { listTrash, purgeTrash, restoreTrash, trashProject } from './trash.mjs';
import { exists, httpError, mimeFor, readJsonBody, safeProjectId, serveError } from './util.mjs';

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function failure(error) {
  const { status, body } = serveError(error);
  return json(body, status);
}

/** The panel polls every few seconds; serve repeats from a short-lived cache. */
let listCache = { at: 0, key: '', value: null };

function bustListCache() {
  listCache = { at: 0, key: '', value: null };
}

const MUTATING_PATHS = new Set([
  '/api/trpg-sheets/projects',
  '/api/trpg-sheets/upload',
  '/api/trpg-sheets/finalize',
  '/api/trpg-sheets/action',
  '/api/trpg-sheets/delete',
  '/api/trpg-sheets/trash/restore',
  '/api/trpg-sheets/trash/purge',
]);

async function bodyJson(request) {
  return readJsonBody(request);
}

function requireProjectId(value) {
  const id = safeProjectId(value);
  if (!id.startsWith('sheet-')) throw httpError(400, '项目 ID 无效。');
  return id;
}

/** The Session workspace the UI reports for this request (`?cwd=`), if any. */
function workspaceOf(request) {
  try {
    return new URL(request.url).searchParams.get('cwd') || undefined;
  } catch {
    return undefined;
  }
}

function root(ctx, workspace) {
  return validatedWorkspace(ctx, workspace).then((safe) => resolveSheetRoot(ctx, safe));
}

async function knownRoots(ctx, workspace) {
  return resolveSheetRoots(ctx, workspace);
}

async function rootOf(ctx, id, workspace) {
  const found = await findSheetRoot(await knownRoots(ctx, workspace), id);
  if (!found) throw httpError(404, '找不到这个项目。');
  return found;
}

async function knownRoot(ctx, value) {
  if (typeof value !== 'string' || !value.trim()) throw httpError(400, '缺少项目目录。');
  const found = (await knownRoots(ctx)).find((candidate) => samePath(candidate, value));
  if (!found) throw httpError(400, '项目目录不在已知范围内。');
  return found;
}

async function info(ctx, assetsDir, version, request) {
  const workspace = workspaceOf(request);
  const current = await root(ctx, workspace);
  const roots = await knownRoots(ctx, workspace);
  return json({
    ok: true,
    version,
    root: current,
    rootExists: await exists(current),
    roots,
    demo: await exists(path.join(assetsDir, 'sheet-demo.xlsx')),
    maxSourceBytes: MAX_SOURCE_BYTES,
  });
}

async function create(ctx, assetsDir, request) {
  const input = await bodyJson(request);
  const project = await createSheetProject(await root(ctx, workspaceOf(request)), assetsDir, input);
  return json({ ok: true, project });
}

async function upload(ctx, request) {
  if (!request.body) throw httpError(400, '没有收到文件内容。');
  const url = new URL(request.url);
  const projectId = requireProjectId(url.searchParams.get('projectId'));
  const name = url.searchParams.get('name') || '';
  const found = await rootOf(ctx, projectId, workspaceOf(request));
  const file = await saveSheetSource(found, projectId, name, Readable.fromWeb(request.body), MAX_SOURCE_BYTES);
  return json(file);
}

async function finalize(ctx, request) {
  const input = await bodyJson(request);
  const projectId = requireProjectId(input.projectId);
  return json(await finalizeSheetProject(await rootOf(ctx, projectId, workspaceOf(request)), projectId));
}

async function list(ctx, request) {
  const workspace = workspaceOf(request);
  const roots = await knownRoots(ctx, workspace);
  const key = roots.join('|');
  const now = Date.now();
  if (listCache.value && listCache.key === key && now - listCache.at < 2000) return json(listCache.value);
  const value = { ok: true, root: await root(ctx, workspace), roots, projects: await listAllSheetProjects(roots) };
  listCache = { at: now, key, value };
  return json(value);
}

async function action(ctx, request) {
  const input = await bodyJson(request);
  const projectId = requireProjectId(input.projectId);
  const decision = input.decision === 'approve' ? 'approve' : input.decision === 'changes' ? 'changes' : null;
  if (!decision) throw httpError(400, '审核决定无效。');
  return json(await writeSheetReview(await rootOf(ctx, projectId, workspaceOf(request)), projectId, decision, input.note));
}

async function file(ctx, request) {
  const url = new URL(request.url);
  const projectId = requireProjectId(url.searchParams.get('projectId'));
  const relative = url.searchParams.get('path') || '';
  if (!relative) throw httpError(400, '缺少文件路径。');
  const { dir } = await loadSheetProject(await rootOf(ctx, projectId, workspaceOf(request)), projectId);
  const { file: resolved, size } = await sheetFileStat(dir, relative);
  const extension = path.extname(resolved).toLowerCase();
  let type = mimeFor(resolved);
  if (extension === '.html') type = 'text/plain; charset=utf-8';
  const download = url.searchParams.get('download') === '1';
  const fileName = path.basename(resolved);
  return new Response(Readable.toWeb(createReadStream(resolved)), {
    status: 200,
    headers: {
      'content-type': type,
      'content-length': String(size),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    },
  });
}

async function demo(assetsDir, request) {
  const url = new URL(request.url);
  const name = path.basename(url.searchParams.get('name') || '');
  if (!new Set(['sheet-demo.xlsx', 'sheet-demo-preview.png']).has(name)) throw httpError(404, '示例文件不存在。');
  const file = path.join(assetsDir, name);
  if (!(await exists(file))) throw httpError(404, '示例还没有生成。');
  const data = await fs.readFile(file);
  return new Response(data, {
    headers: {
      'content-type': mimeFor(name),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  });
}

async function remove(ctx, request) {
  const input = await bodyJson(request);
  const projectId = requireProjectId(input.projectId);
  const projectRoot = await rootOf(ctx, projectId, workspaceOf(request));
  const trashed = await trashProject(projectRoot, projectId, 'sheet');
  return json({ ok: true, trashed });
}

async function trashList(ctx, request) {
  const roots = await knownRoots(ctx, workspaceOf(request));
  const items = [];
  for (const projectRoot of roots) {
    items.push(...(await listTrash(projectRoot, 'sheet')));
  }
  items.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));
  return json({ ok: true, items });
}

async function trashRestore(ctx, request) {
  const input = await bodyJson(request);
  const projectRoot = await knownRoot(ctx, input.root);
  const projectId = await restoreTrash(projectRoot, input.trashId, 'sheet');
  const state = await loadSheetProject(projectRoot, projectId);
  return json({ ok: true, project: sheetPublic(state, state.dir) });
}

async function trashPurge(ctx, request) {
  const input = await bodyJson(request);
  const projectRoot = await knownRoot(ctx, input.root);
  await purgeTrash(projectRoot, input.trashId, 'sheet');
  return json({ ok: true });
}

export function installSheetRoutes(ctx, options) {
  const assetsDir = options.assetsDir;
  configureAssets(assetsDir);
  const handlers = [
    { path: '/api/trpg-sheets/info', methods: ['GET'], requestBody: 'buffered', fetch: (request) => info(ctx, assetsDir, options.version, request).catch(failure) },
    { path: '/api/trpg-sheets/projects', methods: ['POST'], requestBody: 'buffered', fetch: (request) => create(ctx, assetsDir, request).catch(failure) },
    { path: '/api/trpg-sheets/upload', methods: ['POST'], requestBody: 'buffered', fetch: (request) => upload(ctx, request).catch(failure) },
    { path: '/api/trpg-sheets/finalize', methods: ['POST'], requestBody: 'buffered', fetch: (request) => finalize(ctx, request).catch(failure) },
    { path: '/api/trpg-sheets/list', methods: ['POST'], requestBody: 'buffered', fetch: (request) => list(ctx, request).catch(failure) },
    { path: '/api/trpg-sheets/action', methods: ['POST'], requestBody: 'buffered', fetch: (request) => action(ctx, request).catch(failure) },
    { path: '/api/trpg-sheets/delete', methods: ['POST'], requestBody: 'buffered', fetch: (request) => remove(ctx, request).catch(failure) },
    { path: '/api/trpg-sheets/trash/list', methods: ['POST'], requestBody: 'buffered', fetch: (request) => trashList(ctx, request).catch(failure) },
    { path: '/api/trpg-sheets/trash/restore', methods: ['POST'], requestBody: 'buffered', fetch: (request) => trashRestore(ctx, request).catch(failure) },
    { path: '/api/trpg-sheets/trash/purge', methods: ['POST'], requestBody: 'buffered', fetch: (request) => trashPurge(ctx, request).catch(failure) },
    { path: '/api/trpg-sheets/file', methods: ['GET'], requestBody: 'buffered', fetch: (request) => file(ctx, request).catch(failure) },
    { path: '/api/trpg-sheets/demo', methods: ['GET'], requestBody: 'buffered', fetch: (request) => demo(assetsDir, request).catch(failure) },
  ];
  for (const handler of handlers) {
    const run = (request) => handler.fetch(request).then((response) => {
      if (MUTATING_PATHS.has(handler.path) && response.status < 400) bustListCache();
      return response;
    });
    ctx.effect(
      () => ctx.connection.fetch.register({ ...handler, fetch: run }),
      `trpg-sheets: exact route ${handler.path}`,
    );
  }
}
