/**
 * One-time relocation of an existing library.
 *
 * Earlier versions kept every paper under `$DSH_HOME/paper-bench/papers`. The
 * outputs now live in the user's own tree, one folder per paper named after it,
 * so an existing library is copied over and the legacy folder removed.
 */
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { folderName, libraryRoot, papersRoot } from './paths.js'
import { loadCurrent, paperDir, readMeta, saveCurrent } from './store.js'

/**
 * Move legacy papers into the configured output root.
 * @param {(message: string) => void} [log] progress sink.
 * @returns {Promise<{moved: number}>}
 */
export async function migrateLegacyLibrary(log) {
  const legacy = path.join(libraryRoot(), 'papers')
  const target = papersRoot()
  if (path.resolve(legacy) === path.resolve(target)) return { moved: 0 }

  let entries = []
  try {
    entries = await readdir(legacy, { withFileTypes: true })
  } catch {
    return { moved: 0 }
  }

  const renames = new Map()
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const source = path.join(legacy, entry.name)
    let meta
    try {
      meta = JSON.parse(await readFile(path.join(source, 'meta.json'), 'utf8'))
    } catch {
      continue
    }
    const base = folderName(meta.title || entry.name)
    let folder = base
    for (let attempt = 2; attempt < 60; attempt += 1) {
      const existing = await readMeta(folder)
      if (existing === null) break
      folder = base + ' (' + attempt + ')'
    }
    const destination = paperDir(folder)
    if (path.resolve(destination) === path.resolve(source)) continue
    await mkdir(target, { recursive: true })
    await cp(source, destination, { recursive: true, force: true })
    meta.id = folder
    await writeFile(path.join(destination, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8')
    await rm(source, { recursive: true, force: true })
    renames.set(entry.name, folder)
    if (log) log('moved ' + entry.name + ' -> ' + destination)
  }

  if (renames.size > 0) {
    const current = await loadCurrent()
    if (current !== null && renames.has(current)) await saveCurrent(renames.get(current))
  }
  try {
    await rm(legacy, { recursive: true, force: true })
  } catch {
    // A locked file leaves the old folder behind; it is inert.
  }
  return { moved: renames.size }
}
