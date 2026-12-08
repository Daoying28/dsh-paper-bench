/** Where the paper library lives on the Host. */
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** The DSH home directory, matching the rest of the Harness. */
export function dshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
}

/**
 * Root of this plugin's private state (the current-paper pointer, diagnostics).
 * Outputs do not live here; see {@link outputRoot}.
 */
export function libraryRoot() {
  return path.join(dshHome(), 'paper-bench')
}

/** Where downloaded sources are staged (not an output). */
export function downloadsRoot() {
  return path.join(libraryRoot(), 'downloads')
}

/**
 * Root of the paper outputs: one subfolder per paper, named after the paper.
 *
 * `PAPER_BENCH_ROOT` overrides it. Otherwise `E:\Article\paper` is used when that
 * drive exists (the outputs stay beside the user's own material), and a private
 * folder under the DSH home is the fallback on machines without it.
 */
export function outputRoot() {
  const configured = process.env.PAPER_BENCH_ROOT
  if (typeof configured === 'string' && configured.trim().length > 0) return path.resolve(configured.trim())
  if (process.platform === 'win32') {
    const preferred = 'E:\\Article\\paper'
    try {
      if (existsSync(path.parse(preferred).root)) return preferred
    } catch {
      // Fall through to the private folder.
    }
  }
  return path.join(libraryRoot(), 'papers')
}

/** One directory per ingested paper. */
export function papersRoot() {
  return outputRoot()
}

/** The pointer file naming the paper the workbench is currently reading. */
export function currentPointer() {
  return path.join(libraryRoot(), 'current.json')
}

/**
 * A readable, filesystem-safe folder name for a paper.
 * @param {string} title the paper's title.
 * @returns {string} the folder name, capped so paths stay usable.
 */
export function folderName(title) {
  const cleaned = String(title || '')
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 80)
    .trim()
  return cleaned.length > 0 ? cleaned : 'Untitled paper'
}
