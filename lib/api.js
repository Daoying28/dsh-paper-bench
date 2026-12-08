/**
 * Local HTTP API for the browser half.
 *
 * The workspace page and the sidebar panel are rendered by the Client, which
 * cannot call Host services directly. This prefix route answers them over the
 * same origin, so the page works in a global (non-Session) panel and nothing it
 * shows enters the model context.
 *
 * A `handler` route is used rather than a Fetch `resource` because resource
 * routes answer only GET and HEAD, and three of these operations take a body.
 */
import { ingest, summaryText } from './ingest.js'
import { annotate, explain, locate, modelInfo, translate } from './ops.js'
import { listAnnotations } from './figures.js'
import { listTerms, readGlossary, removeTerm, setTerm, writeGlossary } from './glossary.js'
import { renderPage, DPI_DEFAULT } from './pages.js'
import { listPapers, loadCurrent, readBlocks, readMeta, saveCurrent, sectionLabels } from './store.js'

/** Everything under this prefix belongs to the workbench. */
export const API_PREFIX = '/paper-bench/api'

/** Refuse oversized request bodies instead of buffering them. */
const MAX_BODY_BYTES = 2 * 1024 * 1024

/** A compact paper card for the page header. */
function card(meta) {
  if (meta === null) return null
  return {
    id: meta.id,
    title: meta.title,
    authors: meta.authors,
    pages: meta.pages,
    sections: meta.sections,
    figures: meta.figures,
    stats: meta.stats,
  }
}

/**
 * Register the API on the Host web server.
 * @param {{get: Function}} ctx the plugin context.
 * @param {{currentId: string|null, meta: object|null}} state shared with the plugin.
 * @returns {() => void} disposer.
 */
export function registerApi(ctx, state) {
  const webServer = ctx.get('webServer')
  if (webServer === undefined || webServer === null) throw new Error('webServer is not mounted')
  return webServer.register({
    kind: 'prefix',
    path: API_PREFIX,
    handler: (request, response) => handle(ctx, state, request, response),
  })
}

/** Dispatch one request. */
async function handle(ctx, state, request, response) {
  const url = new URL(request.url || '/', 'http://localhost')
  const route = url.pathname.slice(API_PREFIX.length) || '/'
  const method = request.method || 'GET'
  try {
    if (method === 'GET' && route === '/page') {
      const png = await pageBytes(ctx, state, url)
      response.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' })
      response.end(png)
      return
    }
    const body = method === 'POST' ? await readBody(request) : {}
    let payload
    if (method === 'GET' && route === '/state') payload = await statePayload(state)
    else if (method === 'GET' && route === '/section') payload = await sectionPayload(state, url)
    else if (method === 'POST' && route === '/open') payload = await openPayload(body, state)
    else if (method === 'POST' && route === '/select') payload = await selectPayload(body, state)
    else if (method === 'POST' && route === '/refresh') payload = await statePayload(state)
    else if (method === 'POST' && ['/translate', '/explain', '/locate', '/annotate'].includes(route)) {
      payload = await opPayload(ctx, state, route.slice(1), body)
    } else if (method === 'GET' && route === '/glossary') {
      const meta = await ensureMeta(state)
      if (meta === null) throw new Error('还没有载入论文')
      payload = { ok: true, terms: listTerms(await readGlossary(meta)) }
    } else if (method === 'POST' && route === '/glossary') {
      const meta = await ensureMeta(state)
      if (meta === null) throw new Error('还没有载入论文')
      const glossary = await readGlossary(meta)
      const action = typeof body.action === 'string' ? body.action : 'set'
      if (action === 'set') setTerm(glossary, body.term, body.zh)
      else if (action === 'remove') removeTerm(glossary, body.term)
      else throw new Error('unknown glossary action: ' + action)
      await writeGlossary(meta, glossary)
      payload = { ok: true, terms: listTerms(glossary) }
    } else if (method === 'GET' && route === '/model-info') {
      payload = { ok: true, ...(await modelInfo(ctx)) }
    } else if (method === 'GET' && route === '/figures') {
      const meta = await ensureMeta(state)
      if (meta === null) throw new Error('还没有载入论文')
      payload = { ok: true, items: await listAnnotations(meta) }
    } else {
      sendJson(response, 404, { ok: false, error: 'unknown endpoint: ' + route })
      return
    }
    sendJson(response, 200, payload)
  } catch (error) {
    const message = error && error.message ? error.message : String(error)
    sendJson(response, 500, { ok: false, error: message })
  }
}

function sendJson(response, status, value) {
  const text = JSON.stringify(value)
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  response.end(text)
}

/** Buffer one JSON body, refusing oversized input. */
async function readBody(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new Error('请求体过大')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (text.length === 0) return {}
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('请求体不是合法 JSON')
  }
}

