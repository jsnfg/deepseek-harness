import { describe, expect, it } from 'vitest'
import { DEFAULT_PRICING, parsePricingHtml } from '../src/pricing.ts'

/** A representative Docusaurus markdown-table rendering of the pricing page. */
const TABLE_HTML = `
<table>
  <thead>
    <tr>
      <th>模型</th>
      <th>上下文</th>
      <th>输入（缓存命中）</th>
      <th>输入（缓存未命中）</th>
      <th>输出</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td>deepseek-v4-flash</td>
      <td>384K</td>
      <td>¥0.05 / 1M tokens</td>
      <td>¥1.5 / 1M tokens</td>
      <td>¥4.5 / 1M tokens</td>
    </tr>
    <tr>
      <td>deepseek-v4-pro</td>
      <td>384K</td>
      <td>¥0.15 / 1M tokens</td>
      <td>¥4.5 / 1M tokens</td>
      <td>¥13.5 / 1M tokens</td>
    </tr>
  </tbody>
</table>
`

describe('parsePricingHtml', () => {
  it('extracts model rates from the zh-CN markdown-table rendering', () => {
    expect(parsePricingHtml(TABLE_HTML)).toEqual([
      { model: 'deepseek-v4-flash', inputCacheHit: 0.05, inputCacheMiss: 1.5, output: 4.5 },
      { model: 'deepseek-v4-pro', inputCacheHit: 0.15, inputCacheMiss: 4.5, output: 13.5 },
    ])
  })

  it('parses the English header keywords too', () => {
    const html = `<table><thead><tr><th>Model</th><th>Input (Cache Hit)</th><th>Input (Cache Miss)</th><th>Output</th></tr></thead>
      <tbody><tr><td>deepseek-chat</td><td>¥0.5 / 1M tokens</td><td>¥2 / 1M tokens</td><td>¥8 / 1M tokens</td></tr></tbody></table>`
    expect(parsePricingHtml(html)).toEqual([
      { model: 'deepseek-chat', inputCacheHit: 0.5, inputCacheMiss: 2, output: 8 },
    ])
  })

  it('returns an empty list when the page has no recognizable pricing table', () => {
    expect(parsePricingHtml('<html><body><p>no tables</p></body></html>')).toEqual([])
  })

  it('skips a row whose cells lack three prices', () => {
    const html = `<table><thead><tr><th>模型</th><th>输出</th><th>输入（缓存命中）</th><th>输入（缓存未命中）</th></tr></thead>
      <tbody><tr><td>deepseek-chat</td><td>¥8</td><td>¥0.5</td><td>missing</td></tr></tbody></table>`
    expect(parsePricingHtml(html)).toEqual([])
  })
})

describe('DEFAULT_PRICING', () => {
  it('covers every model the llm-deepseek provider ships', () => {
    const models = DEFAULT_PRICING.map(model => model.model)
    expect(models).toContain('deepseek-v4-flash')
    expect(models).toContain('deepseek-v4-pro')
  })

  it('keeps every rate non-negative and every model id unique', () => {
    const seen = new Set<string>()
    for (const model of DEFAULT_PRICING) {
      expect(seen.has(model.model)).toBe(false)
      seen.add(model.model)
      expect(model.inputCacheHit).toBeGreaterThanOrEqual(0)
      expect(model.inputCacheMiss).toBeGreaterThanOrEqual(0)
      expect(model.output).toBeGreaterThanOrEqual(0)
    }
  })
})
