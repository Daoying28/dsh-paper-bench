/**
 * Per-paper terminology and translation memory.
 *
 * A glossary fixes how this paper's technical terms are rendered, so the same
 * term does not drift between passages. The translation memory keeps a finished
 * passage verbatim, which both saves a model call and guarantees the identical
 * paragraph never changes under the reader.
 *
 * Both live beside the paper's index:
 *   <paper>/glossary.json      { version, terms: { "<en>": { zh, count, updatedAt } } }
 *   <paper>/translations.json  { "<sha1>": { source, text, createdAt } }
 */
import crypto from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { paperDir } from './store.js'

/** How many glossary rows one prompt may carry. */
const MAX_PROMPT_TERMS = 40
/** How many translations one paper remembers. */
const MAX_TRANSLATIONS = 400

/** Path of the paper's glossary file. */
export function glossaryPath(meta) {
  return path.join(paperDir(meta.id), 'glossary.json')
}

/** Path of the paper's translation memory. */
export function translationsPath(meta) {
  return path.join(paperDir(meta.id), 'translations.json')
}

/** Normalize a term for identity: trimmed, lowercased, inner spaces collapsed. */
export function normalizeTerm(term) {
  return String(term || '').trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Read the glossary, returning an empty one when absent or unreadable. */
export async function readGlossary(meta) {
  try {
    const parsed = JSON.parse(await readFile(glossaryPath(meta), 'utf8'))
    if (parsed && typeof parsed.terms === 'object' && parsed.terms !== null) return parsed
  } catch {
    // Fall through to a fresh glossary.
  }
  return { version: 1, updatedAt: 0, terms: {} }
}

/** Persist the glossary. */
export async function writeGlossary(meta, glossary) {
  await mkdir(paperDir(meta.id), { recursive: true })
  glossary.version = 1
  glossary.updatedAt = Date.now()
  await writeFile(glossaryPath(meta), JSON.stringify(glossary, null, 2), 'utf8')
}

/**
 * Merge term pairs into a glossary, keeping an established rendering.
 * @param {{terms: Record<string, {zh: string, count: number, updatedAt: number}>}} glossary
 * @param {Array<{en: string, zh: string}>} pairs
 * @returns {number} how many rows were added.
 */
export function mergeTerms(glossary, pairs) {
  let added = 0
  for (const pair of pairs) {
    const en = normalizeTerm(pair && pair.en)
    const zh = String(pair && pair.zh ? pair.zh : '').trim()
    if (en.length < 2 || zh.length === 0) continue
    if (en.length > 60 || zh.length > 60) continue
    const existing = glossary.terms[en]
    if (existing === undefined) {
      glossary.terms[en] = { zh, count: 1, updatedAt: Date.now() }
      added += 1
    } else {
      existing.count += 1
      // An explicit correction keeps its rendering; an automatic guess never overwrites it.
      if (pair.force === true) existing.zh = zh
      existing.updatedAt = Date.now()
    }
  }
  return added
}

/** Set one term explicitly, overriding whatever was inferred. */
export function setTerm(glossary, term, zh) {
  const en = normalizeTerm(term)
  const value = String(zh || '').trim()
  if (en.length < 2 || value.length === 0) throw new Error('术语与译法都不能为空')
  const existing = glossary.terms[en]
  glossary.terms[en] = {
    zh: value,
    count: existing === undefined ? 1 : existing.count,
    updatedAt: Date.now(),
    pinned: true,
  }
  return glossary.terms[en]
}

/** Drop one term. */
export function removeTerm(glossary, term) {
  const en = normalizeTerm(term)
  const existed = glossary.terms[en] !== undefined
  delete glossary.terms[en]
  return existed
}

/** Every term, most used first. */
export function listTerms(glossary) {
  return Object.entries(glossary.terms)
    .map(([en, entry]) => ({ en, zh: entry.zh, count: entry.count, pinned: entry.pinned === true }))
    .sort((left, right) => right.count - left.count || left.en.localeCompare(right.en))
}

/**
 * Terms worth putting in one prompt: the rows this passage actually contains,
 * then the paper's most established ones.
 * @param {object} glossary the paper's glossary.
 * @param {string} text the passage about to be translated.
 * @returns {Array<{en: string, zh: string}>}
 */
export function termsForPrompt(glossary, text) {
  const lower = String(text || '').toLowerCase()
  const all = listTerms(glossary)
  const present = all.filter(entry => lower.includes(entry.en))
  const rest = all.filter(entry => !lower.includes(entry.en))
  return [...present, ...rest].slice(0, MAX_PROMPT_TERMS)
}

/** Key of one passage in the translation memory. */
export function translationKey(text) {
  return crypto.createHash('sha1').update(String(text || '').trim()).digest('hex')
}

/** Read the translation memory. */
export async function readTranslations(meta) {
  try {
    const parsed = JSON.parse(await readFile(translationsPath(meta), 'utf8'))
    if (parsed && typeof parsed === 'object') return parsed
  } catch {
    // Fall through to an empty memory.
  }
  return {}
}

/** Look up one passage. */
export async function findTranslation(meta, text) {
  const memory = await readTranslations(meta)
  const entry = memory[translationKey(text)]
  return entry !== undefined && typeof entry.text === 'string' ? entry : null
}

/** Remember one passage, keeping the memory bounded. */
export async function rememberTranslation(meta, text, translated) {
  const memory = await readTranslations(meta)
  memory[translationKey(text)] = { source: String(text).slice(0, 4000), text: translated, createdAt: Date.now() }
  const entries = Object.entries(memory)
  if (entries.length > MAX_TRANSLATIONS) {
    entries.sort((left, right) => (left[1].createdAt || 0) - (right[1].createdAt || 0))
    for (const [key] of entries.slice(0, entries.length - MAX_TRANSLATIONS)) delete memory[key]
  }
  await mkdir(paperDir(meta.id), { recursive: true })
  await writeFile(translationsPath(meta), JSON.stringify(memory), 'utf8')
}