/** Current paper plus the library listing. */
async function statePayload(state) {
  if (state.meta === null) {
    const id = await loadCurrent()
    if (id !== null) {
      const meta = await readMeta(id)
      if (meta !== null) {
        state.currentId = id
        state.meta = meta
      }
    }
  }
  const papers = await listPapers()
  return {
    ok: true,
    current: card(state.meta),
    papers: papers.map(paper => ({ id: paper.id, title: paper.title, pages: paper.pages })),
  }
}

/** One rendered page as PNG bytes. */
async function pageBytes(ctx, state, url) {
  const meta = await ensureMeta(state)
  if (meta === null) throw new Error('还没有载入论文')
  const page = Number(url.searchParams.get('page') || '1')
  if (!Number.isFinite(page) || page < 1 || page > meta.pages) throw new Error('页码超出范围：' + page)
  const requested = Number(url.searchParams.get('dpi') || DPI_DEFAULT)
  const dpi = Number.isFinite(requested) ? requested : DPI_DEFAULT
  const result = await renderPage(ctx, meta, Math.floor(page), dpi)
  return result.png
}

/** One section's text, for the workspace reading pane. */
async function sectionPayload(state, url) {
  const id = url.searchParams.get('id') || ''
  const title = url.searchParams.get('title') || ''
  const meta = await ensureMeta(state)
  if (meta === null) throw new Error('还没有载入论文')
  const blocks = await readBlocks(meta.id)
  const sections = meta.sections
  let index = sections.findIndex(section => section.id === id)
  if (index < 0 && title.length > 0) index = sections.findIndex(section => section.title.toLowerCase().includes(title.toLowerCase()))
  if (index < 0) throw new Error('没有找到这一节：' + (id || title))
  const target = sections[index]
  let end = sections.length
  for (let i = index + 1; i < sections.length; i += 1) {
    if (sections[i].level <= target.level) { end = i; break }
  }
  const ids = new Set(sections.slice(index, end).map(section => section.id))
  const lines = []
  let used = 0
  const limit = 24000
  let truncated = false
  for (const block of blocks) {
    if (!ids.has(block.sectionId)) continue
    if (block.kind === 'heading' && block.sectionId === target.id) continue
    const chunk = block.text
    if (used + chunk.length > limit) { truncated = true; break }
    used += chunk.length
    lines.push(chunk)
  }
  return {
    ok: true,
    id: target.id,
    title: target.title,
    page: target.page,
    labels: sectionLabels(sections).get(target.id) || target.title,
    text: lines.join('\n\n'),
    truncated,
  }
}

/** Switch to a paper already in the library. */
async function selectPayload(body, state) {
  const id = String(body && body.id ? body.id : '').trim()
  if (id.length === 0) throw new Error('id is required')
  const meta = await readMeta(id)
  if (meta === null) throw new Error('论文库里没有这篇：' + id)
  await saveCurrent(id)
  state.currentId = id
  state.meta = meta
  return { ok: true, current: card(meta) }
}

/** Ingest a PDF path or arXiv id, then make it current. */
async function openPayload(body, state) {
  const source = String(body && body.source ? body.source : '').trim()
  if (source.length === 0) throw new Error('source is required')
  const { id, meta } = await ingest(source)
  await saveCurrent(id)
  state.currentId = id
  state.meta = meta
  return { ok: true, current: card(meta), summary: summaryText(meta) }
}

/** The four one-shot operations. */
async function opPayload(ctx, state, operation, body) {
  const meta = await ensureMeta(state)
  if (meta === null) throw new Error('还没有载入论文')
  if (operation === 'translate') {
    const result = await translate(ctx, meta, body.text, { force: Boolean(body.force) })
    return { ok: true, text: result.text, cached: result.cached, termsUsed: result.termsUsed }
  }
  if (operation === 'explain') return { ok: true, text: await explain(ctx, meta, body.text) }
  if (operation === 'locate') {
    const result = await locate(ctx, meta, body.query, body.limit, undefined)
    return { ok: true, hits: result.hits, answer: result.answer }
  }
  if (operation === 'annotate') {
    const figureText = typeof body.figureText === 'string' ? body.figureText : ''
    const result = await annotate(ctx, meta, body.page, figureText, {
      figureId: typeof body.figureId === 'string' ? body.figureId : '',
      force: Boolean(body.force),
    })
    return {
      ok: true,
      plan: result.plan,
      image: result.image,
      cached: result.cached,
      saved: result.saved,
    }
  }
  throw new Error('unknown operation: ' + operation)
}

/** The current paper, loading the pointer once if needed. */
async function ensureMeta(state) {
  if (state.meta !== null) return state.meta
  const id = await loadCurrent()
  if (id === null) return null
  const meta = await readMeta(id)
  if (meta !== null) {
    state.currentId = id
    state.meta = meta
  }
  return meta
}
