import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import {
  MAX_ASSET_BYTES,
  MAX_GLOSSARY_BYTES,
  MAX_PDF_BYTES,
  resolveProjectsRoot,
} from './config.mjs';
import { resolveProjectRoots, samePath, validatedWorkspace } from './roots.mjs';
import { configureAssets } from './assets.mjs';
import {
  assertUploadName,
  createProject,
  finalizeProject,
  findProjectRoot,
  inspectFiles,
  listAllProjects,
  loadProject,
  projectFileStat,
  publicProject,
  saveUpload,
  writeReview,
} from './store.mjs';
import { listTrash, purgeTrash, restoreTrash, trashProject } from './trash.mjs';
import { deriveWorkflow } from './workflow.mjs';
import { acceptIssue, collectIssues, unacceptIssue } from './issues.mjs';
import {
  exists,
  httpError,
  mimeFor,
  readJsonBody,
  safeProjectId,
  serveError,
} from './util.mjs';

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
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
  '/api/trpg-studio/projects',
  '/api/trpg-studio/upload',
  '/api/trpg-studio/finalize',
  '/api/trpg-studio/action',
  '/api/trpg-studio/delete',
  '/api/trpg-studio/trash/restore',
  '/api/trpg-studio/trash/purge',
]);

async function bodyJson(request) {
  return readJsonBody(request);
}

function requireProjectId(value) {
  return safeProjectId(value);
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
  return validatedWorkspace(ctx, workspace).then((safe) => resolveProjectsRoot(ctx, safe));
}

async function knownRoots(ctx, workspace) {
  return resolveProjectRoots(ctx, workspace);
}

/** Resolve the root that owns a project id (projects may live in any known workspace). */
async function rootOf(ctx, id, workspace) {
  const found = await findProjectRoot(await knownRoots(ctx, workspace), id);
  if (!found) throw httpError(404, '找不到这个项目。');
  return found;
}

/** Validate a client-supplied root against the discovered roots. */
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
    demo: await exists(path.join(assetsDir, 'demo', 'preview.png')),
    maxPdfBytes: MAX_PDF_BYTES,
    maxGlossaryBytes: MAX_GLOSSARY_BYTES,
    maxAssetBytes: MAX_ASSET_BYTES,
  });
}

async function create(ctx, assetsDir, request) {
  const input = await bodyJson(request);
  const project = await createProject(await root(ctx, workspaceOf(request)), assetsDir, input);
  return json({ ok: true, project });
}

/** Consume the rest of a streaming request body before replying.
 * The Host destroys a streaming request whose handler left bytes unread, and
 * Node 24 then throws an uncatchable AbortError from its web-stream adapter,
 * which exits the whole Host. Draining to EOF keeps the connection clean; the
 * alternative is a crashed app on any rejected upload. */
async function drainBody(request) {
  const body = request.body;
  if (!body || body.locked) return;
  try {
    for await (const _chunk of body) { /* discard */ }
  } catch {
    // The peer went away; there is nothing left to drain.
  }
}

async function upload(ctx, request) {
  try {
    if (!request.body) throw httpError(400, '没有收到文件内容。');
    const url = new URL(request.url);
    const projectId = requireProjectId(url.searchParams.get('projectId'));
    const kind = url.searchParams.get('kind');
    if (!['source', 'glossary', 'asset'].includes(kind)) throw httpError(400, '上传类型无效。');
    const name = url.searchParams.get('name') || '';
    // Validate before the body is touched: a rejection must still be able to drain it.
    assertUploadName(kind, name);
    const limit = kind === 'source' ? MAX_PDF_BYTES : kind === 'glossary' ? MAX_GLOSSARY_BYTES : MAX_ASSET_BYTES;
    const found = await rootOf(ctx, projectId, workspaceOf(request));
    const file = await saveUpload(found, projectId, kind, name, Readable.fromWeb(request.body), limit);
    return json(file);
  } catch (error) {
    await drainBody(request);
    throw error;
  }
}

async function finalize(ctx, request) {
  const input = await bodyJson(request);
  const projectId = requireProjectId(input.projectId);
  const result = await finalizeProject(await rootOf(ctx, projectId, workspaceOf(request)), projectId);
  return json(result);
}

async function list(ctx, assetsDir, request) {
  const workspace = workspaceOf(request);
  const roots = await knownRoots(ctx, workspace);
  const key = roots.join('|');
  const now = Date.now();
  if (listCache.value && listCache.key === key && now - listCache.at < 2000) return json(listCache.value);
  const projects = await listAllProjects(roots, assetsDir);
  const value = { ok: true, root: await root(ctx, workspace), roots, projects };
  listCache = { at: now, key, value };
  return json(value);
}

async function action(ctx, request) {
  const input = await bodyJson(request);
  const projectId = requireProjectId(input.projectId);
  const decision = input.decision === 'approve' ? 'approve' : input.decision === 'changes' ? 'changes' : null;
  if (!decision) throw httpError(400, '审核决定无效。');
  const result = await writeReview(await rootOf(ctx, projectId, workspaceOf(request)), projectId, decision, input.note);
  return json(result);
}

