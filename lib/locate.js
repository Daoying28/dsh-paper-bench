/** Lexical passage search over a paper's blocks. */

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'in', 'into', 'is', 'it',
  'its', 'of', 'on', 'or', 'that', 'the', 'their', 'then', 'there', 'these', 'this', 'to',
  'was', 'were', 'which', 'while', 'with', 'we', 'our', 'can', 'also', 'such', 'than', 'not',
])

/** Split text into lowercase search terms (hyphens and punctuation separate terms). */
export function tokenize(text) {
  const matches = String(text || '').toLowerCase().match(/[a-z]+|\d+(?:\.\d+)?/g)
  return matches === null ? [] : matches
}

/**
 * Rank blocks against a keyword query with BM25.
 * @param {Array<{id:string,page:number,sectionId?:string,kind:string,text:string}>} blocks
 * @param {string} query keywords, ideally in the paper's language.
 * @param {number} limit how many passages to return.
 * @returns {Array<{blockId:string,page:number,sectionId:string|null,kind:string,score:number,snippet:string,text:string}>}
 */
export function searchBlocks(blocks, query, limit = 5) {
  const terms = [...new Set(tokenize(query))].filter(term => term.length > 1 && !STOPWORDS.has(term))
  if (terms.length === 0) return []

  const docs = []
  for (const block of blocks) {
    const tokens = tokenize(block.text)
    if (tokens.length === 0) continue
    const counts = new Map()
    for (const token of tokens) counts.set(token, (counts.get(token) || 0) + 1)
    docs.push({ block, tokens, counts })
  }
  if (docs.length === 0) return []

  const documentFrequency = new Map()
  for (const doc of docs) {
    for (const token of doc.counts.keys()) {
      documentFrequency.set(token, (documentFrequency.get(token) || 0) + 1)
    }
  }
  const total = docs.length
  const averageLength = docs.reduce((sum, doc) => sum + doc.tokens.length, 0) / total
  const k1 = 1.2
  const b = 0.75

  const scored = []
  for (const doc of docs) {
    let score = 0
    for (const term of terms) {
      const frequency = doc.counts.get(term) || 0
      if (frequency === 0) continue
      const df = documentFrequency.get(term) || 0
      const idf = Math.log(1 + (total - df + 0.5) / (df + 0.5))
      const normalizer = frequency + k1 * (1 - b + b * (doc.tokens.length / averageLength))
      score += idf * ((frequency * (k1 + 1)) / normalizer)
    }
    if (score <= 0) continue
    if (doc.block.kind === 'caption') score *= 0.7
    scored.push({
      blockId: doc.block.id,
      page: doc.block.page,
      sectionId: doc.block.sectionId === undefined ? null : doc.block.sectionId,
      kind: doc.block.kind,
      score,
      snippet: snippetAround(doc.block.text, terms),
      text: doc.block.text,
    })
  }
  scored.sort((left, right) => right.score - left.score)
  return scored.slice(0, Math.max(1, Math.min(20, limit)))
}

/** A short window of text around the first matching term. */
function snippetAround(text, terms, width = 260) {
  const lower = text.toLowerCase()
  let index = -1
  for (const term of terms) {
    const found = lower.indexOf(term)
    if (found >= 0 && (index < 0 || found < index)) index = found
  }
  if (index < 0) return text.slice(0, width)
  const start = Math.max(0, index - Math.floor(width / 3))
  const end = Math.min(text.length, start + width)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < text.length ? '…' : ''
  return prefix + text.slice(start, end).trim() + suffix
}
