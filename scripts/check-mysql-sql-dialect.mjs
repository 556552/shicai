import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/*
 * 生产 SQL 按 MySQL 8 校验。
 *
 * load_feedback_state 曾把增量水位起名叫 AS cursor。SQLite 内存单测能过，
 * 生产 MySQL 把 CURSOR 当保留字，进应用直接 500。
 *
 * 本检查只扫会在 MySQL 上执行的服务端源码，不扫 SQLite 翻译层和 *.test.mjs。
 * 桌面既有 SQLite 路径继续维护，但新查询不得再写「只在 SQLite 能过」的方言。
 */

const ROOT = process.cwd()
const SKIP_FILES = new Set([
  'server/db/sqlite.mjs',
  'server/runtime/sqlite-worker.mjs',
])

// 已冻结迁移里的历史别名：改它会破坏 implementationHash。MySQL 实际走 compatibilityUp。
const FROZEN_RESERVED_ALIASES = new Set([
  'server/runtime/schema.mjs:row_number',
])

// CAST(expr AS type) 的 type 不是列别名。
const CAST_TYPES = new Set([
  'binary', 'char', 'date', 'datetime', 'decimal', 'double', 'float', 'int',
  'integer', 'json', 'nchar', 'real', 'signed', 'time', 'unsigned', 'year',
])

// MySQL 8 保留字（不能当未加反引号的标识符）。来源：
// https://dev.mysql.com/doc/refman/8.0/en/keywords.html
const MYSQL_RESERVED = new Set([
  'accessible', 'add', 'all', 'alter', 'analyze', 'and', 'as', 'asc', 'asensitive',
  'before', 'between', 'bigint', 'binary', 'blob', 'both', 'by',
  'call', 'cascade', 'case', 'change', 'char', 'character', 'check', 'collate',
  'column', 'condition', 'constraint', 'continue', 'convert', 'create', 'cross',
  'cube', 'cume_dist', 'current_date', 'current_time', 'current_timestamp',
  'current_user', 'cursor',
  'database', 'databases', 'day_hour', 'day_microsecond', 'day_minute', 'day_second',
  'dec', 'decimal', 'declare', 'default', 'delayed', 'delete', 'dense_rank', 'desc',
  'describe', 'deterministic', 'distinct', 'distinctrow', 'div', 'double', 'drop', 'dual',
  'each', 'else', 'elseif', 'empty', 'enclosed', 'escaped', 'except', 'exists', 'exit',
  'explain',
  'false', 'fetch', 'first_value', 'float', 'float4', 'float8', 'for', 'force',
  'foreign', 'from', 'fulltext', 'function',
  'generated', 'get', 'grant', 'group', 'grouping', 'groups',
  'having', 'high_priority', 'hour_microsecond', 'hour_minute', 'hour_second',
  'if', 'ignore', 'in', 'index', 'infile', 'inner', 'inout', 'insensitive', 'insert',
  'int', 'int1', 'int2', 'int3', 'int4', 'int8', 'integer', 'intersect', 'interval',
  'into', 'io_after_gtids', 'io_before_gtids', 'is', 'iterate',
  'join', 'json_table',
  'key', 'keys', 'kill',
  'lag', 'last_value', 'lateral', 'lead', 'leading', 'leave', 'left', 'like', 'limit',
  'linear', 'lines', 'load', 'localtime', 'localtimestamp', 'lock', 'long', 'longblob',
  'longtext', 'loop', 'low_priority',
  'master_bind', 'master_ssl_verify_server_cert', 'match', 'maxvalue', 'mediumblob',
  'mediumint', 'mediumtext', 'middleint', 'minute_microsecond', 'minute_second', 'mod',
  'modifies',
  'natural', 'not', 'no_write_to_binlog', 'nth_value', 'ntile', 'null', 'numeric',
  'of', 'on', 'optimize', 'optimizer_costs', 'option', 'optionally', 'or', 'order',
  'out', 'outer', 'outfile', 'over',
  'partition', 'percent_rank', 'precision', 'primary', 'procedure', 'purge',
  'range', 'rank', 'read', 'reads', 'read_write', 'real', 'recursive', 'references',
  'regexp', 'release', 'rename', 'repeat', 'replace', 'require', 'resignal', 'restrict',
  'return', 'revoke', 'right', 'rlike', 'row', 'rows', 'row_number',
  'schema', 'schemas', 'second_microsecond', 'select', 'sensitive', 'separator', 'set',
  'show', 'signal', 'smallint', 'spatial', 'specific', 'sql', 'sqlexception', 'sqlstate',
  'sqlwarning', 'sql_big_result', 'sql_calc_found_rows', 'sql_small_result', 'ssl',
  'starting', 'stored', 'straight_join', 'system',
  'table', 'terminated', 'then', 'tinyblob', 'tinyint', 'tinytext', 'to', 'trailing',
  'trigger', 'true',
  'undo', 'union', 'unique', 'unlock', 'unsigned', 'update', 'usage', 'use', 'using',
  'utc_date', 'utc_time', 'utc_timestamp',
  'values', 'varbinary', 'varchar', 'varcharacter', 'varying', 'virtual',
  'when', 'where', 'while', 'window', 'with', 'write',
  'xor',
  'year_month',
  'zerofill',
])

