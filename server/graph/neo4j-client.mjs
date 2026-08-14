import {
  GRAPH_NEO4J_DATABASE,
  GRAPH_NEO4J_PASSWORD,
  GRAPH_NEO4J_URI,
  GRAPH_NEO4J_USER,
  GRAPH_QUERY_TIMEOUT_MS,
  neo4jGraphEnabled,
} from './config.mjs'

let driverPromise = null

async function graphDriver() {
  if (!neo4jGraphEnabled()) throw new Error('Neo4j 图引擎未启用或连接信息不完整')
  if (!driverPromise) {
    driverPromise = import('neo4j-driver').then(({ default: neo4j }) =>
      neo4j.driver(
        GRAPH_NEO4J_URI,
        neo4j.auth.basic(GRAPH_NEO4J_USER, GRAPH_NEO4J_PASSWORD),
        {
          disableLosslessIntegers: true,
          connectionAcquisitionTimeout: GRAPH_QUERY_TIMEOUT_MS,
          connectionTimeout: GRAPH_QUERY_TIMEOUT_MS,
        },
      ))
  }
  return driverPromise
}

export async function executeGraphQuery(query, parameters = {}, options = {}) {
  const driver = await graphDriver()
  return driver.executeQuery(query, parameters, {
    database: GRAPH_NEO4J_DATABASE,
    routing: options.routing ?? 'WRITE',
    transactionConfig: { timeout: options.timeout ?? GRAPH_QUERY_TIMEOUT_MS },
  })
}

export async function verifyGraphConnectivity() {
  const driver = await graphDriver()
  await driver.verifyConnectivity({ database: GRAPH_NEO4J_DATABASE })
  return true
}

export async function closeGraphDriver() {
  if (!driverPromise) return
  const driver = await driverPromise
  driverPromise = null
  await driver.close()
}
