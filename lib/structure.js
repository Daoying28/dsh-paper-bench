/**
 * Turn positioned PDF rows into paper structure: headings, sections,
 * paragraphs and figure/table captions.
 *
 * The heuristics target the layout most CV papers share (single or two-column,
 * running headers, caption blocks, hyphenated line breaks). They are
 * deliberately conservative: a row that cannot be classified is dropped rather
 * than guessed, because a wrong paragraph pollutes every later locate answer.
 */

const NUMBERED_HEADING = /^(\d+(?:\.\d+)*)\.?\s+([A-Z][^\n]{0,90})$/
const NAMED_HEADING = /^(Abstract|Introduction|Related Work|Method|Methods|Experiments?|Results?|Evaluation|Discussion|Conclusion|Conclusions|References|Acknowledg(?:e)?ments?|Appendix(?:\s+\w+)?)\.?$/
const RUN_IN_ABSTRACT = /^(Abstract|ABSTRACT)\s*[:.\u2014\u2013-]?\s+(\S.*)$/
const FIGURE_CAPTION = /^(?:Fig\.|Figure)\s*(\d+)\s*[:.]\s*(.*)$/
const TABLE_CAPTION = /^Table\s*(\d+)\s*[:.]\s*(.*)$/

/**
 * Build the paper structure.
 * @param {{pages: Array<{page:number,height:number,width:number,rows:Array<{y:number,x:number,xEnd:number,h:number,text:string}>}>}} pdf
 * @returns {{bodyH:number, colLeft:number, colRight:number, blocks:Array<object>, sections:Array<object>, figures:Array<object>}}
 */
export function structurePaper(pdf) {
  const bodyH = estimateBodyHeight(pdf)
  const { colLeft, colRight } = estimateColumn(pdf, bodyH)
  const blocks = []
  const sections = []
  const figures = []
  const stack = []
  let sectionSeq = 0

  for (const page of pdf.pages) {
    const edges = pageEdges(page.rows, colLeft)
    const rows = orderRows(usableRows(page, bodyH, edges, colRight), colLeft, colRight)
    stripLineNumbers(rows)
    const pageFont = pageBodyFont(rows, bodyH)
    let paragraph = null
    let caption = null
    /** Right edges of the current paragraph's recent lines, so a narrower block
     * (an abstract column, a table note) does not look like a paragraph end. */
    let recentEnds = []

    const flushParagraph = () => {
      if (paragraph !== null) {
        paragraph.id = 'b' + (blocks.length + 1)
        blocks.push(paragraph)
        paragraph = null
      }
    }
    const flushCaption = () => {
      if (caption !== null) {
        caption.id = 'b' + (blocks.length + 1)
        blocks.push(caption)
        caption = null
      }
    }
    const currentSection = () => (stack.length > 0 ? stack[stack.length - 1] : null)

    for (const row of rows) {
      const text = row.text.trim()
      if (text.length === 0) continue

      const numbered = NUMBERED_HEADING.exec(text)
      const named = NAMED_HEADING.exec(text)
      const runIn = RUN_IN_ABSTRACT.exec(text)
      // Some templates set headings at body size in a bold face; comparing the
      // row's dominant font with the page's body font catches those.
      const boldish = row.font !== undefined && pageFont !== undefined && row.font !== pageFont && row.h >= bodyH - 0.8
      const isHeading = (numbered !== null || named !== null)
        && text.length <= 90
        && (row.h >= bodyH + 0.5 || boldish)
      if (isHeading || runIn !== null) {
        flushParagraph()
        flushCaption()
        const level = numbered !== null ? numbered[1].split('.').length : 1
        sectionSeq += 1
        const section = {
          id: 's' + sectionSeq,
          level,
          title: runIn !== null ? 'Abstract' : text,
          page: page.page,
          y: row.y,
        }
        while (stack.length > 0 && stack[stack.length - 1].level >= level) stack.pop()
        stack.push(section)
        sections.push(section)
        blocks.push({
          id: 'b' + (blocks.length + 1),
          kind: 'heading',
          page: page.page,
          sectionId: section.id,
          text: section.title,
          y: row.y,
        })
        // A run-in heading keeps its sentence as the section's first paragraph.
        if (runIn !== null) {
          paragraph = {
            kind: 'para',
            page: page.page,
            sectionId: section.id,
            text: runIn[2],
            lastY: row.y,
            lastXEnd: row.xEnd,
            y: row.y,
          }
        }
        continue
      }

      const figure = FIGURE_CAPTION.exec(text)
      const table = TABLE_CAPTION.exec(text)
      if (figure !== null || table !== null) {
        flushParagraph()
        flushCaption()
        const match = figure !== null ? figure : table
        const kind = figure !== null ? 'figure' : 'table'
        const number = Number(match[1])
        const figureId = (kind === 'figure' ? 'fig' : 'tab') + number
        caption = {
          kind: 'caption',
          page: page.page,
          sectionId: currentSection() === null ? null : currentSection().id,
          figureId,
          text: match[2].trim(),
          lastY: row.y,
          h: row.h,
          y: row.y,
        }
        figures.push({
          id: figureId,
          kind,
          number,
          page: page.page,
          sectionId: caption.sectionId,
          text: match[2].trim(),
          y: row.y,
        })
        continue
      }

      if (caption !== null) {
        const gap = caption.lastY - row.y
        const sameSize = Math.abs(row.h - caption.h) <= 0.6
        if (gap <= 14 && sameSize) {
          caption.text = joinText(caption.text, text)
          caption.lastY = row.y
          const lastFigure = figures[figures.length - 1]
          if (lastFigure !== undefined && lastFigure.id === caption.figureId) lastFigure.text = caption.text
          continue
        }
        flushCaption()
      }

      if (paragraph === null) {
        paragraph = {
          kind: 'para',
          page: page.page,
          sectionId: currentSection() === null ? null : currentSection().id,
          text,
          lastY: row.y,
          lastXEnd: row.xEnd,
          y: row.y,
        }
        recentEnds = [row.xEnd]
        continue
      }

      const gap = paragraph.lastY - row.y
      const rightEdge = Math.max(paragraph.lastXEnd, row.xEnd, ...recentEnds)
      const endedShort = paragraph.lastXEnd < rightEdge - 8
      if (gap > 13.6 || endedShort) {
        flushParagraph()
        paragraph = {
          kind: 'para',
          page: page.page,
          sectionId: currentSection() === null ? null : currentSection().id,
          text,
          lastY: row.y,
          lastXEnd: row.xEnd,
          y: row.y,
        }
        recentEnds = [row.xEnd]
        continue
      }
      paragraph.text = joinText(paragraph.text, text)
      paragraph.lastY = row.y
      paragraph.lastXEnd = row.xEnd
      recentEnds.push(row.xEnd)
      if (recentEnds.length > 4) recentEnds.shift()
    }
    flushParagraph()
    flushCaption()
  }

  return { bodyH, colLeft, colRight, blocks, sections, figures }
}

