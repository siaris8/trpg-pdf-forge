import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { safeJoin, writeJsonAtomic } from './util.mjs';

/**
 * Project-local copy of the plugin's helper assets.
 *
 * Every project receives a `.trpg/` copy of `assets/` at creation. Without a
 * version record, later fixes to those scripts/templates/guides only reach new
 * projects, and existing ones have to be patched by hand. This module records a
 * manifest and refreshes a project's copy when the installed plugin version
 * changes, while keeping files the project has modified.
 */

const MANIFEST = 'ASSETS.json';
const SKIP_DIRS = new Set(['demo', '__pycache__', '.pytest_cache']);

let configuredAssets = null;
let versionCache = { file: null, stamp: null, version: null };
const ready = new Map(); // project dir -> plugin version already applied
const inFlight = new Map(); // project dir -> Promise

/** Called once by the route installer with the package's `assets` directory. */
export function configureAssets(assetsDir) {
  configuredAssets = assetsDir ? path.resolve(assetsDir) : null;
  versionCache = { file: null, stamp: null, version: null };
  ready.clear();
  inFlight.clear();
}

/** The installed plugin version, read from the package.json next to `assets/`. */
export async function pluginVersion() {
  if (!configuredAssets) return null;
  const file = path.join(path.dirname(configuredAssets), 'package.json');
  let stat;
  try {
    stat = await fs.stat(file);
  } catch {
    return null;
  }
  if (versionCache.file === file && versionCache.stamp === stat.mtimeMs) return versionCache.version;
  let version = null;
  try {
    const pkg = JSON.parse(await fs.readFile(file, 'utf8'));
    if (typeof pkg?.version === 'string' && pkg.version.trim()) version = pkg.version.trim();
  } catch {
    version = null;
  }
  versionCache = { file, stamp: stat.mtimeMs, version };
  return version;
}

async function listFiles(root, base = '') {
  const out = [];
  let entries;
  try {
    entries = await fs.readdir(path.join(root, base), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const rel = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...await listFiles(root, rel));
    else if (entry.isFile() && rel !== MANIFEST) out.push(rel);
  }
  return out;
}

async function hashFile(file) {
  const buffer = await fs.readFile(file);
  return createHash('sha256').update(buffer).digest('hex');
}

async function hashIfExists(file) {
  try {
    return await hashFile(file);
  } catch {
    return null;
  }
}

/** Write the manifest for a freshly created project (after the asset copy). */
export async function writeManifest(dir) {
  const version = await pluginVersion();
  const trpg = path.join(dir, '.trpg');
  const files = {};
  for (const rel of await listFiles(trpg)) {
    const hash = await hashIfExists(path.join(trpg, rel));
    if (hash) files[rel] = hash;
  }
  await writeJsonAtomic(path.join(trpg, MANIFEST), { schemaVersion: 1, pluginVersion: version, files });
  return { version, count: Object.keys(files).length };
}

/**
 * Bring a project's `.trpg` copy up to the installed plugin version.
 *
 * Files whose current hash still matches the manifest (unmodified since the
 * previous copy) are replaced; modified files are kept and recorded so they
 * stay untouched on later upgrades. Files the package no longer ships are
 * removed when unmodified. A legacy project without a manifest gets one full
 * migration, keeping `theme.css` because it is the one file a project may style.
 */
export async function ensureProjectAssets(dir) {
  const version = await pluginVersion();
  if (!version || !configuredAssets) return { ok: false, refreshed: false, reason: 'not-configured' };
  try {
    if (!(await fs.stat(dir)).isDirectory()) return { ok: false, refreshed: false, reason: 'missing-project' };
  } catch {
    return { ok: false, refreshed: false, reason: 'missing-project' };
  }
  if (ready.get(dir) === version) return { ok: true, refreshed: false, version };
  if (ready.size > 512) ready.clear();
  if (inFlight.has(dir)) return inFlight.get(dir);
  const task = refresh(dir, version)
    .then((result) => {
      if (result.ok) ready.set(dir, version);
      return result;
    })
    .catch((error) => ({ ok: false, refreshed: false, version, error: String(error?.message || error) }))
    .finally(() => inFlight.delete(dir));
  inFlight.set(dir, task);
  return task;
}

async function refresh(dir, version) {
  const trpg = path.join(dir, '.trpg');
  const manifestPath = path.join(trpg, MANIFEST);
  let manifest = null;
  try {
    manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  } catch {
    manifest = null;
  }
  if (manifest && manifest.pluginVersion === version) return { ok: true, refreshed: false, version };

  const legacy = !manifest;
  const pluginFiles = await listFiles(configuredAssets);
  const files = {};
  const kept = [];
  const skipped = [];
  let copied = 0;

  for (const rel of pluginFiles) {
    const source = path.join(configuredAssets, rel);
    let target;
    try {
      target = safeJoin(trpg, rel);
    } catch {
      skipped.push(rel);
      continue;
    }
    const targetHash = await hashIfExists(target);
    const recorded = manifest?.files ? manifest.files[rel] : undefined;
    const modified = targetHash !== null && (
      legacy ? rel === 'theme.css' : (recorded === null || (typeof recorded === 'string' && recorded !== targetHash))
    );
    if (modified) {
      files[rel] = legacy ? null : (typeof recorded === 'string' ? recorded : null);
      kept.push(rel);
      continue;
    }
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(source, target);
    files[rel] = await hashFile(target);
    copied += 1;
  }

  let removed = 0;
  if (manifest?.files) {
    for (const rel of Object.keys(manifest.files)) {
      if (pluginFiles.includes(rel)) continue;
      // The manifest lives inside the project and is writable by whoever owns
      // the project: never let its keys address anything outside `.trpg`.
      let target;
      try {
        target = safeJoin(trpg, rel);
      } catch {
        skipped.push(rel);
        continue;
      }
      const targetHash = await hashIfExists(target);
      if (targetHash === null) continue;
      if (targetHash === manifest.files[rel]) {
        await fs.rm(target);
        removed += 1;
      } else {
        kept.push(rel);
      }
    }
  }

  await writeJsonAtomic(manifestPath, { schemaVersion: 1, pluginVersion: version, files });
  return { ok: true, refreshed: copied > 0 || removed > 0 || kept.length > 0, version, copied, removed, kept, skipped };
}
