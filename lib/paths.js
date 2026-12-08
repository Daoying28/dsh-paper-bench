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

/** Root configured through `settings.json`, or null when it names none. */
let settingsRoot = null

/**
 * Root of the paper outputs: one subfolder per paper, named after the paper.
 *
 * `PAPER_BENCH_ROOT` wins, then the plugin's `settings.json`, then
 * `E:\Article\paper` when that drive exists (outputs stay beside the user's own
 * material), then a private folder under the DSH home.
 */
export function outputRoot() {
  const configured = process.env.PAPER_BENCH_ROOT
  if (typeof configured === 'string' && configured.trim().length > 0) return path.resolve(configured.trim())
  if (settingsRoot !== null) return settingsRoot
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

/**
 * Apply the output root recorded in the plugin's settings file.
 * @param {unknown} value an absolute or drive-rooted path; anything else clears it.
 */
export function setOutputRoot(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  settingsRoot = text.length === 0 ? null : path.resolve(text)
}

/** The settings file this plugin reads at activation. */
export function settingsPath() {
  return path.join(libraryRoot(), 'settings.json')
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