/**
 * Review PDFs (CVPR / ICCV submission templates) print a 3-digit line number in
 * the margin of every line. After the columns are split those numbers sit at the
 * start of left-column rows and the end of right-column rows, where they leak
 * into headings ("0311. Introduction") and into paragraph text.
 * @param {Array<{text: string}>} rows the page's rows, mutated in place.
 */
function stripLineNumbers(rows) {
  let marked = 0
  for (const row of rows) {
    const text = row.text.trim()
    if (/^\d{3}[A-Za-z([]/.test(text) || /\s\d{3}$/.test(text)) marked += 1
  }
  if (marked < Math.max(5, rows.length * 0.2)) return
  for (const row of rows) {
    row.text = row.text.replace(/^\d{3}/, '').replace(/\s\d{3}$/, '')
  }
}

/** The page's dominant body font, from its long lines. */
function pageBodyFont(rows, bodyH) {
  const counts = new Map()
  for (const row of rows) {
    if (row.text.trim().length < 40) continue
    if (Math.abs(row.h - bodyH) > bodyH * 0.25) continue
    if (typeof row.font !== 'string') continue
    counts.set(row.font, (counts.get(row.font) || 0) + 1)
  }
  let best
  let bestCount = 0
  for (const [font, count] of counts) {
    if (count > bestCount) {
      best = font
      bestCount = count
    }
  }
  return best
}

/** Most common row height among long rows: the body font size. */
function estimateBodyHeight(pdf) {
  const counts = new Map()
  for (const page of pdf.pages) {
    for (const row of page.rows) {
      if (row.text.trim().length < 40) continue
      const key = row.h.toFixed(1)
      counts.set(key, (counts.get(key) || 0) + 1)
    }
  }
  let best = 0
  let bestCount = -1
  for (const [key, count] of counts) {
    if (count > bestCount) {
      best = Number(key)
      bestCount = count
    }
  }
  return best > 0 ? best : 10
}

/** Text column edges from long body rows. */
function estimateColumn(pdf, bodyH) {
  const xs = []
  const xEnds = []
  for (const page of pdf.pages) {
    for (const row of page.rows) {
      if (row.text.trim().length < 40) continue
      if (Math.abs(row.h - bodyH) > 0.8) continue
      xs.push(row.x)
      xEnds.push(row.xEnd)
    }
  }
  if (xs.length === 0) return { colLeft: 0, colRight: 0 }
  xs.sort((a, b) => a - b)
  xEnds.sort((a, b) => a - b)
  return {
    colLeft: xs[Math.floor(xs.length * 0.15)],
    colRight: xEnds[Math.floor(xEnds.length * 0.9)],
  }
}

/** Rows that can carry body text: inside a text block, clear of running headers. */
function usableRows(page, bodyH, edges, colRight) {
  const topLimit = page.height * 0.86
  const bottomLimit = page.height * 0.06
  return page.rows.filter((row) => {
    const trimmed = row.text.trim()
    // A heading or a caption is recognized by its own shape: it may be centered
    // over a column or sit in the top band where a table caption lives.
    const shaped = NAMED_HEADING.test(trimmed) || NUMBERED_HEADING.test(trimmed)
      || FIGURE_CAPTION.test(trimmed) || TABLE_CAPTION.test(trimmed)
    if (shaped) return true
    if (row.y > topLimit || row.y < bottomLimit) return false
    if (row.h > 0 && row.h < bodyH * 0.72) return false
    if (colRight > 0 && row.xEnd < edges[0] + 40) return false
    // Text starts at a block's left edge; a figure label starts wherever it sits.
    return edges.some(edge => row.x >= edge - 6 && row.x <= edge + 36)
  })
}

/**
 * The page's candidate left edges.
 *
 * Body text starts at the document column edges, while a title or abstract page
 * is a narrower centered block. Both are real edges; a figure label is not.
 * @param {Array<{x: number, text: string}>} rows the page's raw rows.
 * @param {number} colLeft the document's left text edge.
 * @returns {number[]} ascending candidate edges, always including `colLeft`.
 */
function pageEdges(rows, colLeft) {
  const counts = new Map()
  let total = 0
  for (const row of rows) {
    if (row.text.trim().length < 40) continue
    total += 1
    const key = Math.round(row.x / 4) * 4
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  const threshold = Math.max(4, total * 0.12)
  const edges = [colLeft]
  for (const [start, count] of counts) {
    if (count < threshold) continue
    if (start < colLeft - 6) continue
    if (!edges.some(edge => Math.abs(edge - start) <= 8)) edges.push(start)
  }
  edges.sort((left, right) => left - right)
  return edges.slice(0, 3)
}

/** Join two rows. A line-ending hyphen is kept: in this literature a hard
 * hyphen ("cross-attention", "vision-language") is far more common than a
 * typesetting split, and a merged compound is worse for both reading and search. */
function joinText(previous, next) {
  const left = previous.replace(/\s+$/, '')
  const right = next.replace(/^\s+/, '')
  if (left.length === 0) return right
  if (left.endsWith('-')) return left + right
  return left + ' ' + right
}

/**
 * Read a page in human order.
 *
 * Single-column pages are already ordered by baseline. A two-column page must
 * be read left column first, then right, with full-width rows (a title, a
 * figure spanning the gutter) acting as band separators; otherwise the two
 * columns interleave line by line.
 * @param {Array<object>} rows rows already sorted by descending y.
 * @param {number} colLeft text column's left edge.
 * @param {number} colRight text column's right edge.
 * @returns {Array<object>} rows in reading order.
 */
function orderRows(rows, colLeft, colRight) {
  const mid = (colLeft + colRight) / 2
  let left = 0
  let right = 0
  let spanning = 0
  for (const row of rows) {
    if (row.xEnd <= mid + 8) left += 1
    else if (row.x >= mid - 8) right += 1
    else spanning += 1
  }
  const twoColumn = left >= 5 && right >= 5 && spanning <= rows.length * 0.5
  if (!twoColumn) return rows

  const ordered = []
  let segment = { left: [], right: [] }
  const flush = () => {
    for (const row of segment.left) ordered.push(row)
    for (const row of segment.right) ordered.push(row)
    segment = { left: [], right: [] }
  }
  for (const row of rows) {
    if (row.xEnd <= mid + 8) {
      segment.left.push(row)
      continue
    }
    if (row.x >= mid - 8) {
      segment.right.push(row)
      continue
    }
    flush()
    ordered.push(row)
  }
  flush()
  return ordered
}
