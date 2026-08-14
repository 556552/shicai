function boundedInteger(value, fallback, min, max) {
  const parsed = Math.floor(Number(value))
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback
}

export const GRAPH_ENGINE = `${process.env.RTS_GRAPH_ENGINE ?? 'sql'}`.trim().toLowerCase()
export const GRAPH_NEO4J_URI = `${process.env.NEO4J_URI ?? 'bolt://127.0.0.1:7687'}`.trim()
export const GRAPH_NEO4J_USER = `${process.env.NEO4J_USER ?? 'neo4j'}`.trim()
export const GRAPH_NEO4J_PASSWORD = `${process.env.NEO4J_PASSWORD ?? ''}`
export const GRAPH_NEO4J_DATABASE = `${process.env.NEO4J_DATABASE ?? 'neo4j'}`.trim()
export const GRAPH_SPACE = `${process.env.RTS_GRAPH_SPACE ?? 'random-token-studio'}`
  .trim()
  .slice(0, 120) || 'random-token-studio'
export const GRAPH_PROJECTION_POLL_MS = boundedInteger(
  process.env.RTS_GRAPH_PROJECTION_POLL_MS,
  3000,
  500,
  300_000,
)
export const GRAPH_PROJECTION_BATCH_SIZE = boundedInteger(
  process.env.RTS_GRAPH_PROJECTION_BATCH_SIZE,
  200,
  10,
  2000,
)
export const GRAPH_QUERY_MAX_NODES = boundedInteger(
  process.env.RTS_GRAPH_QUERY_MAX_NODES,
  160,
  10,
  1000,
)
export const GRAPH_QUERY_TIMEOUT_MS = boundedInteger(
  process.env.RTS_GRAPH_QUERY_TIMEOUT_MS,
  15_000,
  1000,
  120_000,
)

export function neo4jGraphEnabled() {
  return GRAPH_ENGINE === 'neo4j' && Boolean(GRAPH_NEO4J_URI && GRAPH_NEO4J_USER && GRAPH_NEO4J_PASSWORD)
}
