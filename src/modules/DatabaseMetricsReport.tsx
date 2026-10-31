import type { DatabaseMetricsReport as DatabaseReport } from './analyticsTypes'

const numbers = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 })
const number = (value: number | null) => value === null ? '暂无' : numbers.format(value)
const milliseconds = (value: number | null) => value === null ? '暂无' : `${number(value)} ms`

// 沿用报表样式，完整展示采样口径；请求 ID 可与访问日志关联，不展示 SQL 或业务内容。
export function DatabaseMetricsReport({ report }: { report?: DatabaseReport }) {
  return (
    <section className="analytics-report-section" aria-label="数据库请求采样">
      <div className="analytics-report-section-head"><strong>数据库请求采样</strong></div>
      {!report?.sampleCount ? (
        <div className="analytics-empty-rows">尚无数据库采样；历史请求和未采样请求不计为零耗时。</div>
      ) : (
        <>
          <small className="analytics-privacy-managed">
            {number(report.sampleCount)} 个标准命令 API 采样记录，仅代表样本，不推算请求总量。上传、下载等专用接口请按请求 ID 查访问日志。获取耗时包含连接排队与建立；SQL 含事务控制，耗时按操作累计，并行时可能超过请求耗时。
          </small>
          <div className="analytics-inline-metrics">
            <span><small>连接获取 P95</small><strong>{milliseconds(report.acquireP95Ms)}</strong></span>
            <span><small>SQL 次数 P95</small><strong>{number(report.queryCountP95)}</strong></span>
            <span><small>SQL 累计耗时 P95</small><strong>{milliseconds(report.queryP95Ms)}</strong></span>
          </div>
          <small className="analytics-privacy-managed">
            连接错误 {number(report.acquireErrorCount)} 次（含超时 {number(report.acquireTimeoutCount)} 次）；SQL 错误 {number(report.queryErrorCount)} 次（含超时 {number(report.queryTimeoutCount)} 次）。
          </small>
          <div className="analytics-rank-list" aria-label="数据库命令热点">
            {report.byCommand.map((row) => (
              <div className="analytics-rank-row" key={row.command}>
                <span className="analytics-rank-main"><span>
                  <strong>{row.command}</strong>
                  <small title={`连接获取 P95 ${milliseconds(row.acquireP95Ms)} · SQL 累计 P95 ${milliseconds(row.queryP95Ms)}`}>
                    获取 P95 {milliseconds(row.acquireP95Ms)} · SQL P95 {milliseconds(row.queryP95Ms)}
                  </small>
                  <small>SQL 次数 P95 {number(row.queryCountP95)}</small>
                </span></span>
                <span className="analytics-rank-value">{number(row.sampleCount)} 个样本</span>
              </div>
            ))}
          </div>
          <details>
            <summary>查看采样中最慢的请求（最多 10 条）</summary>
            <div className="analytics-rank-list">
              {report.slowRequests.map((row, index) => (
                <div className="analytics-rank-row" key={`${row.requestId}-${index}`}>
                  <span className="analytics-rank-main"><span>
                    <strong title={row.command}>{row.command} · {row.outcome === 'error' ? '失败' : '成功'}</strong>
                    <small title={row.requestId}>请求 ID：{row.requestId}</small>
                    <small title={row.time}>{row.time}</small>
                    <small title={`获取 ${milliseconds(row.acquireMs)} · ${number(row.queryCount)} 次 SQL · SQL 累计 ${milliseconds(row.queryMs)}`}>
                      获取 {milliseconds(row.acquireMs)} · {number(row.queryCount)} 次 SQL · 累计 {milliseconds(row.queryMs)}
                    </small>
                  </span></span>
                  <span className="analytics-rank-value">{milliseconds(row.durationMs)}</span>
                </div>
              ))}
            </div>
          </details>
        </>
      )}
    </section>
  )
}