/**
 * Persisted figure analyses.
 *
 * One directory per paper: `papers/<id>/figures/`. Each analyzed figure keeps
 * its normalized plan (`<key>.ann.json`) and a self-contained SVG that draws the
 * page image with numbered boxes and arrows (`<key>.svg`), so a result can be
 * reopened, inspected, or handed to someone else without the app.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { paperDir } from './store.js'

/** Directory holding one paper's figure analyses. */
export function figuresDir(meta) {
  return path.join(paperDir(meta.id), 'figures')
}

/** Stable key for one figure, e.g. `fig2`, falling back to the page. */
export function figureKey(figureId, page) {
  const id = String(figureId || '').trim()
  if (/^(fig|tab)\d+$/i.test(id)) return id.toLowerCase()
  return 'page' + Number(page)
}

/** Paths of one figure's persisted artifacts. */
export function artifactPaths(meta, key) {
  const dir = figuresDir(meta)
  return {
    ann: path.join(dir, key + '.ann.json'),
    svg: path.join(dir, key + '.svg'),
  }
}

/** Read a persisted analysis, or null when this figure was never analyzed. */
export async function loadAnnotation(meta, key) {
  try {
    return JSON.parse(await readFile(artifactPaths(meta, key).ann, 'utf8'))
  } catch {
    return null
  }
}

/** List the analyses stored for one paper, newest first. */
export async function listAnnotations(meta) {
  let names = []
  try {
    names = await readdir(figuresDir(meta))
  } catch {
    return []
  }
  const items = []
  for (const name of names) {
    if (!name.endsWith('.ann.json')) continue
    try {
      const record = JSON.parse(await readFile(path.join(figuresDir(meta), name), 'utf8'))
      items.push({
        key: name.slice(0, -'.ann.json'.length),
        figure: record.figure,
        page: record.page,
        createdAt: record.createdAt,
        regions: Array.isArray(record.plan && record.plan.regions) ? record.plan.regions.length : 0,
        summary: record.plan && record.plan.summary ? record.plan.summary : '',
        svg: artifactPaths(meta, name.slice(0, -'.ann.json'.length)).svg,
      })
    } catch {
      // A half-written file is skipped rather than breaking the listing.
    }
  }
  items.sort((left, right) => (right.createdAt || 0) - (left.createdAt || 0))
  return items
}

/**
 * Persist one analysis and its SVG.
 * @param {object} meta the paper.
 * @param {{key: string, page: number, figureText: string, image: {path: string, width?: number, height?: number}, plan: object, route?: object}} record
 * @returns {Promise<{ann: string, svg: string}>} absolute paths written.
 */
export async function saveAnnotation(meta, record) {
  const paths = artifactPaths(meta, record.key)
  await mkdir(figuresDir(meta), { recursive: true })
  const stored = {
    paperId: meta.id,
    paperTitle: meta.title,
    key: record.key,
    figure: record.plan && record.plan.figure ? record.plan.figure : record.key,
    page: record.page,
    figureText: record.figureText || '',
    createdAt: Date.now(),
    elapsedMs: typeof record.elapsedMs === 'number' ? record.elapsedMs : undefined,
    model: record.route || null,
    image: record.image,
    plan: record.plan,
  }
  await writeFile(paths.ann, JSON.stringify(stored, null, 2), 'utf8')
  await writeFile(paths.svg, renderSvg(stored), 'utf8')
  return paths
}

/** Escape text for SVG markup. */
function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Build a standalone SVG: the page image with numbered boxes and arrows, plus a
 * legend carrying each module's role, explanation, symbols and caveat, so the
 * exported artifact is readable on its own.
 * The image is referenced relatively, so the file stays small and lives beside
 * the render cache it points at.
 */
