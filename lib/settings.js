/**
 * Plugin settings.
 *
 * One small file beside the plugin's private state:
 *   <DSH_HOME>/paper-bench/settings.json   { "outputRoot": "D:\\Papers" }
 *
 * It exists because the GUI is launched from an icon: an environment variable is
 * awkward there, while this file can simply be edited and the plugin reloaded.
 */
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { setOutputRoot, settingsPath } from './paths.js'

/**
 * Read and apply the settings file.
 * @param {(message: string) => void} [log] sink for a malformed file.
 * @returns {Promise<{outputRoot?: string, error?: string}>}
 */
export async function loadSettings(log) {
  const file = settingsPath()
  if (!existsSync(file)) return {}
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8'))
    const root = parsed !== null && typeof parsed === 'object' && typeof parsed.outputRoot === 'string'
      ? parsed.outputRoot
      : undefined
    if (root !== undefined) setOutputRoot(root)
    return root === undefined ? {} : { outputRoot: root }
  } catch (error) {
    const message = error && error.message ? error.message : String(error)
    if (log) log('settings.json 无法解析，已忽略：' + message)
    return { error: message }
  }
}

/** The settings file's absolute path, for messages. */
export { settingsPath }
