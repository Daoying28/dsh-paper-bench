/**
 * Browser half of the paper workbench.
 *
 * Two surfaces over the same paper library:
 *  - a global workspace page in the main column (`main` + `sidebar.panellist`),
 *    which is where figures and long sections belong;
 *  - a right-sidebar tab with the four quick modes.
 * Both read the library through the Host's `/paper-bench/api` route, so the
 * page works without a Session and nothing it shows enters model context.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-paper-bench',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const PACKAGE = '@local/dsh-paper-bench'
    const KIND = 'paper-bench'
    const PANEL_ID = 'paper-bench'
    const TITLE = '论文台'

    const MODES = [
      {
        key: 'translate',
        label: '翻译',
        placeholder: '粘贴英文段落或难句…',
        compose: text => [
          '把下面这段论文内容翻译成准确、术语一致的学术中文。',
          '要求：只给译文；术语首次出现时在括号里保留英文原文；不要添加解释。',
          '',
          text,
        ].join('\n'),
      },
      {
        key: 'locate',
        label: '定位',
        placeholder: '例如：作者在哪一段描述了他观察到的现象？',
        compose: text => [
          '请在当前论文里定位：' + text,
          '',
          '先把问题转成英文关键词，用 paper_locate 找原文位置，再用 paper_read 确认上下文，最后给出：',
          '1) 章节号与页码；2) 原文引用；3) 这段内容在论证中承担什么作用。',
        ].join('\n'),
      },
      {
        key: 'figure',
        label: '图解',
        placeholder: '例如：Figure 2 的方法流程看不懂',
        compose: text => [
          '请解析当前论文里的方法图：' + text,
          '',
          '先用 paper_info 确认这张图在第几页、图注是什么，再结合正文（paper_read 对应章节）说明：',
          '每个模块的作用、数据流向、关键符号，以及最容易被误解的地方。',
        ].join('\n'),
      },
      {
        key: 'explain',
        label: '答疑',
        placeholder: '粘贴术语或术语密集的难句…',
        compose: text => [
          '请解释下面这段内容里的专业术语与句子结构：',
          '',
          '要求按编号逐条回答：1) 术语字面义；2) 在这篇论文语境中的含义；3) 一句话复述整句在讲什么；',
          '4) 具体例子——用贴合本文任务的、能"看见"的场景，说清输入、方法做了什么、结果落在图像哪一部分；不同术语换不同场景，不要泛泛而谈；',
          '5) 通俗语言描述——用大白话讲清它在做什么、为什么需要它，必要时给一个日常类比。',
          '',
          text,
        ].join('\n'),
      },
    ]

    const S = {
      panelRoot: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, color: 'var(--dsw-alias-label-primary)', fontSize: 13, lineHeight: 1.5 },
      panelHeader: { padding: '10px 12px 8px', borderBottom: '1px solid var(--dsw-alias-border-l1)' },
      titleRow: { display: 'flex', alignItems: 'baseline', gap: 8 },
      title: { fontWeight: 600, fontSize: 14 },
      subtle: { color: 'var(--dsw-alias-label-secondary)', fontSize: 12 },
      tiny: { color: 'var(--dsw-alias-label-secondary)', fontSize: 11 },
      tabs: { display: 'flex', gap: 2, padding: '6px 8px', borderBottom: '1px solid var(--dsw-alias-border-l1)' },
      tab: active => ({
        appearance: 'none', border: 'none', background: active ? 'var(--dsw-alias-bg-layer-2)' : 'transparent',
        color: active ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-secondary)',
        font: 'inherit', fontSize: 12, padding: '5px 10px', borderRadius: 7, cursor: 'pointer',
        boxShadow: active ? 'inset 0 -2px 0 var(--dsw-alias-brand-primary)' : 'none',
      }),
      panelBody: { display: 'flex', flexDirection: 'column', gap: 10, padding: 12, flex: 1, minHeight: 0, overflow: 'auto' },
      textarea: {
        width: '100%', minHeight: 140, resize: 'vertical', boxSizing: 'border-box', font: 'inherit',
        color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-layer-1)',
        border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 8, padding: '8px 10px', outline: 'none',
      },
      input: {
        boxSizing: 'border-box', font: 'inherit', fontSize: 12, color: 'var(--dsw-alias-label-primary)',
        background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: 7, padding: '5px 9px', outline: 'none',
      },
      primary: {
        // Inverted ink: the label colour is the theme's text ink and the ground
        // colour is its page, so the pair stays legible in light and dark alike.
        appearance: 'none', border: 'none',
        background: 'var(--dsw-alias-label-primary)', color: 'var(--dsw-alias-bg-base)',
        font: 'inherit', fontSize: 12, fontWeight: 600, padding: '6px 13px', borderRadius: 8, cursor: 'pointer',
      },
      ghost: {
        appearance: 'none', border: '1px solid var(--dsw-alias-border-l1)', background: 'transparent',
        color: 'var(--dsw-alias-label-secondary)', font: 'inherit', fontSize: 11, padding: '4px 9px',
        borderRadius: 999, cursor: 'pointer',
      },
      footer: { padding: '8px 12px 10px', borderTop: '1px solid var(--dsw-alias-border-l1)', color: 'var(--dsw-alias-label-secondary)', fontSize: 11 },
      page: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, color: 'var(--dsw-alias-label-primary)', fontSize: 13 },
      pageHeader: { display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: '1px solid var(--dsw-alias-border-l1)', flexWrap: 'wrap' },
      pageBody: { display: 'flex', flex: 1, minHeight: 0, overflowX: 'auto' },
      rail: { flex: '0 1 248px', minWidth: 188, borderRight: '1px solid var(--dsw-alias-border-l1)', overflow: 'auto', padding: '10px 8px' },
      railTitle: { fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--dsw-alias-label-secondary)', padding: '6px 6px 4px' },
      sectionRow: active => ({
        display: 'block', width: '100%', textAlign: 'left', appearance: 'none', border: 'none',
        background: active ? 'var(--dsw-alias-bg-layer-2)' : 'transparent',
        color: 'var(--dsw-alias-label-primary)', font: 'inherit', fontSize: 12, padding: '5px 6px',
        borderRadius: 6, cursor: 'pointer',
      }),
      reader: { flex: 1, minWidth: 280, overflow: 'auto', padding: '18px 28px' },
      readerText: { whiteSpace: 'pre-wrap', lineHeight: 1.7, maxWidth: 820, fontSize: 13.5 },
      // Two stacked cells; each cell switches between its own two functions, so
      // two of the four are always on screen without a tab strip.
      opsGrid: {
        display: 'grid', gridTemplateColumns: '1fr', gridTemplateRows: '1fr 1fr',
        gap: '1px', flex: '1 1 auto', height: '100%', minHeight: 0,
        background: 'var(--dsw-alias-border-l1)',
      },
      cell: {
        display: 'flex', flexDirection: 'column', gap: 10, padding: 14,
        minHeight: 0, overflow: 'hidden', background: 'var(--dsw-alias-bg-base)',
      },
      cellHeader: { display: 'flex', alignItems: 'center', gap: 8, minHeight: 30 },
      cellToggle: {
        display: 'flex', gap: 2, padding: 2, borderRadius: 8,
        background: 'var(--dsw-alias-bg-layer-1)', border: '1px solid var(--dsw-alias-border-l1)',
      },
      cellToggleButton: active => ({
        appearance: 'none', border: 'none',
        background: active ? 'var(--dsw-alias-bg-layer-2)' : 'transparent',
        color: active ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-secondary)',
        font: 'inherit', fontSize: 13.5, fontWeight: active ? 600 : 400,
        padding: '4px 12px', borderRadius: 6, cursor: 'pointer',
        boxShadow: active ? 'inset 0 0 0 1px var(--dsw-alias-border-l2)' : 'none',
      }),
      cellButton: {
        appearance: 'none', border: 'none',
        background: 'var(--dsw-alias-label-primary)', color: 'var(--dsw-alias-bg-base)',
        font: 'inherit', fontSize: 13.5, fontWeight: 600,
        padding: '5px 13px', borderRadius: 7, cursor: 'pointer', whiteSpace: 'nowrap',
      },
      cellTextarea: {
        width: '100%', height: 84, flex: '0 0 auto', resize: 'none', boxSizing: 'border-box',
        font: 'inherit', fontSize: 14, lineHeight: 1.65,
        color: 'var(--dsw-alias-label-primary)', background: 'var(--dsw-alias-bg-layer-1)',
        border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 7, padding: '8px 10px', outline: 'none',
      },
      cellBody: { flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 8 },
      cellAnswer: { whiteSpace: 'pre-wrap', lineHeight: 1.75, fontSize: 14.5, color: 'var(--dsw-alias-label-primary)' },
      opsHint: { color: 'var(--dsw-alias-label-secondary)', fontSize: 13, lineHeight: 1.6 },
      opsHit: { borderTop: '1px solid var(--dsw-alias-border-l1)', padding: '6px 0' },
      empty: { margin: 'auto', textAlign: 'center', color: 'var(--dsw-alias-label-secondary)', fontSize: 13, padding: 24 },
    }

    /** Call the Host API; throws a readable error on failure. */
    async function call(path, init) {
      const response = await fetch('/paper-bench/api' + path, init)
      let payload
      try {
        payload = await response.json()
      } catch {
        throw new Error('后端返回了无法解析的内容（HTTP ' + response.status + '）')
      }
      if (!response.ok || payload.ok === false) throw new Error(payload.error || ('HTTP ' + response.status))
      return payload
    }

    function postJson(path, body) {
      return call(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    }

    /** Results and the draft survive tab switches, panel switches and reloads. */
    function resultsKey(paperId) {
      return 'paper-bench.results.' + (paperId || 'none')
    }

    function draftKey(paperId) {
      return 'paper-bench.draft.' + (paperId || 'none')
    }

    function loadJson(key, fallback) {
      try {
        const raw = window.localStorage.getItem(key)
        return raw === null ? fallback : JSON.parse(raw) || fallback
      } catch {
        return fallback
      }
    }

    function saveJson(key, value) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value))
      } catch {
        // Private mode or quota: persistence is a convenience, never a requirement.
      }
    }

    /**
     * Mirror a component's per-tab results into local storage for one paper.
     * @param {string} key storage key, or '' to skip persistence.
     * @param {object} entries the per-tab results.
     * @returns {{entries: object, setEntries: Function, skipSave: object}}
     */
    function usePersistedEntries(key, initial) {
      const [entries, setEntries] = React.useState(initial)
      const skipSave = React.useRef(true)
      React.useEffect(() => {
        skipSave.current = true
        setEntries(loadJson(key, {}))
      }, [key])
      React.useEffect(() => {
        if (skipSave.current) {
          skipSave.current = false
          return
        }
        saveJson(key, entries)
      }, [key, entries])
      return { entries, setEntries }
    }

    // ---------------------------------------------------------------- sidebar

    function SidebarPanel(props) {
      const inputActions = props && props.inputActions
      const [tab, setTab] = React.useState('translate')
      const [busyKey, setBusyKey] = React.useState('')
      const [paper, setPaper] = React.useState(null)
      const paperId = paper === null ? '' : paper.id
      const { entries, setEntries } = usePersistedEntries(resultsKey(paperId), {})
      const view = entries[tab] || { answer: '', hits: [], plan: null, notice: '' }
      const text = typeof entries.__draft === 'string' ? entries.__draft : ''
      const setText = value => setEntries(previous => ({ ...previous, __draft: value }))

      React.useEffect(() => {
        let alive = true
        void call('/state').then(payload => { if (alive) setPaper(payload.current) }, () => {})
        return () => { alive = false }
      }, [])

      const patch = (key, next) => {
        setEntries(previous => {
          const existing = previous[key] || { answer: '', hits: [], plan: null, notice: '' }
          return { ...previous, [key]: { ...existing, ...next } }
        })
      }

      /** 快答：一次主机侧调用，结果不进入对话上下文。 */
      const ask = async () => {
        if (busyKey.length > 0) return
        const body = String(text || '').trim()
        const key = tab
        if (body.length === 0 && key !== 'annotate') { patch(key, { notice: '先输入内容。' }); return }
        setBusyKey(key)
        patch(key, { notice: '' })
        try {
          if (key === 'annotate') {
            const target = findFigureTarget(paper, body)
            if (target === null) throw new Error('写清页码或图号，例如「第 5 页」「Figure 2」')
            const payload = await postJson('/annotate', { page: target.page, figureText: target.text, figureId: target.id })
            patch(key, {
              plan: payload.plan,
              answer: payload.plan.summary || '解析完成',
              notice: payload.cached ? '命中缓存' : '已保存 · ' + (payload.saved ? shortPath(payload.saved.svg) : ''),
            })
          } else if (key === 'locate') {
            const payload = await postJson('/locate', { query: body, limit: 5 })
            patch(key, { answer: payload.answer || '', hits: payload.hits || [] })
          } else if (key === 'explain') {
            const payload = await postJson('/explain', { text: body })
            patch(key, { answer: payload.text || '' })
          } else {
            const payload = await postJson('/translate', { text: body })
            patch(key, {
              answer: payload.text || '',
              notice: payload.cached
                ? '命中译文缓存'
                : payload.termsUsed > 0 ? '沿用术语 ' + payload.termsUsed + ' 条' : '已记入本文术语',
            })
          }
        } catch (problem) {
          patch(key, { notice: problem.message })
        } finally {
          setBusyKey('')
        }
      }

      /** 交给 Agent：把问题包装后送进当前会话，允许它多步检索与追问。 */
      const handOff = () => {
        if (inputActions === undefined) { patch(tab, { notice: '当前会话没有输入区，切到主会话后再试。' }); return }
        const body = String(text || '').trim()
        if (body.length === 0) { patch(tab, { notice: '先输入内容。' }); return }
        const template = MODES.find(entry => entry.key === (tab === 'annotate' ? 'figure' : tab)) || MODES[0]
        try {
          inputActions.setDraft(template.compose(body))
          inputActions.submit()
          setText('')
          patch(tab, { notice: '已交给会话中的 Agent。' })
        } catch (error) {
          patch(tab, { notice: '发送失败：' + (error && error.message ? error.message : String(error)) })
        }
      }

      const busy = busyKey === tab

      return h('div', { style: S.panelRoot },
        h('div', { style: S.panelHeader },
          h('div', { style: S.titleRow },
            h('span', { style: S.title }, TITLE),
            h('span', { style: S.subtle }, paper === null ? '未载入论文' : paper.pages + ' 页'),
            h('span', { style: { flex: 1 } }),
            h('button', {
              type: 'button', style: S.ghost, title: '在主区整页打开',
              onClick: () => { try { openWorkspace() } catch (error) { console.error(error) } },
            }, '整页'),
          ),
          h('div', { style: { ...S.tiny, marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
            paper === null ? '用 /paper <路径或 arXiv 编号> 载入' : paper.title),
        ),
        h('div', { style: S.tabs }, OPS.map(entry => h('button', {
          key: entry.key, type: 'button', style: S.tab(entry.key === tab),
          onClick: () => { setTab(entry.key) },
        }, entry.label))),
        h('div', { style: S.panelBody },
          h('div', { style: S.subtle }, (OPS.find(entry => entry.key === tab) || OPS[0]).hint),
          h('textarea', {
            style: { ...S.textarea, minHeight: 100 }, value: text, placeholder: '把内容粘贴到这里…', spellCheck: false,
            onChange: event => setText(event.target.value),
            onKeyDown: event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void ask() } },
          }),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('button', { type: 'button', style: S.primary, disabled: busyKey.length > 0, onClick: () => { void ask() } }, busy ? '处理中…' : '快答'),
            h('button', { type: 'button', style: S.ghost, onClick: handOff }, '交给 Agent'),
            h('span', { style: S.tiny }, view.notice),
          ),
          view.answer.length > 0 ? h('div', { style: { ...S.readerText, fontSize: 13, maxWidth: 'none' } }, view.answer) : null,
          view.hits.length > 0 ? h('div', null, view.hits.map((hit, index) => h('div', {
            key: index, style: { borderTop: '1px solid var(--dsw-alias-border-l1)', padding: '6px 0' },
          },
          h('div', { style: S.tiny }, 'p.' + hit.page + (hit.section ? ' · ' + hit.section : '')),
          h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, hit.snippet)))) : null,
          view.plan !== null && view.plan.regions.length > 0 ? h('div', null,
            view.plan.regions.map(region => h('div', { key: region.id, style: { display: 'flex', gap: 6, padding: '3px 0' } },
              h('span', { style: { color: '#e0483a', fontWeight: 600, fontSize: 12, flex: '0 0 auto' } }, region.id + '.'),
              h('span', { style: { fontSize: 12 } }, region.label + '：' + region.zh)))) : null,
        ),
        h('div', { style: S.footer }, '快答不占上下文 · 交给 Agent 可多步检索 · Ctrl/⌘+Enter 快答'),
      )
    }

    /** Resolve "第 5 页" / "Figure 2" in the sidebar to a page and its caption. */
    function findFigureTarget(paper, text) {
      if (paper === null || paper === undefined) return null
      const figureMatch = /(?:fig(?:ure)?\.?\s*|图\s*)(\d+)/i.exec(text)
      if (figureMatch !== null) {
        const number = Number(figureMatch[1])
        const found = paper.figures.find(entry => entry.number === number)
        if (found !== undefined) return { page: found.page, text: found.text, id: found.id }
      }
      const pageMatch = /(?:第\s*|p\.?\s*|页\s*)(\d+)/i.exec(text)
      if (pageMatch !== null) {
        const page = Number(pageMatch[1])
        if (page >= 1 && page <= paper.pages) return { page, text: '', id: '' }
      }
      return null
    }

    /** Last two path segments, for a compact "saved at" note. */
    function shortPath(file) {
      if (typeof file !== 'string') return ''
      const parts = file.split(/[\\/]/).filter(part => part.length > 0)
      return parts.slice(-2).join('/')
    }

    // -------------------------------------------------------------- workspace

    function WorkspacePage() {
      const [data, setData] = React.useState(null)
      const [section, setSection] = React.useState(null)
      const [activeId, setActiveId] = React.useState(null)
      const [error, setError] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [source, setSource] = React.useState('')
      const [mode, setMode] = React.useState('page')
      const [pageNo, setPageNo] = React.useState(null)
      const [figure, setFigure] = React.useState(null)
      const [plan, setPlan] = React.useState(null)
      const [zoom, setZoom] = React.useState(1)

      const refresh = React.useCallback(async () => {
        try {
          const payload = await call('/state')
          setData(payload)
          setError('')
        } catch (problem) {
          setError(problem.message)
        }
      }, [])

      React.useEffect(() => { void refresh() }, [refresh])

      const openSection = async entry => {
        setActiveId(entry.id)
        setSection(null)
        setPageNo(entry.page)
        setPlan(null)
        try {
          const payload = await call('/section?id=' + encodeURIComponent(entry.id))
          setSection(payload)
          setError('')
        } catch (problem) {
          setError(problem.message)
        }
      }

      const openPaper = async () => {
        const value = source.trim()
        if (value.length === 0) return
        setBusy(true)
        setError('')
        try {
          const payload = await postJson('/open', { source: value })
          setData(previous => ({ ...(previous || {}), current: payload.current, papers: previous ? previous.papers : [] }))
          setSection(null)
          setActiveId(null)
          setSource('')
          await refresh()
        } catch (problem) {
          setError(problem.message)
        } finally {
          setBusy(false)
        }
      }

      const current = data === null ? null : data.current

      return h('div', { style: S.page },
        h('div', { style: S.pageHeader },
          h('span', { style: { fontWeight: 600, fontSize: 15 } }, TITLE),
          current === null
            ? h('span', { style: S.subtle }, '尚未载入论文')
            : h('span', { style: { minWidth: 0 } },
              h('span', { style: { fontWeight: 600 } }, current.title),
              h('span', { style: { ...S.subtle, marginLeft: 8 } },
                (current.authors.length > 0 ? current.authors.slice(0, 3).join(', ') + ' · ' : '') + current.pages + ' 页'),
            ),
          h('span', { style: { flex: 1 } }),
          h('input', {
            style: { ...S.input, width: 320 }, value: source, placeholder: 'PDF 路径或 arXiv 编号',
            onChange: event => setSource(event.target.value),
            onKeyDown: event => { if (event.key === 'Enter') void openPaper() },
          }),
          h('button', { type: 'button', style: S.primary, disabled: busy, onClick: () => { void openPaper() } }, busy ? '载入中…' : '载入'),
          h('button', { type: 'button', style: S.ghost, onClick: () => { void refresh() } }, '刷新'),
          h('button', {
            type: 'button', style: S.ghost, title: '在右栏打开快捷面板',
            onClick: () => { try { openSidebar() } catch (problem) { console.error(problem) } },
          }, '侧栏'),
        ),
        error.length > 0 ? h('div', { style: { padding: '8px 16px', color: 'var(--dsw-alias-state-error-primary)', fontSize: 12 } }, error) : null,
        current === null
          ? h('div', { style: S.empty }, '还没有载入论文。\n在上方输入 PDF 路径或 arXiv 编号后点「载入」。')
          : h('div', { style: S.pageBody },
            h('div', { style: S.rail },
              h('div', { style: S.railTitle }, '章节'),
              current.sections.map(entry => h('button', {
                key: entry.id, type: 'button', style: S.sectionRow(entry.id === activeId),
                onClick: () => { void openSection(entry) },
                title: 'p.' + entry.page,
              }, h('span', { style: { paddingLeft: (entry.level - 1) * 10 } }, entry.title),
                 h('span', { style: { ...S.tiny, marginLeft: 6 } }, 'p.' + entry.page))),
              h('div', { style: { ...S.railTitle, marginTop: 10 } }, '图表'),
              current.figures.map(entry => h('button', {
                key: entry.id,
                type: 'button',
                title: entry.text,
                style: {
                  display: 'block', width: '100%', textAlign: 'left', appearance: 'none', border: 'none',
                  background: figure !== null && figure.id === entry.id ? 'var(--dsw-alias-bg-layer-2)' : 'transparent',
                  color: 'var(--dsw-alias-label-primary)', font: 'inherit', padding: '4px 6px', borderRadius: 6, cursor: 'pointer',
                },
                onClick: () => { setFigure(entry); setPageNo(entry.page); setPlan(null) },
              },
              h('div', { style: S.tiny }, (entry.kind === 'figure' ? 'Fig. ' : 'Table ') + entry.number + ' · p.' + entry.page),
              h('div', { style: { ...S.tiny, color: 'var(--dsw-alias-label-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, entry.text.slice(0, 60)))),
            ),
            h('div', { style: S.reader },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' } },
                h('button', { type: 'button', style: S.tab(mode === 'text'), onClick: () => setMode('text') }, '正文'),
                h('button', { type: 'button', style: S.tab(mode === 'page'), onClick: () => setMode('page') }, '页面'),
                mode !== 'page' ? null : h('span', { style: { display: 'flex', gap: 4, marginLeft: 6 } },
                  [1, 1.5, 2].map(level => h('button', {
                    key: level, type: 'button', style: S.tab(zoom === level),
                    onClick: () => setZoom(level),
                  }, level === 1 ? '适应' : (level * 100) + '%'))),
                h('span', { style: { flex: 1 } }),
                pageNo === null ? null : h('span', { style: S.tiny }, 'p.' + pageNo + ' / ' + current.pages),
                h('button', {
                  type: 'button', style: S.ghost, disabled: pageNo === null || pageNo <= 1,
                  onClick: () => setPageNo(previous => Math.max(1, (previous || 1) - 1)),
                }, '上一页'),
                h('button', {
                  type: 'button', style: S.ghost, disabled: pageNo === null || pageNo >= current.pages,
                  onClick: () => setPageNo(previous => Math.min(current.pages, (previous || 1) + 1)),
                }, '下一页'),
              ),
              mode === 'page'
                ? (pageNo === null
                  ? h('div', { style: { ...S.subtle, lineHeight: 1.8 } }, '左侧选一节或一张图，这里显示原文页面。')
                  : h('div', { style: { overflow: 'auto', maxHeight: 'calc(100vh - 200px)' } },
                    h('div', {
                      style: {
                        position: 'relative',
                        width: zoom === 1 ? '100%' : (zoom * 100) + '%',
                        maxWidth: zoom === 1 ? 1040 : 'none',
                      },
                    },
                      h('img', {
                        src: '/paper-bench/api/page?page=' + pageNo + '&dpi=' + (zoom > 1 ? 300 : 200),
                        alt: 'page ' + pageNo,
                        style: {
                          display: 'block', width: '100%', height: 'auto',
                          border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 8, background: '#fff',
                        },
                      }),
                      h(FigureOverlay, { plan }),
                    ),
                    figure !== null && figure.page === pageNo
                      ? h('div', { style: { ...S.subtle, marginTop: 10, maxWidth: 1040 } },
                        (figure.kind === 'figure' ? 'Fig. ' : 'Table ') + figure.number + ' · ' + figure.text)
                      : null,
                    plan !== null && plan.regions.length > 0
                      ? h('div', { style: { marginTop: 14, maxWidth: 1040 } },
                        h('div', { style: { fontWeight: 600, marginBottom: 6 } },
                          '图解' + (plan.figure ? ' · ' + plan.figure : '')),
                        plan.summary.length > 0 ? h('div', { style: { ...S.subtle, marginBottom: 8 } }, plan.summary) : null,
                        Array.isArray(plan.flow) && plan.flow.length > 0
                          ? h('div', { style: { ...S.subtle, marginBottom: 10 } }, '流程：' + plan.flow.join(' → '))
                          : null,
                        h(PlanList, { plan }),
                        plan.arrows.length > 0
                          ? h('div', { style: { ...S.tiny, marginTop: 10 } },
                            '箭头：' + plan.arrows.map(arrow => arrow.zh).filter(text => text.length > 0).join('；'))
                          : null,
                      )
                      : null,
                  ))
                : (section === null
                  ? h('div', { style: { ...S.subtle, lineHeight: 1.8 } },
                    '左侧选一节开始读。',
                    h('br'), '正文来自索引（已去掉页眉页脚与图表内部文字），页码来自原文；要看原版面切到「页面」。')
                  : h('div', null,
                    h('div', { style: { ...S.subtle, marginBottom: 12 } }, section.labels + ' · p.' + section.page),
                    h('div', { style: S.readerText }, section.text),
                    section.truncated ? h('div', { style: { ...S.tiny, marginTop: 12 } }, '（已截断，剩余内容请用 paper_read 读取）') : null,
                  )),
            ),
            h('div', {
              style: {
                flex: '0 0 40%', minWidth: 460, maxWidth: 980, display: 'flex', flexDirection: 'column',
                minHeight: 0, borderLeft: '1px solid var(--dsw-alias-border-l1)',
                background: 'var(--dsw-alias-bg-base)',
              },
            },
              h(OpsPanel, { figure, paperId: current.id, onAnnotate: setPlan })),
          ),
      )
    }

    // ------------------------------------------------------------- quick ops

    const OPS = [
      { key: 'translate', label: '翻译', hint: '粘贴英文段落或难句', verb: '翻译' },
      { key: 'locate', label: '定位', hint: '作者在哪描述了什么？', verb: '定位' },
      { key: 'annotate', label: '图解', hint: '', verb: '解析' },
      { key: 'explain', label: '答疑', hint: '术语或难句', verb: '解释' },
    ]

    /** One spec by key, so the two cells and the sidebar can each pick their order. */
    function opSpec(key) {
      return OPS.find(item => item.key === key) || OPS[0]
    }

    /** Module list of an annotation plan: role, explanation, symbols, caveat. */
    function PlanList(props) {
      const plan = props.plan
      const compact = props.compact === true
      if (plan === null || plan === undefined) return null
      const regions = Array.isArray(plan.regions) ? plan.regions : []
      if (regions.length === 0) return null
      const size = compact ? 12 : 13
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: compact ? 8 : 12 } },
        regions.map(region => h('div', {
          key: region.id,
          style: { borderTop: '1px solid var(--dsw-alias-border-l1)', paddingTop: compact ? 5 : 7 },
        },
        h('div', { style: { display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' } },
          h('span', { style: { color: '#e0483a', fontWeight: 600, fontSize: size } }, region.id + '.'),
          h('span', { style: { fontWeight: 600, fontSize: size } }, region.label),
          region.role ? h('span', { style: { ...S.opsHint, fontSize: size - 0.5 } }, '· ' + region.role) : null),
        region.zh ? h('div', { style: { fontSize: size, color: 'var(--dsw-alias-label-secondary)', marginTop: 2 } }, region.zh) : null,
        region.detail ? h('div', { style: { fontSize: size, lineHeight: 1.7, marginTop: 3 } }, region.detail) : null,
        Array.isArray(region.symbols) && region.symbols.length > 0
          ? h('div', { style: { ...S.opsHint, fontSize: size - 1, marginTop: 3 } }, '符号：' + region.symbols.join('、'))
          : null,
        region.gotcha
          ? h('div', { style: { fontSize: size - 0.5, marginTop: 3, color: 'var(--dsw-alias-state-warn-primary)' } }, '注意：' + region.gotcha)
          : null)))
    }

    /** One always-visible cell; it switches between its own two functions. */
    function OpsCell(props) {
      const { specs, activeKey, figure, entry, busy } = props
      const spec = specs.find(item => item.key === activeKey) || specs[0]
      const draft = typeof entry.draft === 'string' ? entry.draft : ''
      const hits = Array.isArray(entry.hits) ? entry.hits : []
      const plan = entry.plan || null
      const isAnnotate = spec.key === 'annotate'

      return h('div', { style: S.cell },
        h('div', { style: S.cellHeader },
          h('div', { style: S.cellToggle }, specs.map(option => h('button', {
            key: option.key, type: 'button',
            style: S.cellToggleButton(option.key === spec.key),
            onClick: () => props.onSelect(option.key),
          }, option.label))),
          h('span', { style: { flex: 1 } }),
          h('button', {
            type: 'button', style: S.cellButton, disabled: busy,
            onClick: () => props.onRun(spec.key),
          }, busy ? '处理中…' : spec.verb),
        ),
        isAnnotate
          ? h('div', { style: { ...S.opsHint, fontSize: 12 } },
            figure === null ? '在左侧「图表」里点一张图' : (figure.kind === 'figure' ? 'Fig. ' : 'Table ') + figure.number + ' · p.' + figure.page)
          : h('textarea', {
            style: S.cellTextarea, value: draft, placeholder: spec.hint, spellCheck: false,
            onChange: event => props.onDraft(spec.key, event.target.value),
            onKeyDown: event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); props.onRun(spec.key) } },
          }),
        entry.notice ? h('div', { style: { fontSize: 12.5, color: 'var(--dsw-alias-label-secondary)' } }, entry.notice) : null,
        h('div', { style: S.cellBody },
          entry.answer ? h('div', { style: S.cellAnswer }, entry.answer) : null,
          hits.length > 0 ? h('div', null, hits.map((hit, index) => h('div', { key: index, style: S.opsHit },
            h('div', { style: { ...S.opsHint, fontSize: 12.5 } }, 'p.' + hit.page + (hit.section ? ' · ' + hit.section : '')),
            h('div', { style: { fontSize: 13.5, lineHeight: 1.65, color: 'var(--dsw-alias-label-secondary)' } }, hit.snippet)))) : null,
          plan !== null && Array.isArray(plan.regions) && plan.regions.length > 0
            ? h(PlanList, { plan, compact: true })
            : null,
        ),
      )
    }

    function OpsPanel(props) {
      const paperId = props.paperId || ''
      const { entries, setEntries } = usePersistedEntries(resultsKey(paperId), {})
      const [busyKey, setBusyKey] = React.useState('')
      const [topKey, setTopKey] = React.useState('translate')
      const [bottomKey, setBottomKey] = React.useState('explain')
      const figure = props.figure

      const patch = (key, next) => {
        setEntries(previous => {
          const existing = previous[key] || { answer: '', hits: [], notice: '', draft: '' }
          return { ...previous, [key]: { ...existing, ...next } }
        })
      }

      const run = async key => {
        if (busyKey.length > 0) return
        const entry = entries[key] || {}
        const body = String(entry.draft || '').trim()
        if (key !== 'annotate' && body.length === 0) { patch(key, { notice: '先输入内容。' }); return }
        setBusyKey(key)
        patch(key, { notice: '' })
        try {
          if (key === 'annotate') {
            if (figure === null || figure === undefined) throw new Error('先在左侧图表清单里点一张图')
            const payload = await postJson('/annotate', { page: figure.page, figureText: figure.text, figureId: figure.id })
            patch(key, {
              answer: payload.plan && payload.plan.summary ? payload.plan.summary : '解析完成',
              plan: payload.plan,
              notice: (payload.cached ? '命中缓存' : '已保存') + (payload.saved ? ' · ' + shortPath(payload.saved.svg) : ''),
            })
            if (props.onAnnotate) props.onAnnotate(payload.plan)
            return
          }
          if (key === 'locate') {
            const payload = await postJson('/locate', { query: body, limit: 5 })
            patch(key, { answer: payload.answer || '', hits: payload.hits || [] })
            return
          }
          if (key === 'explain') {
            const payload = await postJson('/explain', { text: body })
            patch(key, { answer: payload.text || '' })
            return
          }
          const payload = await postJson('/translate', { text: body })
          patch(key, {
            answer: payload.text || '',
            notice: payload.cached
              ? '命中译文缓存'
              : payload.termsUsed > 0 ? '沿用术语 ' + payload.termsUsed + ' 条' : '已记入本文术语',
          })
        } catch (problem) {
          patch(key, { notice: problem.message })
        } finally {
          setBusyKey('')
        }
      }

      const cellProps = activeKey => ({
        activeKey,
        figure,
        entry: entries[activeKey] || {},
        busy: busyKey === activeKey,
        onRun: key => { void run(key) },
        onDraft: (key, value) => patch(key, { draft: value }),
      })

      return h('div', { style: S.opsGrid },
        h(OpsCell, {
          ...cellProps(topKey),
          specs: [opSpec('translate'), opSpec('annotate')],
          onSelect: setTopKey,
        }),
        h(OpsCell, {
          ...cellProps(bottomKey),
          specs: [opSpec('explain'), opSpec('locate')],
          onSelect: setBottomKey,
        }),
      )
    }

    /** Boxes and arrows from an annotation plan, in page coordinates. */
    function FigureOverlay(props) {
      const plan = props.plan
      if (plan === null || plan === undefined) return null
      return h('div', { style: { position: 'absolute', inset: 0, pointerEvents: 'none' } },
        plan.regions.map(region => h('div', {
          key: 'r' + region.id,
          title: region.label + '：' + region.zh,
          style: {
            position: 'absolute',
            left: (region.bbox[0] * 100) + '%', top: (region.bbox[1] * 100) + '%',
            width: ((region.bbox[2] - region.bbox[0]) * 100) + '%', height: ((region.bbox[3] - region.bbox[1]) * 100) + '%',
            border: '2px solid #e0483a', borderRadius: 4, boxSizing: 'border-box',
            background: 'rgba(224,72,58,0.07)',
          },
        },
        h('span', {
          style: {
            position: 'absolute', left: -9, top: -9, width: 18, height: 18, borderRadius: 9,
            background: '#e0483a', color: '#fff', fontSize: 11, lineHeight: '18px', textAlign: 'center',
            fontWeight: 600, fontFamily: 'system-ui, sans-serif',
          },
        }, String(region.id)))),
        plan.arrows.map((arrow, index) => h('svg', {
          key: 'a' + index, viewBox: '0 0 1 1', preserveAspectRatio: 'none',
          style: { position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible' },
        }, h('line', {
          x1: arrow.from[0], y1: arrow.from[1], x2: arrow.to[0], y2: arrow.to[1],
          stroke: '#1f7a3f', strokeWidth: 1.5, vectorEffect: 'non-scaling-stroke',
        }))),
      )
    }

    function BenchIcon(props) {
      const size = props && typeof props.size === 'number' ? props.size : 16
      return h('svg', { viewBox: '0 0 16 16', width: size, height: size, 'aria-hidden': true, style: { display: 'block' } },
        h('path', {
          d: 'M3 1.75h7L13 4.75v9.5H3z M9.6 1.9v3h3',
          fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinejoin: 'round',
        }),
        h('path', { d: 'M5.2 8h5.6M5.2 10.3h4', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }))
    }

    function OpenButton() {
      return h('button', {
        type: 'button', title: '打开论文台',
        style: {
          appearance: 'none', border: '1px solid var(--dsw-alias-border-l1)', background: 'transparent',
          color: 'var(--dsw-alias-label-secondary)', font: 'inherit', fontSize: 11,
          padding: '3px 10px', borderRadius: 999, cursor: 'pointer',
        },
        onClick: () => { openSidebar() },
      }, '论文台')
    }

    // ------------------------------------------------------------- navigation

    let bench
    function openSidebar() {
      if (bench === undefined) return
      try {
        bench.sidebarRight.openTab(KIND)
      } catch (error) {
        console.error('[paper-bench] open sidebar tab failed:', error)
      }
    }
    function openWorkspace() {
      if (bench === undefined) return
      bench.layout.selectPanel(PANEL_ID)
    }
    function expandSidebarFirst() {
      if (bench === undefined) return
      try { bench.layout.openRightbar(true, false) } catch (error) { console.error(error) }
      let tries = 8
      const attempt = () => {
        try { bench.sidebarRight.openTab(KIND) } catch (error) {
          tries -= 1
          if (tries > 0) setTimeout(attempt, 120)
          else console.error('[paper-bench] open failed:', error)
        }
      }
      attempt()
    }

    return {
      inject: ['slots', 'sidebarRight', 'sidebarRightTabs', 'layout'],
      apply(ctx) {
        bench = ctx
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: PACKAGE,
          kind: KIND,
          keepMounted: true,
          title: () => TITLE,
          guide: [{ id: KIND, order: 200, title: () => TITLE, description: () => '翻译 · 定位 · 图解 · 答疑' }],
        }), 'paper-bench: tab type')
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab', key: PACKAGE,
        }, SidebarPanel)), 'paper-bench: sidebar body')
        ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: PANEL_ID,
        }, WorkspacePage)), 'paper-bench: workspace page')
        ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: PANEL_ID, order: 30, label: () => TITLE,
        }, BenchIcon)), 'paper-bench: sidebar entry')
        ctx.effect(() => ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock', id: 'paper-bench-open', order: 60,
        }, OpenButton)), 'paper-bench: composer entry')
      },
    }
  },
})
