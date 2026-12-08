/**
 * Page rendering: one PDF page to PNG, cached on disk.
 *
 * The conversion itself belongs to the Host `officeKit` service, which accepts
 * PDF for image rendering and owns the bounded queue. We only supply an
 * authorized deferred read of the source file and keep the result, so a page a
 * reader opens twice costs nothing.
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { paperDir } from './store.js'

/** Raster resolution bounds accepted by the converter. */
export const DPI_MIN = 24
export const DPI_MAX = 300
export const DPI_DEFAULT = 200

/**
 * Render one page, or return the cached PNG.
 * @param {{get: Function}} ctx context carrying `officeKit`.
 * @param {object} meta the paper's metadata (source path and id).
 * @param {number} page 1-based page number.
 * @param {number} dpi raster resolution.
 * @returns {Promise<{png: Buffer, width?: number, height?: number, cached: boolean}>}
 */
export async function renderPage(ctx, meta, page, dpi) {
  const clampedDpi = Math.max(DPI_MIN, Math.min(DPI_MAX, Math.round(dpi)))
  const dir = path.join(paperDir(meta.id), 'pages')
  const cachedPath = path.join(dir, 'p' + page + '@' + clampedDpi + '.png')
  try {
    const png = await readFile(cachedPath)
    const size = pngSize(png)
    return { png, width: size.width, height: size.height, cached: true }
  } catch {
    // Not rendered yet.
  }

  const officeKit = ctx.get('officeKit')
  if (officeKit === undefined || officeKit === null) {
    throw new Error('渲染服务不可用：当前 profile 没有挂载 officeKit')
  }
  const pdfPath = resolvePdfPath(meta)
  if (pdfPath === null) {
    const recorded = meta.source && meta.source.path ? meta.source.path : '（未记录）'
    throw new Error('找不到这篇论文的 PDF（原位置：' + recorded + '，论文目录里也没有副本）。用 /paper <本地 PDF 路径> 重新载入一次即可。')
  }
  const info = await stat(pdfPath)
  const version = String(info.size) + ':' + Math.round(info.mtimeMs)
  const source = {
    key: 'paper-bench:' + pdfPath,
    version,
    bytes: info.size,
    async read() {
      return { bytes: new Uint8Array(await readFile(pdfPath)), version }
    },
  }

  const result = await officeKit.renderImages({
    extension: 'pdf',
    source,
    pages: [page],
    dpi: clampedDpi,
    maxImages: 1,
    maxPixels: 12_000_000,
    maxDimension: 5000,
    maxBytes: 24 * 1024 * 1024,
  })
  const image = result && result.images ? result.images[0] : undefined
  if (image === undefined || image.png === undefined) throw new Error('渲染没有返回图像')

  await mkdir(dir, { recursive: true })
  await writeFile(cachedPath, image.png)
  const buffer = Buffer.from(image.png)
  const size = pngSize(buffer)
  return { png: buffer, width: size.width, height: size.height, cached: false }
}

/** Read a PNG's pixel dimensions from its IHDR chunk. */
function pngSize(buffer) {
  if (buffer.length < 24 || buffer[0] !== 0x89 || buffer[1] !== 0x50) return { width: 0, height: 0 }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
}

/**
 * Locate the paper's PDF: the copy inside the paper folder first (it travels
 * with the index), then the original path recorded at ingest time.
 * @param {object} meta the paper's metadata.
 * @returns {string|null} an existing path, or null when neither is present.
 */
export function resolvePdfPath(meta) {
  const candidates = []
  const source = meta && meta.source ? meta.source : {}
  if (typeof source.local === 'string' && source.local.length > 0) {
    candidates.push(path.join(paperDir(meta.id), source.local))
  }
  if (typeof source.path === 'string' && source.path.length > 0) candidates.push(source.path)
  for (const candidate of candidates) {
    try {
      if (existsSync(candidate)) return candidate
    } catch {
      // Try the next candidate.
    }
  }
  return null
}
