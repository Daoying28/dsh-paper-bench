/** Paper library storage: one directory per paper plus the current pointer. */
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { currentPointer, papersRoot } from './paths.js'

/** Directory holding one paper's files. */
export function paperDir(id) {
  return path.join(papersRoot(), id)
}

/** Read the current pointer; an absent or unreadable pointer means no paper. */
export async function loadCurrent() {
  try {
    const raw = await readFile(currentPointer(), 'utf8')
    const parsed = JSON.parse(raw)
    return typeof parsed.id === 'string' ? parsed.id : null
  } catch {
    return null
  }
}

/** Point the workbench at one paper. */
export async function saveCurrent(id) {
  await mkdir(path.dirname(currentPointer()), { recursive: true })
  await writeFile(currentPointer(), JSON.stringify({ id, at: Date.now() }, null, 2), 'utf8')
}

/** Read one paper's metadata, or null when it is not ingested. */
export async function readMeta(id) {
  try {
    const raw = await readFile(path.join(paperDir(id), 'meta.json'), 'utf8')
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/** Read one paper's blocks. */
export async function readBlocks(id) {
  const raw = await readFile(path.join(paperDir(id), 'blocks.jsonl'), 'utf8')
  const blocks = []
  for (const line of raw.split('\n')) {
    if (line.trim().length === 0) continue
    blocks.push(JSON.parse(line))
  }
  return blocks
}

/** Write one paper's metadata and blocks. */
export async function writePaper(id, meta, blocks, plainText) {
  const dir = paperDir(id)
  await mkdir(dir, { recursive: true })
  // Figure analyses live beside the index from the first ingest on, so the
  // storage layout is visible before anything is analyzed.
  await mkdir(path.join(dir, 'figures'), { recursive: true })
  await writeFile(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8')
  await writeFile(path.join(dir, 'blocks.jsonl'), blocks.map(block => JSON.stringify(block)).join('\n') + '\n', 'utf8')
  await writeFile(path.join(dir, 'text.txt'), plainText, 'utf8')
}

/** Remove one paper from the library. */
export async function removePaper(id) {
  await rm(paperDir(id), { recursive: true, force: true })
}

/** List ingested papers, newest first. */
export async function listPapers() {
  let names = []
  try {
    names = await readdir(papersRoot())
  } catch {
    return []
  }
  const papers = []
  for (const name of names) {
    const meta = await readMeta(name)
    if (meta !== null) papers.push(meta)
  }
  papers.sort((left, right) => (right.createdAt || 0) - (left.createdAt || 0))
  return papers
}

/** Whether a file exists and is a regular file. */
export async function isFile(candidate) {
  try {
    const info = await stat(candidate)
    return info.isFile()
  } catch {
    return false
  }
}

/** Section labels including their parents, keyed by section id. */
export function sectionLabels(sections) {
  const labels = new Map()
  const stack = []
  for (const section of sections) {
    while (stack.length > 0 && stack[stack.length - 1].level >= section.level) stack.pop()
    stack.push(section)
    labels.set(section.id, stack.map(entry => entry.title).join(' › '))
  }
  return labels
}
