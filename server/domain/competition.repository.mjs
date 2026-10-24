import { createHash } from 'node:crypto'
import { generateCompetition, normalizeCompetitionInput } from '../../shared/competition.mjs'
import { COMPETITION_REPORT_MAX_BYTES, competitionRunFromRow } from '../runtime/competition-backup.mjs'
import { createCompetitionRoundOperations } from '../runtime/competition-rounds.mjs'
import { createCompetitionTrendReader } from '../runtime/competition-trends.mjs'
import { insertCompetitionTrend, prepareCompetitionTrend } from '../runtime/competition-trend-storage.mjs'

const RUN_COLUMNS = 'id, request_id, request_hash, report_json, created_at_ms, deleted_at_ms'

async function loadRequest(conn, requestId, hash) {
  const [rows] = await conn.execute(`SELECT ${RUN_COLUMNS} FROM competition_runs WHERE request_id = ? LIMIT 1`, [requestId])
  const row = rows[0]
  if (!row) return null
  if (row.request_hash !== hash) throw new Error('同一请求标识不能用于不同的模拟成绩或配置')
  if (row.deleted_at_ms !== null) throw new Error('该模拟记录已删除，请使用新的请求标识')
  return competitionRunFromRow(row)
}

export function createCompetitionRepository(ctx) {
  const withReadConn = ctx.withConfiguredReadConn ?? ctx.withConfiguredConn
  const rounds = createCompetitionRoundOperations(ctx)
  const loadTrend = createCompetitionTrendReader(ctx)
  return {
    async load_competition_trend(payload) {
      return loadTrend(payload)
    },
    async advance_competition_round(payload) {
      return rounds.advance(payload)
    },

    async compare_competition_run(payload) {
      return rounds.compare(payload)
    },

    async load_competition_cohort(payload) {
      return rounds.load(payload)
    },

    async create_competition_run(payload) {
      const requestId = `${payload.requestId ?? ''}`.trim()
      if (!requestId || requestId.length > 120) throw new Error('模拟请求标识必须为 1-120 个字符')
      const input = normalizeCompetitionInput({ ...payload.input, seed: payload.input?.seed ?? `competition:${requestId}` })
      const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex')
      const previous = await withReadConn((conn) => loadRequest(conn, requestId, hash))
      if (previous) return previous
      // 中文注释：数值计算在数据库连接租约外完成，避免大榜生成阻塞其他读写。
      const report = generateCompetition(input)
      const reportJson = JSON.stringify(report)
      if (Buffer.byteLength(reportJson, 'utf8') > COMPETITION_REPORT_MAX_BYTES) throw new Error('模拟结果超过保存容量，请减少分部或个人资料配置')
      const createdAtMs = Date.now()
      const trend = prepareCompetitionTrend(report)
      return ctx.withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          const [result] = await conn.execute(
            `INSERT INTO competition_runs
             (request_id, request_hash, title, population_size, user_total, max_total, user_rank,
              is_exact, report_json, created_at_ms)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [requestId, hash, input.title, report.populationSize, report.userTotal, report.maxTotal,
              report.userRank, report.exact ? 1 : 0, reportJson, createdAtMs],
          )
          await insertCompetitionTrend(conn, result.insertId, trend)
          await conn.commit()
          return competitionRunFromRow({ id: result.insertId, created_at_ms: createdAtMs, report_json: reportJson })
        } catch (error) {
          await conn.rollback()
          if (error?.code !== 'ER_DUP_ENTRY') throw error
          // 同时到达的相同请求由唯一键仲裁；不同输入必须拒绝，不能覆盖旧快照。
          const existing = await loadRequest(conn, requestId, hash)
          if (!existing) throw error
          return existing
        }
      })
    },

    async list_competition_runs(payload = {}) {
      const limit = Number(payload.limit ?? 20)
      const beforeId = payload.beforeId == null ? null : Number(payload.beforeId)
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error('模拟历史分页数量必须为 1-50')
      if (beforeId !== null && (!Number.isSafeInteger(beforeId) || beforeId < 1)) throw new Error('模拟历史游标不正确')
      return withReadConn(async (conn) => {
        const [rows] = await conn.execute(
          `SELECT id, title, population_size, user_total, max_total, user_rank, is_exact, created_at_ms
           FROM competition_runs WHERE deleted_at_ms IS NULL${beforeId === null ? '' : ' AND id < ?'}
           ORDER BY id DESC LIMIT ?`,
          beforeId === null ? [limit + 1] : [beforeId, limit + 1],
        )
        return {
          hasMore: rows.length > limit,
          items: rows.slice(0, limit).map((row) => ({
            id: Number(row.id), title: row.title, createdAt: new Date(Number(row.created_at_ms)).toISOString(),
            populationSize: Number(row.population_size), userTotal: Number(row.user_total),
            maxTotal: Number(row.max_total), userRank: Number(row.user_rank), exact: Number(row.is_exact) !== 0,
          })),
        }
      })
    },

    async get_competition_run(payload) {
      const id = Number(payload.id)
      if (!Number.isSafeInteger(id) || id < 1) throw new Error('模拟记录 ID 不正确')
      return withReadConn(async (conn) => {
        const [rows] = await conn.execute(`SELECT ${RUN_COLUMNS} FROM competition_runs WHERE id = ? AND deleted_at_ms IS NULL LIMIT 1`, [id])
        if (!rows[0]) throw new Error('模拟记录不存在或已删除')
        return competitionRunFromRow(rows[0])
      })
    },

    async delete_competition_run(payload) {
      const id = Number(payload.id)
      if (!Number.isSafeInteger(id) || id < 1) throw new Error('模拟记录 ID 不正确')
      return ctx.withConfiguredConn(async (conn) => {
        await conn.beginTransaction()
        try {
          // 保留请求收据；删除当前轮时关闭推进指针，不能悄悄退回上一轮。
          const [result] = await conn.execute(`UPDATE competition_runs SET deleted_at_ms = ?, report_json = '{}',
            title = '', population_size = 0, user_total = 0, max_total = 0, user_rank = 0, is_exact = 0
            WHERE id = ? AND deleted_at_ms IS NULL`, [Date.now(), id])
          if (Number(result.affectedRows)) await conn.execute('UPDATE competition_cohorts SET latest_run_id = NULL, revision = revision + 1 WHERE latest_run_id = ?', [id])
          if (Number(result.affectedRows)) await conn.execute('DELETE FROM competition_trend_runs WHERE run_id = ?', [id])
          await conn.commit()
          return { deleted: Number(result.affectedRows) > 0 }
        } catch (error) {
          await conn.rollback()
          throw error
        }
      })
    },
  }
}