const ALIAS_PATTERN = /\bAS\s+(?!`)([A-Za-z_][A-Za-z0-9_]*)\b/gi

function listFiles(dir, results = []) {
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const relativePath = `${dir}/${entry.name}`
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      listFiles(relativePath, results)
      continue
    }
    if (!entry.name.endsWith('.mjs') || entry.name.endsWith('.test.mjs')) continue
    if (SKIP_FILES.has(relativePath)) continue
    results.push(relativePath)
  }
  return results
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
}

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length
}

function isCastTypeAlias(source, index, alias) {
  if (!CAST_TYPES.has(alias)) return false
  const before = source.slice(Math.max(0, index - 240), index)
  return /\bCAST\s*\(\s*[\s\S]*$/i.test(before)
}

function findReservedAliases(source, file = '') {
  const hits = []
  for (const match of source.matchAll(ALIAS_PATTERN)) {
    const alias = match[1].toLowerCase()
    if (!MYSQL_RESERVED.has(alias)) continue
    if (isCastTypeAlias(source, match.index, alias)) continue
    if (file && FROZEN_RESERVED_ALIASES.has(`${file}:${alias}`)) continue
    hits.push({ alias: match[1], index: match.index })
  }
  return hits
}

function assertSelfCheck() {
  const cursorHits = findReservedAliases('SELECT COALESCE(MAX(id), 0) AS cursor FROM feedback_events')
  if (cursorHits.length !== 1 || cursorHits[0].alias !== 'cursor') {
    throw new Error('mysql dialect self-check failed: AS cursor must be rejected')
  }
  const safeHits = findReservedAliases('SELECT COALESCE(MAX(id), 0) AS event_cursor FROM feedback_events')
  if (safeHits.length !== 0) {
    throw new Error('mysql dialect self-check failed: AS event_cursor must be allowed')
  }
  const castHits = findReservedAliases("CAST(s.id AS CHAR) LIKE ? ESCAPE '\\\\'")
  if (castHits.length !== 0) {
    throw new Error('mysql dialect self-check failed: CAST(... AS CHAR) must be allowed')
  }
}

assertSelfCheck()

const failures = []
for (const file of listFiles('server')) {
  const uncommented = stripComments(readFileSync(join(ROOT, file), 'utf8'))
  for (const hit of findReservedAliases(uncommented, file)) {
    failures.push(
      `[mysql-reserved-alias] ${file}:${lineOf(uncommented, hit.index)} AS ${hit.alias}`
      + ' 在 MySQL 8 是保留字。SQLite 单测罩不住这类问题；请换别名或加反引号。',
    )
  }
}

if (failures.length) {
  console.error('MySQL SQL dialect check failed.')
  for (const failure of failures) console.error(`- ${failure}`)
  process.exit(1)
}

console.log('MySQL SQL dialect check passed.')