export function renderSvg(record) {
  const plan = record.plan || { regions: [], arrows: [], flow: [] }
  const width = record.image && record.image.width ? record.image.width : 1000
  const imageHeight = record.image && record.image.height ? record.image.height : 1414
  const href = record.image && record.image.path ? record.image.path : ''
  const fontSize = Math.round(width / 60)
  const stroke = Math.max(2, Math.round(width / 400))
  const regions = Array.isArray(plan.regions) ? plan.regions : []
  const flow = Array.isArray(plan.flow) ? plan.flow : []

  const clamp = (text, max) => {
    const value = String(text === undefined || text === null ? '' : text)
    return value.length > max ? value.slice(0, max - 1) + '…' : value
  }
  const legendLines = []
  if (flow.length > 0) legendLines.push({ text: '流程：' + flow.join(' → '), weight: 600, size: fontSize })
  for (const region of regions) {
    legendLines.push({ text: region.id + '. ' + region.label + (region.role ? '  ·  ' + region.role : ''), weight: 600, size: fontSize })
    const body = region.detail || region.zh || ''
    if (body.length > 0) legendLines.push({ text: '    ' + body, weight: 400, size: fontSize })
    if (Array.isArray(region.symbols) && region.symbols.length > 0) {
      legendLines.push({ text: '    符号：' + region.symbols.join('、'), weight: 400, size: fontSize })
    }
    if (region.gotcha) legendLines.push({ text: '    注意：' + region.gotcha, weight: 400, size: fontSize })
  }

  const lineHeight = Math.round(fontSize * 1.55)
  const padding = Math.round(fontSize * 1.2)
  const maxChars = Math.max(40, Math.floor((width - padding * 4) / (fontSize * 0.55)))
  const legendHeight = legendLines.length === 0 ? 0 : padding * 2 + legendLines.length * lineHeight
  const totalHeight = imageHeight + legendHeight

  const lines = []
  lines.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${totalHeight}" viewBox="0 0 ${width} ${totalHeight}">`)
  lines.push('  <defs>')
  lines.push(`    <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#1f7a3f"/></marker>`)
  lines.push('  </defs>')
  lines.push(`  <rect x="0" y="0" width="${width}" height="${totalHeight}" fill="#ffffff"/>`)
  if (href.length > 0) {
    lines.push(`  <image x="0" y="0" width="${width}" height="${imageHeight}" xlink:href="${escapeXml(href)}" href="${escapeXml(href)}"/>`)
  }
  for (const arrow of plan.arrows || []) {
    const [x1, y1] = arrow.from.map(value => Math.round(value * width))
    const [x2, y2] = arrow.to.map(value => Math.round(value * imageHeight))
    lines.push(`  <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1f7a3f" stroke-width="${stroke}" marker-end="url(#arrow)"/>`)
  }
  for (const region of regions) {
    const [x0, y0, x1, y1] = region.bbox
    const left = Math.round(x0 * width)
    const top = Math.round(y0 * imageHeight)
    const boxWidth = Math.round((x1 - x0) * width)
    const boxHeight = Math.round((y1 - y0) * imageHeight)
    lines.push(`  <rect x="${left}" y="${top}" width="${boxWidth}" height="${boxHeight}" fill="#e0483a" fill-opacity="0.07" stroke="#e0483a" stroke-width="${stroke}"/>`)
    lines.push(`  <circle cx="${left}" cy="${top}" r="${Math.round(fontSize * 0.8)}" fill="#e0483a"/>`)
    lines.push(`  <text x="${left}" y="${top + Math.round(fontSize * 0.28)}" font-family="system-ui, sans-serif" font-size="${fontSize}" fill="#ffffff" text-anchor="middle" font-weight="600">${region.id}</text>`)
  }
  if (plan.summary) {
    const bandPadding = Math.round(fontSize * 0.9)
    const bandHeight = Math.round(fontSize * 2.2)
    lines.push(`  <rect x="${bandPadding}" y="${imageHeight - bandHeight - bandPadding}" width="${width - bandPadding * 2}" height="${bandHeight}" rx="${Math.round(fontSize * 0.6)}" fill="#ffffff" fill-opacity="0.9"/>`)
    lines.push(`  <text x="${bandPadding * 2}" y="${imageHeight - bandHeight - bandPadding + Math.round(fontSize * 1.5)}" font-family="system-ui, sans-serif" font-size="${fontSize}" fill="#241f1f">${escapeXml(clamp(plan.summary, maxChars))}</text>`)
  }
  if (legendHeight > 0) {
    let y = imageHeight + padding + Math.round(fontSize * 0.9)
    lines.push(`  <line x1="0" y1="${imageHeight}" x2="${width}" y2="${imageHeight}" stroke="#d9d9d9" stroke-width="${stroke}"/>`)
    for (const line of legendLines) {
      lines.push(`  <text x="${padding}" y="${y}" font-family="system-ui, sans-serif" font-size="${line.size}" font-weight="${line.weight}" fill="#241f1f">${escapeXml(clamp(line.text, maxChars))}</text>`)
      y += lineHeight
    }
  }
  lines.push('</svg>')
  return lines.join('\n') + '\n'
}
