/**
 * One-shot operations behind the four workbench tabs.
 *
 * Each of these is a single model call (plus, for figures, one render), run on
 * the Host so the result stays out of every Session's context. Translation and
 * explanation use the deployment's default model; figure annotation needs a
 * route that accepts images.
 */
import { renderPage } from './pages.js'
import { readBlocks } from './store.js'
import { searchBlocks } from './locate.js'
import { sectionLabels } from './store.js'
import { artifactPaths, figureKey, loadAnnotation, saveAnnotation } from './figures.js'
import { findTranslation, mergeTerms, readGlossary, rememberTranslation, termsForPrompt, writeGlossary } from './glossary.js'

const TRANSLATE_SYSTEM = [
  '你是计算机视觉方向的论文翻译，读者是需要读英文论文的研究生。把给定的英文片段译成准确、可读的学术中文。',
  '规则：',
  '1) 只输出译文。不要解释、不要加小标题、不要复述原文。',
  '2) 术语表里的词必须使用表中的中文；表中没有的专业术语，首次出现写成「中文（English）」，同一次翻译内后续只用中文。',
  '3) 原样保留：引用编号 [24]、公式与符号、图号（Fig. 2）、表号、数据集名、方法名与模型名（如 TokAG、CLIPSeg）、评测指标缩写（NSS、KLD、SIM）。',
  '4) 保持原文的信息与逻辑顺序；英文长句可拆成两三个中文短句，但不得增删信息，不得替作者下结论。',
  '5) 中文用书面学术语体，避免口语化；代词指代要明确，必要时重复名词。',
].join('\n')

/** Extract term pairs from one finished translation. */
const EXTRACT_SYSTEM = [
  '从英文论文片段和它的中文译文里抽取术语对，用于统一后续翻译。',
  '只输出 JSON 数组，例如 [{"en":"affordance grounding","zh":"可供性定位"}]。',
  '只抽专业术语、方法名、数据集名、指标名；不要普通词、不要整句。en 用片段中的原样小写形式，zh 用译文里的写法。最多 12 条，没有就输出 []。',
].join('\n')

const EXPLAIN_SYSTEM = [
  '你是计算机视觉论文的答疑者。用户会贴来术语或术语密集的难句。',
  '按下面的编号逐条输出，每条单独一段：',
  '1) 术语字面义；',
  '2) 在这篇论文语境中的含义；',
  '3) 一句话复述整句在讲什么；',
  '4) 具体例子：用一个能"看见"的具体场景说明这个概念——写清输入是什么、方法对它做了什么、结果落在图像或数据的哪一部分，概念要在例子里真正出现；场景要贴合本文的任务与数据（见上文论文信息），不要泛泛而谈，也不要用"比如某个模型"这类空例子，不同术语尽量换不同的场景。',
  '5) 通俗语言描述：用大白话讲清它在做什么、为什么需要它，必要时给一个日常类比，尽量不用专业术语。',
  '保持简洁，不要重复用户原文。',
].join('\n')

const ANNOTATE_SYSTEM = [
  '你是论文方法图的解析者。给你一张论文页面图和这张图的图注，请标出这张方法图的结构。',
  '只输出一个 JSON 对象，不要任何解释文字、不要代码块围栏。格式：',
  '{"figure":"Fig. 2","summary":"40字内说明这张图讲的方法","regions":[{"label":"模块英文名","zh":"该模块的中文解释，30字内","bbox":[x0,y0,x1,y1]}],"arrows":[{"from":[x0,y0],"to":[x1,y1],"zh":"数据流向的中文说明"}]}',
  'bbox 与箭头坐标都用整页图像的归一化坐标（0~1，左上为原点，y 向下）。最多 8 个模块、6 条箭头，只标方法主流程，忽略页眉、页脚、正文与图注文字本身。',
].join('\n')

/**
 * Resolve the deployment's default model route.
 * @param {{get: Function}} ctx plugin context.
 * @returns {{provider: string, model: string, reasoningEffort?: string}}
 */
function defaultRoute(ctx) {
  const selection = ctx.get('agentDefaultModel')
  if (selection === undefined || selection === null) throw new Error('没有可用的默认模型设置')
  const current = selection.currentSelection()
  if (current === undefined || current === null || !current.provider || !current.model) {
    throw new Error('默认模型没有配置')
  }
  return current
}

/** Effort names that mean "answer directly", lowest first. */
const LOW_EFFORTS = ['off', 'none', 'minimal', 'low', 'medium', 'high']

