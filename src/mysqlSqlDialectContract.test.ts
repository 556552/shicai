import { describe, expect, it } from 'vitest'
import packageJsonSource from '../package.json?raw'
import dialectCheck from '../scripts/check-mysql-sql-dialect.mjs?raw'
import opsValidate from '../scripts/validate-ops.sh?raw'
import composeFile from '../docker-compose.yml?raw'

describe('production SQL stays on MySQL 8', () => {
  it('runs the dialect gate in build, ops validate, and deploy preflight', () => {
    expect(packageJsonSource).toContain('"check:mysql-sql": "node scripts/check-mysql-sql-dialect.mjs"')
    expect(packageJsonSource).toContain('npm run check:mysql-sql')
    expect(packageJsonSource).toContain('check:perf-guardrails && npm run check:mysql-sql &&')
    expect(opsValidate).toContain('npm run check:mysql-sql')
  })

  it('rejects unquoted MySQL reserved aliases that SQLite tests would accept', () => {
    expect(dialectCheck).toContain("'cursor'")
    expect(dialectCheck).toContain('AS cursor')
    expect(dialectCheck).toContain('load_feedback_state')
    expect(dialectCheck).toContain('server/db/sqlite.mjs')
    expect(dialectCheck).toContain('CAST(expr AS type)')
  })

  it('keeps cloud compose on MySQL and does not offer a SQLite driver', () => {
    expect(composeFile).toContain('DB_DRIVER: mysql')
    expect(composeFile).not.toContain('DB_DRIVER: sqlite')
  })
})
