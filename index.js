/**
 * Host half of the paper workbench.
 *
 * Responsibilities in this stage:
 *  - ingest a PDF (path or arXiv id) into a private paper library;
 *  - expose `/paper` so the user can switch papers without a model round trip;
 *  - expose `paper_info`, `paper_locate`, `paper_read`, `paper_open` to the agent;
 *  - inject a compact "current paper" card into every model step.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { ingest, paperCard, summaryText } from './lib/ingest.js'
import { registerApi } from './lib/api.js'
import { searchBlocks } from './lib/locate.js'
import { migrateLegacyLibrary } from './lib/migrate.js'
import { listTerms, readGlossary, removeTerm, setTerm, writeGlossary } from './lib/glossary.js'
import { loadSettings } from './lib/settings.js'
import { libraryRoot, outputRoot } from './lib/paths.js'
import { listPapers, loadCurrent, readBlocks, readMeta, saveCurrent, sectionLabels } from './lib/store.js'

export const inject = ['commands', 'tools', 'systemPrompt']

const DEFAULT_READ_CHARS = 9000

export function apply(ctx) {
  const state = { currentId: null, meta: null }
  const diagnostics = { at: Date.now(), stage: 'start', hasWebServer: false, api: 'pending', error: null }
  const describe = (error) => (error && error.message ? error.message : String(error))
  const writeDiagnostics = async () => {
    try {
      const target = path.join(libraryRoot(), 'plugin-status.json')
      await mkdir(libraryRoot(), { recursive: true })
      await writeFile(target, JSON.stringify(diagnostics, null, 2), 'utf8')
    } catch {
      // Diagnostics must never break activation.
    }
  }

  const ready = (async () => {
    try {
      const settings = await loadSettings(message => console.error('[paper-bench] ' + message))
      if (settings.outputRoot !== undefined) diagnostics.settingsOutputRoot = settings.outputRoot
      diagnostics.outputRoot = outputRoot()
      const moved = await migrateLegacyLibrary(message => console.error('[paper-bench] ' + message))
      if (moved.moved > 0) diagnostics.migrated = moved.moved
      const id = await loadCurrent()
      if (id === null) return
      const meta = await readMeta(id)
      if (meta === null) return
      state.currentId = id
      state.meta = meta
    } catch (error) {
      ctx.logger?.warn?.('[paper-bench] cannot restore the current paper:', error)
    }
  })()

  /** The current paper's meta, or a thrown error naming the fix. */
  const requireMeta = async () => {
    await ready
    if (state.meta === null) throw new Error('还没有载入论文。先用 /paper <PDF 路径或 arXiv 编号> 载入一篇。')
    return state.meta
  }

  ctx.effect(() => ctx.commands.register({
    name: 'paper',
    description: '载入一篇论文并建立索引；不带参数显示当前论文，输入 list 列出已载入的论文',
    input: { hint: '<PDF 路径 | arXiv 编号 | list>' },
    handler: async ({ rawInput }) => {
      const input = String(rawInput || '').trim()
      if (input === 'list') {
        const papers = await listPapers()
        if (papers.length === 0) return { kind: 'success', text: '论文库是空的。用 /paper <PDF 路径或 arXiv 编号> 载入第一篇。' }
        return {
          kind: 'success',
          text: papers.map(paper => (paper.id === state.currentId ? '* ' : '  ') + paper.title + '  (' + paper.id + ')').join('\n'),
        }
      }
      if (input.length === 0) {
        await ready
        if (state.meta === null) return { kind: 'success', text: '还没有载入论文。\n用法：/paper <PDF 路径 | arXiv 编号>；/paper list 查看论文库。' }
        return { kind: 'success', text: summaryText(state.meta) }
      }
      try {
        const { id, meta } = await ingest(input)
        await saveCurrent(id)
        state.currentId = id
        state.meta = meta
        return { kind: 'success', text: summaryText(meta) }
      } catch (error) {
        const message = error && error.message ? error.message : String(error)
        return { kind: 'error', text: '载入失败：' + message }
      }
    },
  }), 'paper-bench: /paper command')

  ctx.effect(() => ctx.tools.register({
    name: 'paper_info',
    description: 'Show the paper the workbench is reading: title, authors, page count, section tree with page numbers, and the figure/table list.',
    parameters: { type: 'object', properties: {} },
    output: textOutput(),
    async execute() {
      const meta = await requireMeta()
      return summaryText(meta)
    },
  }), 'paper-bench: paper_info')

  ctx.effect(() => ctx.tools.register({
    name: 'paper_open',
    description: 'Ingest a PDF into the workbench and make it the current paper. Accepts a local PDF path or an arXiv identifier.',
    parameters: {
      type: 'object',
      properties: {
        source: {
          type: 'string',
          description: 'Absolute PDF path, or an arXiv identifier such as 2607.03595.',
        },
      },
      required: ['source'],
    },
    output: textOutput(),
    async execute(args) {
      const source = String(args && args.source ? args.source : '').trim()
      if (source.length === 0) throw new Error('source is required')
      const { id, meta } = await ingest(source)
      await saveCurrent(id)
      state.currentId = id
      state.meta = meta
      return summaryText(meta)
    },
  }), 'paper-bench: paper_open')

  ctx.effect(() => ctx.tools.register({
    name: 'paper_locate',
    description: 'Find the passages of the current paper that talk about something. Returns page numbers, the section path, and a quotation for each hit. Use this to answer "where does the author ..." questions with a real anchor.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Space-separated keywords in the paper\'s language (English for most papers). Translate a Chinese question into English keywords plus synonyms before calling.',
        },
        limit: {
          type: 'number',
          description: 'How many passages to return, 1-10. Defaults to 5.',
        },
      },
      required: ['query'],
    },
    output: textOutput(),
    async execute(args) {
      const meta = await requireMeta()
      const query = String(args && args.query ? args.query : '').trim()
      if (query.length === 0) throw new Error('query is required')
      const limit = args && args.limit ? Number(args.limit) : 5
      const blocks = await readBlocks(meta.id)
      const matches = searchBlocks(blocks, query, limit)
      if (matches.length === 0) {
        return '没有匹配到相关段落。换一组关键词，或先用 paper_info 看章节标题，再用 paper_read 直接读某一节。'
      }
      const labels = sectionLabels(meta.sections)
      return matches.map((match, index) => {
        const label = labels.get(match.sectionId || '') || '未归入章节'
        const kind = match.kind === 'caption' ? '图注' : match.kind === 'heading' ? '标题' : '正文'
        return [
          (index + 1) + '. p.' + match.page + ' · ' + label + ' · ' + kind,
          '   ' + match.snippet,
        ].join('\n')
      }).join('\n\n')
    },
  }), 'paper-bench: paper_locate')

  ctx.effect(() => ctx.tools.register({
    name: 'paper_read',
    description: 'Read the current paper\'s text by section title, section id, or page range. Returns page-marked plain text.',
    parameters: {
      type: 'object',
      properties: {
        section: {
          type: 'string',
          description: 'Section id such as s3, or any part of a section title such as "Limitations". Omit to read pages.',
        },
        pageFrom: { type: 'number', description: 'First page to read, 1-based. Used when section is omitted.' },
        pageTo: { type: 'number', description: 'Last page to read, inclusive. Defaults to pageFrom + 2.' },
        maxChars: { type: 'number', description: 'Output budget in characters. Defaults to 9000.' },
      },
    },
    output: textOutput(),
    async execute(args) {
      const meta = await requireMeta()
      const blocks = await readBlocks(meta.id)
      const maxChars = args && args.maxChars ? Math.max(1000, Number(args.maxChars)) : DEFAULT_READ_CHARS
      const section = args && typeof args.section === 'string' ? args.section.trim() : ''

      let selected
      let label
      if (section.length > 0) {
        const map = new Map(meta.sections.map(entry => [entry.id, entry]))
        const ordered = meta.sections
        let index = ordered.findIndex(entry => entry.id === section)
        if (index < 0) index = ordered.findIndex(entry => entry.title.toLowerCase().includes(section.toLowerCase()))
        if (index < 0) throw new Error('没有找到这一节：' + section)
        const target = ordered[index]
        let endIndex = ordered.length
        for (let i = index + 1; i < ordered.length; i += 1) {
          if (ordered[i].level <= target.level) { endIndex = i; break }
        }
        const ids = new Set(ordered.slice(index, endIndex).map(entry => entry.id))
        selected = blocks.filter(block => ids.has(block.sectionId))
        label = target.title
        void map
      } else {
        const from = args && args.pageFrom ? Math.max(1, Math.floor(Number(args.pageFrom))) : 1
        const to = args && args.pageTo ? Math.max(from, Math.floor(Number(args.pageTo))) : Math.min(meta.pages, from + 2)
        selected = blocks.filter(block => block.page >= from && block.page <= to)
        label = 'p.' + from + '-' + to
      }

      const lines = []
      let used = 0
      let truncated = false
      let page = 0
      for (const block of selected) {
        if (block.page !== page) {
          page = block.page
          lines.push('[[Page ' + page + ']]')
        }
        const chunk = block.text
        if (used + chunk.length > maxChars) {
          const rest = maxChars - used
          if (rest > 200) lines.push(chunk.slice(0, rest) + '…')
          truncated = true
          break
        }
        used += chunk.length
        lines.push(chunk)
      }
      if (lines.length === 0) return '这一范围里没有抽取到正文（可能是纯图页）。'
      const header = '《' + meta.title + '》 · ' + label
      return header + '\n\n' + lines.join('\n') + (truncated ? '\n\n[已截断：用 paper_read 分段继续读]' : '')
    },
  }), 'paper-bench: paper_read')

  ctx.effect(() => ctx.tools.register({
    name: 'paper_glossary',
    description: 'Read or fix the current paper\'s terminology glossary. Every later translation reuses these renderings verbatim, so use it when the reader prefers a different Chinese term.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'set', 'remove'], description: 'List the glossary, pin one term\'s rendering, or drop one term.' },
        term: { type: 'string', description: 'English term as it appears in the paper, lowercase. Required for set and remove.' },
        zh: { type: 'string', description: 'Chinese rendering to use everywhere. Required for set.' },
      },
      required: ['action'],
    },
    output: textOutput(),
    async execute(args) {
      const meta = await requireMeta()
      const glossary = await readGlossary(meta)
      const action = args && args.action ? String(args.action) : 'list'
      if (action === 'set') {
        setTerm(glossary, args.term, args.zh)
        await writeGlossary(meta, glossary)
      } else if (action === 'remove') {
        removeTerm(glossary, args.term)
        await writeGlossary(meta, glossary)
      } else if (action !== 'list') {
        throw new Error('action must be list, set or remove')
      }
      const terms = listTerms(glossary)
      if (terms.length === 0) return '本文术语表还是空的：翻译几段会自动积累，或用 action=set 直接固定某个译法。'
      return '本文术语（' + terms.length + ' 条）：\n' +
        terms.map(entry => '- ' + entry.en + ' → ' + entry.zh + (entry.pinned ? '（已固定）' : '')).join('\n')
    },
  }), 'paper-bench: paper_glossary')

  ctx.effect(() => ctx.systemPrompt.context({
    name: 'paper-bench.current',
    order: 950,
    text: () => paperCard(state.meta),
  }), 'paper-bench: current paper card')

  // The web server can mount *after* this plugin activates: a cold start runs the
  // plugin rows before the web runtime. Wait for it instead of deciding once.
  diagnostics.stage = 'api'
  ctx.effect(() => {
    let disposed = false
    let apiDisposer
    let attempts = 0

    const attach = () => {
      if (disposed || apiDisposer !== undefined) return true
      const webServer = ctx.get('webServer')
      diagnostics.hasWebServer = webServer !== undefined && webServer !== null
      if (!diagnostics.hasWebServer) return false
      try {
        apiDisposer = registerApi(ctx, state)
        diagnostics.api = 'registered'
        diagnostics.error = null
      } catch (error) {
        diagnostics.api = 'failed'
        diagnostics.error = describe(error)
        return true
      }
      void writeDiagnostics()
      return true
    }

    void writeDiagnostics()
    if (!attach()) {
      const timer = setInterval(() => {
        attempts += 1
        diagnostics.attempts = attempts
        // Give up after a minute; the tools keep working without the panel API.
        if (attach() || attempts > 600) clearInterval(timer)
      }, 100)
      if (typeof timer.unref === 'function') timer.unref()
      return () => {
        disposed = true
        clearInterval(timer)
        if (apiDisposer !== undefined) apiDisposer()
      }
    }
    return () => {
      disposed = true
      if (apiDisposer !== undefined) apiDisposer()
    }
  }, 'paper-bench: browser api')
}

/** A tool output declaration that returns one text block. */
function textOutput() {
  return {
    schema: { type: 'string' },
    render(_args, value) {
      return [{ type: 'text', text: typeof value === 'string' ? value : String(value) }]
    },
  }
}
