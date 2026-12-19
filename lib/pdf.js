/**
 * PDF text layer with positions.
 *
 * Returns one entry per visual row: y ascending from the page bottom, x in
 * PDF user units. Everything downstream (sections, paragraphs, captions,
 * locate anchors) is derived from these rows, so this module stays free of
 * any interpretation — except one layout fact it must settle here: a two-column
 * page interleaves its columns unless rows are cut at the gutter, and a row
 * already merged across the gutter can never be separated downstream.
 */
import { readFileSync } from 'node:fs'

/**
 * Read every page's positioned text rows.
 * @param {string} pdfPath absolute path to the PDF.
 * @returns {Promise<{numPages: number, title: string, author: string, pages: Array<{page: number, width: number, height: number, rows: Array<{y: number, x: number, xEnd: number, h: number, text: string}>}>}>}
 */
export async function readPdf(pdfPath) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const data = new Uint8Array(readFileSync(pdfPath))
  const doc = await pdfjs.getDocument({
    data,
    useWorkerFetch: false,
    isEvalSupported: false,
    useSystemFonts: true,
  }).promise

  let title = ''
  let author = ''
  try {
    const meta = await doc.getMetadata()
    const info = meta && meta.info ? meta.info : {}
    title = typeof info.Title === 'string' ? info.Title : ''
    author = typeof info.Author === 'string' ? info.Author : ''
  } catch {
    // A PDF without metadata is normal; the caller falls back to the filename.
  }

  const pages = []
  for (let n = 1; n <= doc.numPages; n += 1) {
    const page = await doc.getPage(n)
    const viewport = page.getViewport({ scale: 1 })
    // Keep every positioned run separate: the default merges adjacent runs on a
    // baseline, including runs on opposite sides of a column gutter.
    const textContent = await page.getTextContent({ disableCombineTextItems: true })
    pages.push({
      page: n,
      width: viewport.width,
      height: viewport.height,
      rows: rowsOf(textContent, viewport.width, viewport.height),
    })
    page.cleanup()
  }
  const result = { numPages: doc.numPages, title, author, pages }
  doc.cleanup()
  return result
}

/**
 * Collapse text items into rows, cutting each baseline at the page's gutter.
 * @param {{items: Array<{str: string, transform: number[], width: number, height: number}>}} textContent
 * @param {number} pageWidth page width in PDF units.
 * @returns {Array<{y: number, x: number, xEnd: number, h: number, text: string}>}
 */
function rowsOf(textContent, pageWidth, pageHeight) {
  const buckets = new Map()
  for (const item of textContent.items) {
    if (typeof item.str !== 'string' || item.str.length === 0) continue
    const x = item.transform[4]
    const y = item.transform[5]
    const key = String(Math.round(y))
    let bucket = buckets.get(key)
    if (bucket === undefined) {
      bucket = { y, cells: [] }
      buckets.set(key, bucket)
    }
    bucket.cells.push({ x, str: item.str, w: item.width, h: item.height, font: item.fontName })
  }

  const lines = [...buckets.values()].sort((left, right) => right.y - left.y)
  for (const line of lines) line.cells.sort((left, right) => left.x - right.x)

  const gutter = detectGutter(lines, pageWidth, pageHeight)
  const rows = []
  for (const line of lines) {
    for (const segment of splitLine(line.cells, gutter)) emitRow(rows, line.y, segment)
  }
  rows.sort((left, right) => right.y - left.y || left.x - right.x)
  return rows
}

/** Split one baseline's cells at the gutter, then at any remaining wide gap. */
function splitLine(cells, gutter) {
  const groups = []
  if (gutter === null) {
    groups.push(cells)
  } else {
    const middle = (gutter.left + gutter.right) / 2
    const left = []
    const right = []
    for (const cell of cells) {
      if (cell.x + cell.w / 2 < middle) left.push(cell)
      else right.push(cell)
    }
    if (left.length > 0) groups.push(left)
    if (right.length > 0) groups.push(right)
  }
  const segments = []
  for (const group of groups) {
    let current = []
    for (const cell of group) {
      const previous = current[current.length - 1]
      if (previous !== undefined) {
        const gap = cell.x - (previous.x + previous.w)
        // A figure label beside body text is a real break; a word space is not.
        if (gap > Math.max(24, (cell.h || 10) * 3)) {
          segments.push(current)
          current = []
        }
      }
      current.push(cell)
    }
    if (current.length > 0) segments.push(current)
  }
  return segments
}

/** Build one row from a horizontal run of cells. */
function emitRow(rows, y, cells) {
  if (cells.length === 0) return
  const last = cells[cells.length - 1]
  const heights = cells.map(cell => cell.h).filter(value => value > 0).sort((a, b) => a - b)
  const text = cells.map(cell => cell.str).join('')
  if (text.trim().length === 0) return
  const fonts = new Map()
  for (const cell of cells) {
    if (typeof cell.font !== 'string') continue
    fonts.set(cell.font, (fonts.get(cell.font) || 0) + cell.str.length)
  }
  let font
  let bestCount = -1
  for (const [id, count] of fonts) {
    if (count > bestCount) {
      font = id
      bestCount = count
    }
  }
  rows.push({
    y,
    x: cells[0].x,
    xEnd: last.x + last.w,
    h: heights.length > 0 ? heights[Math.floor(heights.length / 2)] : 0,
    font,
    text,
  })
}

