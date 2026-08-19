/**
 * Live DeepSeek pricing retrieval plus the fallback table used when the docs
 * page cannot be reached or parsed. Prices are ¥ per 1M tokens.
 * @module @deepseek-ai/dsh-usage-billing/pricing
 */

import type { ModelPricing } from './types.ts'

/** The DeepSeek pricing page this package fetches for live rates. */
export const PRICING_URL = 'https://api-docs.deepseek.com/zh-cn/quick_start/pricing/'

/**
 * Fallback rates, published by DeepSeek for the models the `llm-deepseek`
 * provider ships. These are authoritative only when the live fetch fails;
 * the dashboard surfaces which source produced the applied rates.
 */
export const DEFAULT_PRICING: readonly ModelPricing[] = [
  { model: 'deepseek-v4-flash', inputCacheHit: 0.05, inputCacheMiss: 1.5, output: 4.5 },
  { model: 'deepseek-v4-pro', inputCacheHit: 0.15, inputCacheMiss: 4.5, output: 13.5 },
  { model: 'deepseek-chat', inputCacheHit: 0.5, inputCacheMiss: 2, output: 8 },
  { model: 'deepseek-reasoner', inputCacheHit: 1, inputCacheMiss: 4, output: 16 },
]

/** The default request timeout for one pricing fetch. */
const FETCH_TIMEOUT_MS = 15_000

/**
 * Retrieve the DeepSeek pricing page and extract model rates from its HTML.
 * A non-2xx response, a network failure, or a page that yields no models all
 * reject; callers fall back to {@link DEFAULT_PRICING}.
 * @param url - pricing page URL.
 * @param signal - optional cancellation signal.
 * @returns parsed model rates.
 */
export async function fetchPricing(url: string, signal?: AbortSignal): Promise<ModelPricing[]> {
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS)
  const combined = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
  const response = await fetch(url, { signal: combined, redirect: 'follow' })
  if (!response.ok) {
    throw new Error(`usage-billing: pricing fetch failed with HTTP ${response.status}`)
  }
  const html = await response.text()
  const models = parsePricingHtml(html)
  if (models.length === 0) {
    throw new Error('usage-billing: pricing page yielded no model rows')
  }
  return models
}

/** Strip HTML tags and decode the few entities the pricing cells use. */
function textOf(cell: string): string {
  return cell
    .replace(/<[^>]*>/g, '')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
    .trim()
}

/** Read the first non-negative decimal from a cell such as `¥0.5 / 1M tokens`. */
function priceOf(cell: string): number | undefined {
  const match = /\d+(?:\.\d+)?/.exec(cell)
  if (match === null) return undefined
  const value = Number(match[0])
  return Number.isFinite(value) && value >= 0 ? value : undefined
}

/** Whether a cell names a model rather than a context size or a price. */
function isModelCell(cell: string): boolean {
  return /deepseek/i.test(cell) || /^[a-z][a-z0-9.-]*$/i.test(cell)
}

/**
 * One table's column mapping, derived from its header row. Column indexes are
 * matched by keyword; `input` is the fallback for a header column that is
 * neither hit, miss, nor output.
 */
interface ColumnMap {
  hit: number
  miss: number
  output: number
}

/** Classify one header cell into a pricing column role. */
function columnRole(cell: string): 'hit' | 'miss' | 'output' | 'input' | null {
  if (/未命中|miss/i.test(cell)) return 'miss'
  if (/命中|hit/i.test(cell)) return 'hit'
  if (/输出|output/i.test(cell)) return 'output'
  if (/输入|input/i.test(cell)) return 'input'
  return null
}

/** Derive hit/miss/output column indexes from a header row. */
function mapColumns(cells: readonly string[]): ColumnMap | undefined {
  let hit = -1
  let miss = -1
  let output = -1
  let input = -1
  cells.forEach((cell, index) => {
    const role = columnRole(cell)
    if (role === 'hit' && hit === -1) hit = index
    else if (role === 'miss' && miss === -1) miss = index
    else if (role === 'output' && output === -1) output = index
    else if (role === 'input' && input === -1) input = index
  })
  if (output === -1 || (hit === -1 && miss === -1)) return undefined
  return { hit, miss: miss === -1 ? input : miss, output }
}

/** Extract the ordered `<tr>` rows and their text cells from a `<table>`. */
function rowsOf(table: string): string[][] {
  const rows: string[][] = []
  for (const match of table.matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
    const cells: string[] = []
    for (const cell of match[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)) {
      cells.push(textOf(cell[1] ?? ''))
    }
    if (cells.length > 0) rows.push(cells)
  }
  return rows
}

/**
 * Extract model rates from a DeepSeek pricing page. Handles the common
 * markdown-table shape (one header row naming the hit/miss/output columns
 * followed by one data row per model). Returns an empty list when no table
 * carries both a recognizable model id and three prices.
 * @param html - pricing page source.
 * @returns parsed model rates, in page order.
 */
export function parsePricingHtml(html: string): ModelPricing[] {
  const models: ModelPricing[] = []
  for (const table of html.matchAll(/<table[\s\S]*?<\/table>/gi)) {
    const rows = rowsOf(table[0])
    if (rows.length < 2) continue
    const header = rows[0]
    if (header === undefined) continue
    const columns = mapColumns(header)
    if (columns === undefined) continue
    for (const cells of rows.slice(1)) {
      const modelIndex = cells.findIndex((cell, index) =>
        index !== columns.hit && index !== columns.miss && index !== columns.output && isModelCell(cell))
      if (modelIndex === -1) continue
      const model = cells[modelIndex]
      if (model === undefined) continue
      const hit = priceOf(cells[columns.hit] ?? '')
      const miss = priceOf(cells[columns.miss] ?? '')
      const output = priceOf(cells[columns.output] ?? '')
      if (hit === undefined || miss === undefined || output === undefined) continue
      models.push({ model: model.toLocaleLowerCase(), inputCacheHit: hit, inputCacheMiss: miss, output })
    }
  }
  return models
}