/**
 * Pick the cheapest reasoning effort the route advertises.
 *
 * A one-shot translation or figure annotation must not spend the whole budget
 * on hidden reasoning: with the adapter default the answer never arrives.
 * @param {object} llm the llm service.
 * @param {{provider: string, model: string, reasoningEffort?: string}} route
 * @returns {Promise<string|undefined>}
 */
async function pickEffort(llm, route) {
  try {
    const info = await llm.resolveModelInfo(route.provider, route.model)
    const efforts = info && info.reasoning && Array.isArray(info.reasoning.efforts) ? info.reasoning.efforts : []
    if (efforts.length > 0) {
      for (const name of LOW_EFFORTS) {
        const found = efforts.find(entry => String(entry.id).toLowerCase() === name)
        if (found !== undefined) return found.id
      }
      return efforts[0].id
    }
  } catch {
    // Fall through to whatever the current selection names.
  }
  return route.reasoningEffort
}

/** Describe the default route for diagnostics. */
export async function modelInfo(ctx) {
  const llm = ctx.get('llm')
  if (llm === undefined || llm === null) throw new Error('模型服务没有挂载')
  const route = defaultRoute(ctx)
  const info = await llm.resolveModelInfo(route.provider, route.model).catch(() => null)
  return {
    route,
    inputModalities: info && info.inputModalities ? info.inputModalities : [],
    efforts: info && info.reasoning && Array.isArray(info.reasoning.efforts)
      ? info.reasoning.efforts.map(entry => entry.id)
      : [],
    defaultEffort: info && info.reasoning ? info.reasoning.defaultEffort || null : null,
    chosenEffort: (await pickEffort(llm, route)) || null,
  }
}

/**
 * One text completion with the default route.
 * @param {{get: Function}} ctx plugin context.
 * @param {{system: string, prompt: string, maxTokens?: number, signal?: AbortSignal}} request
 * @returns {Promise<string>}
 */
async function complete(ctx, request) {
  const llm = ctx.get('llm')
  if (llm === undefined || llm === null) throw new Error('模型服务没有挂载')
  const route = defaultRoute(ctx)
  const effort = await pickEffort(llm, route)
  const chunks = llm.stream({
    provider: route.provider,
    model: route.model,
    ...effort === undefined ? {} : { reasoningEffort: effort },
    system: request.system,
    messages: [{ role: 'user', content: [{ type: 'text', text: request.prompt }] }],
    maxTokens: request.maxTokens === undefined ? 1200 : request.maxTokens,
    temperature: 0.2,
    signal: request.signal,
  })
  let text = ''
  for await (const chunk of chunks) {
    if (chunk.type === 'text-delta') text += chunk.text
    if (chunk.type === 'finish') {
      const kind = chunk.reason && chunk.reason.kind ? chunk.reason.kind : 'stop'
      if (kind === 'error' || kind === 'aborted' || kind === 'max-tokens') {
        throw new Error('模型调用未完成：' + kind)
      }
    }
  }
  const trimmed = text.trim()
  if (trimmed.length === 0) throw new Error('模型返回了空结果')
  return trimmed
}

/** Translate one passage into academic Chinese, reusing the paper's glossary. */
export async function translate(ctx, meta, text, options) {
  const body = String(text || '').trim()
  if (body.length === 0) throw new Error('需要一段要翻译的文本')
  const force = Boolean(options && options.force)
  if (!force) {
    const remembered = await findTranslation(meta, body)
    if (remembered !== null) return { text: remembered.text, cached: true, termsUsed: 0 }
  }
  const glossary = await readGlossary(meta)
  const terms = termsForPrompt(glossary, body)
  const glossaryBlock = terms.length > 0
    ? '本文已确定的术语（必须原样使用其译法）：\n' + terms.map(entry => '- ' + entry.en + ' → ' + entry.zh).join('\n')
    : '（本文尚无术语表；遇到专业术语时按规则首次给出「中文（English）」。）'
  const translated = await complete(ctx, {
    system: TRANSLATE_SYSTEM + '\n\n' + glossaryBlock,
    prompt: body,
    maxTokens: 2400,
  })
  await rememberTranslation(meta, body, translated)
  // Learn this passage's terms without making the reader wait for a second call.
  void learnTerms(ctx, meta, body, translated).catch(() => {})
  return { text: translated, cached: false, termsUsed: terms.length }
}