/**
 * Find a persistent vertical gutter.
 *
 * Works from occupied x-spans rather than from per-baseline gaps: the two
 * columns rarely share exact baselines, so counting paired lines under-detects.
 * A gutter is the widest empty strip near the middle of the text block, with
 * real text on both sides; anything else is a single column.
 * @param {Array<{y: number, cells: Array<{x: number, w: number}>}>} lines
 * @param {number} pageWidth
 * @returns {{left: number, right: number} | null}
 */
/**
 * Gutter from per-line gaps: the x-band that most lines keep empty between
 * two cells. Robust to centered titles and footers, which fill the middle of
 * only a few lines.
 * @returns {{left: number, right: number} | null}
 */
function detectGutterFromGaps(lines, minX, maxX, span) {
  if (lines.length < 8) return null
  const bin = 2
  const start = Math.floor(minX)
  const counts = new Float64Array(Math.ceil((maxX - start) / bin) + 2)
  let paired = 0
  for (const line of lines) {
    const cells = line.cells.filter(cell => !(typeof cell.str === 'string' && /^\d{1,4}$/.test(cell.str.trim())))
    if (cells.length < 2) continue
    let hasGap = false
    for (let i = 0; i + 1 < cells.length; i += 1) {
      const left = cells[i].x + cells[i].w
      const right = cells[i + 1].x
      if (right - left < 6) continue
      hasGap = true
      for (let x = Math.ceil(left); x < right; x += bin) counts[Math.floor((x - start) / bin)] += 1
    }
    if (hasGap) paired += 1
  }
  if (paired < Math.max(6, lines.length * 0.25)) return null
  const need = paired * 0.3
  const low = Math.floor((minX + span * 0.2 - start) / bin)
  const high = Math.ceil((minX + span * 0.8 - start) / bin)
  let bestStart = -1
  let bestEnd = -1
  let currentStart = -1
  for (let i = Math.max(0, low); i <= Math.min(counts.length - 1, high); i += 1) {
    if (counts[i] >= need) {
      if (currentStart < 0) currentStart = i
      if (i - currentStart > bestEnd - bestStart) {
        bestStart = currentStart
        bestEnd = i
      }
    } else {
      currentStart = -1
    }
  }
  if (bestStart < 0) return null
  const left = start + bestStart * bin
  const right = start + (bestEnd + 1) * bin
  if (right - left < 10) return null
  return { left, right }
}

export function detectGutter(lines, pageWidth, pageHeight) {
  const topLimit = pageHeight === undefined ? Infinity : pageHeight * 0.94
  const bottomLimit = pageHeight === undefined ? -Infinity : pageHeight * 0.06
  const body = lines.filter(line => line.y <= topLimit && line.y >= bottomLimit)
  const cells = []
  for (const line of body) {
    for (const cell of line.cells) {
      // Margin line numbers (001, 002 …) are not column text; a review PDF puts
      // them inside the gutter, where they would hide it.
      if (typeof cell.str === 'string' && /^\d{1,4}$/.test(cell.str.trim())) continue
      cells.push(cell)
    }
  }
  if (cells.length < 20) return null

  let minX = Infinity
  let maxX = -Infinity
  for (const cell of cells) {
    if (cell.x < minX) minX = cell.x
    const right = cell.x + cell.w
    if (right > maxX) maxX = right
  }
  const span = maxX - minX
  if (!Number.isFinite(span) || span < pageWidth * 0.4) return null

  // Prefer the gutter proven by the lines themselves: a persistent horizontal
  // gap is immune to a centered title or page number filling the middle.
  const fromGaps = detectGutterFromGaps(body, minX, maxX, span)
  if (fromGaps !== null) return fromGaps

  const bin = 2
  const start = Math.floor(minX)
  const occupied = new Uint16Array(Math.ceil((maxX - start) / bin) + 2)
  // A full-width line (running header, a figure caption spanning both columns)
  // must not fill the gutter: the gutter is defined by the body columns.
  const wide = span * 0.55
  for (const line of body) {
    const seen = new Set()
    for (const cell of line.cells) {
      if (cell.w > wide) continue
      const from = Math.max(0, Math.floor((cell.x - start) / bin))
      const to = Math.min(occupied.length - 1, Math.floor((cell.x + cell.w - start) / bin))
      for (let i = from; i <= to; i += 1) seen.add(i)
    }
    for (const i of seen) occupied[i] += 1
  }

  // A centered title, a page number or a full-width table fills the middle on
  // some lines only; a real gutter is empty on the large majority of them.
  const tolerated = Math.max(3, Math.floor(body.length * 0.25))
  const low = Math.floor((minX + span * 0.2 - start) / bin)
  const high = Math.ceil((minX + span * 0.8 - start) / bin)
  let bestStart = -1
  let bestEnd = -1
  let currentStart = -1
  for (let i = Math.max(0, low); i <= Math.min(occupied.length - 1, high); i += 1) {
    if (occupied[i] <= tolerated) {
      if (currentStart < 0) currentStart = i
      if (i - currentStart > bestEnd - bestStart) {
        bestStart = currentStart
        bestEnd = i
      }
    } else {
      currentStart = -1
    }
  }
  if (bestStart < 0) return null

  const left = start + bestStart * bin
  const right = start + (bestEnd + 1) * bin
  if (right - left < 10) return null

  let leftCount = 0
  let rightCount = 0
  for (const cell of cells) {
    if (cell.w > wide) continue
    if (cell.x + cell.w <= left) leftCount += 1
    else if (cell.x >= right) rightCount += 1
  }
  if (leftCount < cells.length * 0.15 || rightCount < cells.length * 0.15) return null
  return { left, right }
}