async function file(ctx, request) {
  const url = new URL(request.url);
  const projectId = requireProjectId(url.searchParams.get('projectId'));
  const relative = url.searchParams.get('path') || '';
  if (!relative) throw httpError(400, '缺少文件路径。');
  const { dir } = await loadProject(await rootOf(ctx, projectId, workspaceOf(request)), projectId);
  const { file: resolved, size } = await projectFileStat(dir, relative);
  const extension = path.extname(resolved).toLowerCase();
  let type = mimeFor(resolved);
  if (extension === '.html') type = 'text/plain; charset=utf-8';
  const download = url.searchParams.get('download') === '1';
  const fileName = path.basename(resolved);
  const headers = {
    'content-type': type,
    'content-length': String(size),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(fileName)}`,
  };
  const stream = Readable.toWeb(createReadStream(resolved));
  return new Response(stream, { status: 200, headers });
}

async function issues(ctx, request) {
  const url = new URL(request.url);
  const projectId = requireProjectId(url.searchParams.get('projectId'));
  const { project, dir } = await loadProject(await rootOf(ctx, projectId, workspaceOf(request)), projectId);
  const files = await inspectFiles(dir);
  const workflow = deriveWorkflow(project, files);
  return json(await collectIssues(dir, project, files, workflow));
}

async function issueAccept(ctx, request) {
  const input = await bodyJson(request);
  const projectId = requireProjectId(input.projectId);
  const { dir } = await loadProject(await rootOf(ctx, projectId, workspaceOf(request)), projectId);
  return json(await acceptIssue(dir, input.key, input.note));
}

async function issueUnaccept(ctx, request) {
  const input = await bodyJson(request);
  const projectId = requireProjectId(input.projectId);
  const { dir } = await loadProject(await rootOf(ctx, projectId, workspaceOf(request)), projectId);
  return json(await unacceptIssue(dir, input.key));
}

async function demo(assetsDir, request) {
  const url = new URL(request.url);
  const name = path.basename(url.searchParams.get('name') || '');
  const allowed = new Set(['preview.png', 'hard.png', 'tables.png', 'preview.pdf', 'hard.pdf', 'tables.pdf', 'contact-sheet.png']);
  if (!allowed.has(name)) throw httpError(404, '示例文件不存在。');
  const file = path.join(assetsDir, 'demo', name);
  if (!(await exists(file))) throw httpError(404, '示例还没有导出。');
  const data = await fs.readFile(file);
  return new Response(data, {
    headers: {
      'content-type': mimeFor(name),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

async function remove(ctx, request) {
  const input = await bodyJson(request);
  const projectId = requireProjectId(input.projectId);
  const projectRoot = await rootOf(ctx, projectId, workspaceOf(request));
  const trashed = await trashProject(projectRoot, projectId, 'project');
  return json({ ok: true, trashed });
}

async function trashList(ctx, request) {
  const roots = await knownRoots(ctx, workspaceOf(request));
  const items = [];
  for (const projectRoot of roots) {
    items.push(...(await listTrash(projectRoot, 'project')));
  }
  items.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));
  return json({ ok: true, items });
}

async function trashRestore(ctx, request) {
  const input = await bodyJson(request);
  const projectRoot = await knownRoot(ctx, input.root);
  const projectId = await restoreTrash(projectRoot, input.trashId, 'project');
  const { project, dir } = await loadProject(projectRoot, projectId);
  return json({ ok: true, project: publicProject(project, dir, await inspectFiles(dir)) });
}

async function trashPurge(ctx, request) {
  const input = await bodyJson(request);
  const projectRoot = await knownRoot(ctx, input.root);
  await purgeTrash(projectRoot, input.trashId, 'project');
  return json({ ok: true });
}

/**
 * Register the studio's owner-only exact routes on the shared DSH connection.
 * @param ctx - Host context carrying `connection`.
 * @param options - package assets directory.
 */
export function installRoutes(ctx, options) {
  const assetsDir = options.assetsDir;
  configureAssets(assetsDir);
  const handlers = [
    {
      path: '/api/trpg-studio/info',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: (request) => info(ctx, assetsDir, options.version, request).catch(failure),
    },
    {
      path: '/api/trpg-studio/projects',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => create(ctx, assetsDir, request).catch(failure),
    },
    {
      path: '/api/trpg-studio/upload',
      methods: ['POST'],
      requestBody: 'streaming',
      fetch: (request) => upload(ctx, request).catch(failure),
    },
    {
      path: '/api/trpg-studio/finalize',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => finalize(ctx, request).catch(failure),
    },
    {
      path: '/api/trpg-studio/list',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => list(ctx, assetsDir, request).catch(failure),
    },
    {
      path: '/api/trpg-studio/action',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => action(ctx, request).catch(failure),
    },
    {
      path: '/api/trpg-studio/delete',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => remove(ctx, request).catch(failure),
    },
    {
      path: '/api/trpg-studio/trash/list',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => trashList(ctx, request).catch(failure),
    },
    {
      path: '/api/trpg-studio/trash/restore',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => trashRestore(ctx, request).catch(failure),
    },
    {
      path: '/api/trpg-studio/trash/purge',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => trashPurge(ctx, request).catch(failure),
    },
    {
      path: '/api/trpg-studio/file',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: (request) => file(ctx, request).catch(failure),
    },
    {
      path: '/api/trpg-studio/issues',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: (request) => issues(ctx, request).catch(failure),
    },
    {
      path: '/api/trpg-studio/issues/accept',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => issueAccept(ctx, request).catch(failure),
    },
    {
      path: '/api/trpg-studio/issues/unaccept',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => issueUnaccept(ctx, request).catch(failure),
    },
    {
      path: '/api/trpg-studio/demo',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: (request) => demo(assetsDir, request).catch(failure),
    },
  ];
  for (const handler of handlers) {
    const run = (request) => handler.fetch(request).then((response) => {
      if (MUTATING_PATHS.has(handler.path) && response.status < 400) bustListCache();
      return response;
    });
    ctx.effect(
      () => ctx.connection.fetch.register({ ...handler, fetch: run }),
      `trpg-studio: exact route ${handler.path}`,
    );
  }
}