/** Pull term pairs out of one finished translation and merge them. */
async function learnTerms(ctx, meta, source, translated) {
  const raw = await complete(ctx, {
    system: EXTRACT_SYSTEM,
    prompt: '英文：\n' + source + '\n\n中文：\n' + translated,
    maxTokens: 700,
  })
  const pairs = parseJsonArray(raw)
  if (pairs.length === 0) return 0
  const glossary = await readGlossary(meta)
  const added = mergeTerms(glossary, pairs)
  if (added > 0) await writeGlossary(meta, glossary)
  return added
}

/** First JSON array in a model answer. */
function parseJsonArray(text) {
  const cleaned = String(text || '').replace(/```json/gi, '').replace(/```/g, '').trim()
  const start = cleaned.indexOf('[')
  const end = cleaned.lastIndexOf(']')
  if (start < 0 || end <= start) return []
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1))
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(entry => entry && typeof entry.en === 'string' && typeof entry.zh === 'string')
      .map(entry => ({ en: entry.en, zh: entry.zh }))
  } catch {
    return []
  }
}

/** Explain terms or a dense sentence, grounded in the paper being read. */
export async function explain(ctx, meta, text, signal) {
  const body = String(text || '').trim()
  if (body.length === 0) throw new Error('需要一个术语或句子')
  const context = meta === null || meta === undefined
    ? ''
    : '正在读的论文：《' + meta.title + '》' +
      (meta.abstract && meta.abstract.length > 0 ? '\n摘要：' + meta.abstract.slice(0, 240) : '')
  return complete(ctx, {
    system: context.length > 0 ? context + '\n\n' + EXPLAIN_SYSTEM : EXPLAIN_SYSTEM,
    prompt: body,
    maxTokens: 1400,
    signal,
  })
}

/**
 * Locate passages for a question, then answer it from those passages.
 * @returns {Promise<{hits: Array<object>, answer: string}>}
 */
export async function locate(ctx, meta, query, limit, signal) {
  const text = String(query || '').trim()
  if (text.length === 0) throw new Error('需要一个问题或关键词')
  const blocks = await readBlocks(meta.id)
  const hits = searchBlocks(blocks, text, Math.max(1, Math.min(10, limit || 5)))
  if (hits.length === 0) return { hits: [], answer: '' }
  const labels = sectionLabels(meta.sections)
  const context = hits.map((hit, index) => {
    const label = labels.get(hit.sectionId || '') || '未归入章节'
    return '[' + (index + 1) + '] p.' + hit.page + ' · ' + label + '\n' + hit.text
  }).join('\n\n')
  const answer = await complete(ctx, {
    system: [
      '你是论文阅读助手。用户会问"作者在哪说了什么"，下面是从论文里检索到的段落。',
      '只依据这些段落回答：先给结论（第几节、哪一页），再引用原文关键句，最后一句说明它在论证中的作用。',
      '如果段落不能回答，就直接说检索到的内容不足以回答。',
    ].join('\n'),
    prompt: '问题：' + text + '\n\n检索到的段落：\n' + context,
    maxTokens: 900,
    signal,
  })
  return {
    hits: hits.map(hit => ({
      page: hit.page,
      section: labels.get(hit.sectionId || '') || '',
      snippet: hit.snippet,
    })),
    answer,
  }
}

/**
 * Ask a vision route to structure the method figure on one page, reusing a
 * stored analysis unless the caller asks for a fresh one.
 * @param {{get: Function}} ctx plugin context.
 * @param {object} meta the paper.
 * @param {number} page 1-based page holding the figure.
 * @param {string} figureText the figure's caption.
 * @param {{figureId?: string, force?: boolean}} options
 * @returns {Promise<{plan: object, image: object, cached: boolean, saved: object}>}
 */
