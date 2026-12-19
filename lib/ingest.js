/** Ingest a PDF (local path or arXiv id) into the paper library. */
import { chmod, copyFile, mkdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { readPdf } from './pdf.js'
import { structurePaper } from './structure.js'
import { downloadsRoot, folderName, papersRoot } from './paths.js'
import { isFile, paperDir, readMeta, writePaper } from './store.js'

const MAX_PDF_BYTES = 160 * 1024 * 1024

/** Parse an arXiv identifier or URL; null when the input is not one. */
export function parseArxiv(input) {
  const text = String(input || '').trim()
  const match = /(\d{4}\.\d{4,5})(v\d+)?/.exec(text)
  if (match === null) return null
  const looksArxiv = /arxiv/i.test(text) || /^https?:\/\//i.test(text) || /^\d{4}\.\d{4,5}/.test(text)
  if (!looksArxiv) return null
  const id = match[1] + (match[2] || '')
  return { id, url: 'https://arxiv.org/pdf/' + id }
}

/**
 * Ingest one paper.
 * @param {string} input local PDF path or arXiv identifier.
 * @returns {Promise<{id: string, meta: object}>}
 */
export async function ingest(input) {
  const raw = String(input || '').trim().replace(/^["'<]+|["'>]+$/g, '')
  if (raw.length === 0) throw new Error('需要一个 PDF 路径或 arXiv 编号')
  if (await isFile(raw)) return ingestFile(path.resolve(raw))
  const arxiv = parseArxiv(raw)
  if (arxiv !== null) return ingestArxiv(arxiv)
  throw new Error('找不到这个文件，也不是可用的 arXiv 编号：' + raw)
}

/** Ingest a PDF that already exists on disk. */
async function ingestFile(pdfPath) {
  await stat(pdfPath)
  return run(pdfPath, { kind: 'file', path: pdfPath })
}

/** Download an arXiv PDF, then ingest it. */
async function ingestArxiv(arxiv) {
  const stamp = arxiv.id.replace(/[^0-9a-z.]/gi, '')
  const dir = downloadsRoot()
  await mkdir(dir, { recursive: true })
  const target = path.join(dir, stamp + '.pdf')
  if (!(await isFile(target))) {
    const response = await fetch(arxiv.url, { redirect: 'follow' })
    if (!response.ok) throw new Error('下载 arXiv PDF 失败：HTTP ' + response.status)
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length === 0) throw new Error('下载到的 PDF 是空的')
    if (bytes.length > MAX_PDF_BYTES) throw new Error('PDF 太大（超过 160 MB）')
    await writeFile(target, bytes)
  }
  return run(target, { kind: 'arxiv', path: target, url: arxiv.url })
}

/** Shared ingest pipeline. */
async function run(pdfPath, source) {
  const pdf = await readPdf(pdfPath)
  const structure = structurePaper(pdf)
  const title = cleanTitle(pdf.title, pdfPath)
  const info = await stat(pdfPath)
  const id = await allocateFolder(title, source, info.size)
  // Keep a copy beside the index so one folder is self-contained: moving it to
  // another machine, or deleting the original PDF, does not break page rendering.
  const keepSource = process.env.PAPER_BENCH_KEEP_SOURCE !== '0'
  let local
  if (keepSource) {
    const target = path.join(paperDir(id), 'source.pdf')
    try {
      await mkdir(paperDir(id), { recursive: true })
      const existing = await stat(target).catch(() => null)
      // A copy inherits the original's read-only bit; skip identical copies and
      // clear the bit before replacing one. A locked file must not block ingest.
      if (existing === null || existing.size !== info.size) {
        if (path.resolve(pdfPath) !== path.resolve(target)) {
          await chmod(target, 0o644).catch(() => {})
          await copyFile(pdfPath, target)
          await chmod(target, 0o644).catch(() => {})
        }
      }
      local = 'source.pdf'
    } catch {
      // Rendering falls back to the recorded original path.
      local = undefined
    }
  }
  const abstractSection = structure.sections.find(section => section.title === 'Abstract')
  const abstract = abstractSection === undefined
    ? ''
    : structure.blocks
      .filter(block => block.sectionId === abstractSection.id && block.kind === 'para')
      .map(block => block.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1200)
  const meta = {
    id,
    title,
    authors: cleanAuthors(pdf.author),
    abstract,
    pages: pdf.numPages,
    source: {
      ...source,
      ...(local === undefined ? {} : { local }),
      bytes: info.size,
    },
    createdAt: Date.now(),
    layout: {
      bodyH: round(structure.bodyH),
      colLeft: round(structure.colLeft),
      colRight: round(structure.colRight),
    },
    sections: structure.sections.map(section => ({
      id: section.id,
      level: section.level,
      title: section.title,
      page: section.page,
    })),
    figures: structure.figures.map(figure => ({
      id: figure.id,
      kind: figure.kind,
      number: figure.number,
      page: figure.page,
      sectionId: figure.sectionId,
      text: figure.text,
    })),
    stats: {
      blocks: structure.blocks.length,
      paragraphs: structure.blocks.filter(block => block.kind === 'para').length,
      chars: structure.blocks.reduce((sum, block) => sum + block.text.length, 0),
    },
  }
  await writePaper(id, meta, structure.blocks, plainText(pdf, structure))
  return { id, meta }
}

/** Page-marked plain text, so a grep over the paper directory still works. */
function plainText(pdf, structure) {
  const lines = []
  let page = 0
  for (const block of structure.blocks) {
    if (block.page !== page) {
      page = block.page
      if (lines.length > 0) lines.push('')
      lines.push('[[Page ' + page + ']]')
    }
    lines.push(block.text)
    if (block.kind === 'heading') lines.push('')
  }
  lines.push('')
  return lines.join('\n')
}

/** Prefer PDF metadata, then a filename that looks like a title. */
function cleanTitle(metadataTitle, pdfPath) {
  const fromMetadata = stripCopySuffix(String(metadataTitle || '').replace(/\s+/g, ' '))
  if (fromMetadata.length >= 4) return fromMetadata
  const base = stripCopySuffix(path.basename(pdfPath, path.extname(pdfPath)).replace(/[_]+/g, ' '))
  return base.length > 0 ? base : 'Untitled paper'
}

/** Drop the " (8)" a browser adds when the same file is downloaded again. */
function stripCopySuffix(title) {
  return String(title).replace(/\s*\(\d+\)\s*$/, '').trim()
}

/** Normalize the metadata author field. */
function cleanAuthors(author) {
  const text = String(author || '').trim()
  if (text.length === 0) return []
  return text.split(/\s*(?:;|,| and )\s*/).map(part => part.trim()).filter(part => part.length > 0)
}

/**
 * Pick the folder this paper lives in: its name, with a suffix only when another
 * paper already claims the same name.
 * @param {string} title the paper title.
 * @param {{kind: string, path: string, url?: string}} source
 * @param {number} [bytes] source file size, to recognize the same paper moved to a new path.
 * @returns {Promise<string>} the folder name, unique in the library.
 */
async function allocateFolder(title, source, bytes) {
  const base = folderName(title)
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = attempt === 0 ? base : base + ' (' + (attempt + 1) + ')'
    const existing = await readMeta(candidate)
    if (existing === null) return candidate
    const sameFile = source.kind === 'file' && existing.source && existing.source.path === source.path
    const sameUrl = source.url !== undefined && existing.source && existing.source.url === source.url
    // The same PDF re-added from another path (a new machine, a moved folder).
    const samePaper = bytes !== undefined && existing.source && existing.source.bytes === bytes
    if (sameFile || sameUrl || samePaper) return candidate
  }
  return base + ' (' + Date.now() + ')'
}

function round(value) {
  return Math.round(value * 100) / 100
}

/** Short card injected into every model step while this paper is current. */
export function paperCard(meta) {
  if (meta === null) return ''
  const sections = meta.sections
    .filter(section => section.level <= 2)
    .slice(0, 14)
    .map(section => section.title + ' (p.' + section.page + ')')
    .join('｜')
  const figures = meta.figures
    .slice(0, 8)
    .map(figure => (figure.kind === 'figure' ? 'Fig.' : 'Table ') + figure.number + ' p.' + figure.page)
    .join('｜')
  const abstract = meta.abstract && meta.abstract.length > 0
    ? '摘要：' + meta.abstract.slice(0, 220) + (meta.abstract.length > 220 ? '…' : '')
    : ''
  return [
    '论文台已载入：《' + meta.title + '》',
    abstract,
    meta.authors.length > 0 ? '作者：' + meta.authors.slice(0, 4).join(', ') : '',
    '共 ' + meta.pages + ' 页。章节：' + sections,
    figures.length > 0 ? '图表：' + figures : '',
    '用 paper_locate 定位论述，用 paper_read 读章节或页码，用 paper_info 看全貌。',
  ].filter(line => line.length > 0).join('\n')
}

/** Human-facing summary for the /paper command. */
export function summaryText(meta) {
  const sectionLines = meta.sections
    .filter(section => section.level <= 2)
    .slice(0, 20)
    .map(section => '  ' + '  '.repeat(Math.max(0, section.level - 1)) + section.title + '  (p.' + section.page + ')')
  const figureLines = meta.figures.map(figure =>
    '  ' + (figure.kind === 'figure' ? 'Fig. ' : 'Table ') + figure.number + '  p.' + figure.page + '  ' +
    figure.text.slice(0, 70) + (figure.text.length > 70 ? '…' : ''))
  return [
    '已载入：《' + meta.title + '》',
    meta.abstract && meta.abstract.length > 0 ? '摘要：' + meta.abstract.slice(0, 400) + (meta.abstract.length > 400 ? '…' : '') : '',
    meta.authors.length > 0 ? '作者：' + meta.authors.join(', ') : '',
    meta.pages + ' 页 · ' + meta.stats.paragraphs + ' 个段落 · ' + meta.stats.chars + ' 字符',
    '输出目录：' + path.join(papersRoot(), meta.id),
    '',
    '章节：',
    ...sectionLines,
    figureLines.length > 0 ? '' : null,
    figureLines.length > 0 ? '图表：' : null,
    ...figureLines,
  ].filter(line => line !== null && line !== '').join('\n')
}
