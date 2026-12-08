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
 * Build a standalone SVG: the page image plus numbered boxes and arrows.
 * The image is referenced relatively, so the artifact stays small and lives
 * beside the render cache it points at.
 */
export function renderSvg(record) {
  const plan = record.plan || { regions: [], arrows: [] }
  const width = record.image && record.image.width ? record.image.width : 1000
  const height = record.image && record.image.height ? record.image.height : 1414
  const href = record.image && record.image.path ? record.image.path : ''
  const fontSize = Math.round(width / 60)
  const stroke = Math.max(2, Math.round(width / 400))
  const lines = []
  lines.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`)
  lines.push('  <defs>')
  lines.push(`    <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#1f7a3f"/></marker>`)
  lines.push('  </defs>')
  if (href.length > 0) lines.push(`  <image x="0" y="0" width="${width}" height="${height}" xlink:href="${escapeXml(href)}" href="${escapeXml(href)}"/>`)
  for (const arrow of plan.arrows || []) {
    const [x1, y1] = arrow.from.map(value => Math.round(value * width))
    const [x2, y2] = arrow.to.map(value => Math.round(value * height))
    lines.push(`  <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1f7a3f" stroke-width="${stroke}" marker-end="url(#arrow)"/>`)
  }
  for (const region of plan.regions || []) {
    const [x0, y0, x1, y1] = region.bbox
    const left = Math.round(x0 * width)
    const top = Math.round(y0 * height)
    const boxWidth = Math.round((x1 - x0) * width)
    const boxHeight = Math.round((y1 - y0) * height)
    lines.push(`  <rect x="${left}" y="${top}" width="${boxWidth}" height="${boxHeight}" fill="#e0483a" fill-opacity="0.07" stroke="#e0483a" stroke-width="${stroke}"/>`)
    lines.push(`  <circle cx="${left}" cy="${top}" r="${Math.round(fontSize * 0.8)}" fill="#e0483a"/>`)
    lines.push(`  <text x="${left}" y="${top + Math.round(fontSize * 0.28)}" font-family="system-ui, sans-serif" font-size="${fontSize}" fill="#ffffff" text-anchor="middle" font-weight="600">${region.id}</text>`)
  }
  if (plan.summary) {
    const padding = Math.round(fontSize * 0.9)
    const boxHeight = Math.round(fontSize * 2.2)
    lines.push(`  <rect x="${padding}" y="${height - boxHeight - padding}" width="${width - padding * 2}" height="${boxHeight}" rx="${Math.round(fontSize * 0.6)}" fill="#ffffff" fill-opacity="0.88"/>`)
    lines.push(`  <text x="${padding * 2}" y="${height - boxHeight - padding + Math.round(fontSize * 1.5)}" font-family="system-ui, sans-serif" font-size="${fontSize}" fill="#241f1f">${escapeXml(plan.summary)}</text>`)
  }
  lines.push('</svg>')
  return lines.join('\n') + '\n'
}