export async function annotate(ctx, meta, page, figureText, options) {
  const requested = Math.floor(Number(page))
  if (!Number.isFinite(requested) || requested < 1 || requested > meta.pages) throw new Error('页码超出范围')
  const key = figureKey(options && options.figureId, requested)
  const force = Boolean(options && options.force)
  const signal = options && options.signal !== undefined ? options.signal : undefined

  if (!force) {
    const cached = await loadAnnotation(meta, key)
    if (cached !== null) {
      return { plan: cached.plan, image: cached.image, cached: true, saved: artifactPaths(meta, key) }
    }
  }

  const rendered = await renderPage(ctx, meta, requested, 200)

  const attachments = ctx.get('attachments')
  if (attachments === undefined || attachments === null) throw new Error('附件服务没有挂载，无法把图送给模型')
  const refs = await attachments.saveImages([{
    data: rendered.png,
    mediaType: 'image/png',
    name: 'paper-page-' + requested + '.png',
  }])
  const ref = refs[0]
  if (ref === undefined) throw new Error('图像附件保存失败')

  const llm = ctx.get('llm')
  if (llm === undefined || llm === null) throw new Error('模型服务没有挂载')
  const route = defaultRoute(ctx)

  const prompt = [
    '图注（论文原文）：' + (figureText && String(figureText).trim().length > 0 ? String(figureText).trim() : '（本页没有取到图注）'),
    '请解析这张方法图并只输出约定的 JSON。',
  ].join('\n')

  const effort = await pickEffort(llm, route)
  const runStream = async (maxTokens) => {
    const chunks = llm.stream({
      provider: route.provider,
      model: route.model,
      ...effort === undefined ? {} : { reasoningEffort: effort },
      system: ANNOTATE_SYSTEM,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', attachment: ref },
          { type: 'text', text: prompt },
        ],
      }],
      maxTokens,
      temperature: 0.1,
      signal,
    })
    let raw = ''
    let finishKind = 'stop'
    for await (const chunk of chunks) {
      if (chunk.type === 'text-delta') raw += chunk.text
      if (chunk.type === 'finish' && chunk.reason && chunk.reason.kind) finishKind = chunk.reason.kind
    }
    return { raw, finishKind }
  }

  let attempt = await runStream(4000)
  if (attempt.raw.trim().length === 0) attempt = await runStream(12000)
  const plan = (() => {
    try {
      return parseJsonObject(attempt.raw)
    } catch {
      const reason = attempt.finishKind === 'max-tokens' ? '输出被长度上限截断' : '没有可解析的 JSON'
      throw new Error('图解失败：' + reason + '（finish=' + attempt.finishKind + '）｜模型返回：' + attempt.raw.slice(0, 400))
    }
  })()
  const normalized = normalizePlan(plan)
  const image = {
    page: requested,
    path: '../pages/p' + requested + '@200.png',
    width: rendered.width || 0,
    height: rendered.height || 0,
  }
  const saved = await saveAnnotation(meta, {
    key,
    page: requested,
    figureText: figureText || '',
    image,
    plan: normalized,
    route: { provider: route.provider, model: route.model, effort: effort || null },
  })
  return { plan: normalized, image, cached: false, saved }
}

/** Pull the first JSON object out of a model answer. */
function parseJsonObject(text) {
  const cleaned = String(text || '').replace(/```json/gi, '').replace(/```/g, '').trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('模型没有返回可解析的 JSON')
  try {
    return JSON.parse(cleaned.slice(start, end + 1))
  } catch (error) {
    throw new Error('模型返回的 JSON 无法解析：' + (error && error.message ? error.message : String(error)))
  }
}

/** Clamp whatever the model produced into the shape the page draws. */
function normalizePlan(plan) {
  const clamp01 = value => Math.max(0, Math.min(1, Number(value)))
  const box = value => {
    if (!Array.isArray(value) || value.length !== 4) return null
    const [x0, y0, x1, y1] = value.map(clamp01)
    if (![x0, y0, x1, y1].every(Number.isFinite)) return null
    const left = Math.min(x0, x1)
    const top = Math.min(y0, y1)
    const right = Math.max(x0, x1)
    const bottom = Math.max(y0, y1)
    if (right - left < 0.01 || bottom - top < 0.01) return null
    return [left, top, right, bottom]
  }
  const regions = Array.isArray(plan && plan.regions) ? plan.regions.slice(0, 10).map((region, index) => {
    const bbox = box(region && region.bbox)
    if (bbox === null) return null
    return {
      id: index + 1,
      label: String(region.label || '').slice(0, 60),
      zh: String(region.zh || '').slice(0, 160),
      bbox,
    }
  }).filter(Boolean) : []
  const arrows = Array.isArray(plan && plan.arrows) ? plan.arrows.slice(0, 8).map((arrow) => {
    const from = Array.isArray(arrow && arrow.from) && arrow.from.length === 2 ? arrow.from.map(clamp01) : null
    const to = Array.isArray(arrow && arrow.to) && arrow.to.length === 2 ? arrow.to.map(clamp01) : null
    if (from === null || to === null) return null
    return { from, to, zh: String(arrow.zh || '').slice(0, 120) }
  }).filter(Boolean) : []
  return {
    figure: String(plan && plan.figure ? plan.figure : '').slice(0, 40),
    summary: String(plan && plan.summary ? plan.summary : '').slice(0, 200),
    regions,
    arrows,
  }
}
