import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DatabaseMetricsReport } from './DatabaseMetricsReport'
import type { DatabaseMetricsReport as DatabaseReport } from './analyticsTypes'

const summary = {
  sampleCount: 2, acquireP95Ms: 12, queryCountP95: 5, queryP95Ms: 80,
  acquireErrorCount: 1, acquireTimeoutCount: 1, queryErrorCount: 0, queryTimeoutCount: 0,
}
const report: DatabaseReport = {
  ...summary,
  byCommand: [{ ...summary, command: 'load_app_data' }],
  slowRequests: [{ requestId: 'request-001', command: 'load_app_data', durationMs: 60,
    acquireMs: 12, queryCount: 5, queryMs: 80, outcome: 'error', time: '2026-11-01T08:00:00.000Z' }],
}

describe('database request diagnostics', () => {
  it('keeps an old server response distinct from measured zero latency', () => {
    const html = renderToStaticMarkup(createElement(DatabaseMetricsReport, {}))
    expect(html).toContain('尚无数据库采样')
    expect(html).not.toContain('0 ms')
  })

  it('shows sampling scope, cumulative timings and request correlation without hiding them in the product grid', () => {
    const html = renderToStaticMarkup(createElement(DatabaseMetricsReport, { report }))
    expect(html).toContain('2 个标准命令 API 采样记录')
    expect(html).toContain('并行时可能超过请求耗时')
    expect(html).toContain('连接获取 P95')
    expect(html).toContain('80 ms')
    expect(html).toContain('request-001')
    expect(html).toContain('load_app_data')
    expect(html).toContain('失败')
    expect(html).toContain('最多 10 条')
  })
})