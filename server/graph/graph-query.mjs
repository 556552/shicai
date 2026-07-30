import { GRAPH_QUERY_MAX_NODES, GRAPH_SPACE, neo4jGraphEnabled } from './config.mjs'
import { executeGraphQuery } from './neo4j-client.mjs'

function graphRecordValue(record, key) {
  return record.get(key)
}

export async function loadNeo4jNeighborhood(itemId, depth = 2, limit = GRAPH_QUERY_MAX_NODES) {
  if (!neo4jGraphEnabled()) return null
  const safeDepth = Math.max(1, Math.min(3, Math.floor(Number(depth) || 2)))
  const safeLimit = Math.max(10, Math.min(GRAPH_QUERY_MAX_NODES, Math.floor(Number(limit) || GRAPH_QUERY_MAX_NODES)))
  const result = await executeGraphQuery(
    `MATCH p=(root:RTSMaterial {space: $space, itemId: $itemId})-[:RTS_LINK*1..${safeDepth}]-(other:RTSMaterial)
     WITH p LIMIT $limit
     UNWIND relationships(p) AS edge
     RETURN DISTINCT startNode(edge).itemId AS sourceItemId,
       endNode(edge).itemId AS targetItemId,
       edge.relationId AS relationId`,
    { space: GRAPH_SPACE, itemId: Number(itemId), limit: safeLimit },
    { routing: 'READ' },
  )
  return result.records.map((record) => ({
    sourceItemId: Number(graphRecordValue(record, 'sourceItemId')),
    targetItemId: Number(graphRecordValue(record, 'targetItemId')),
    relationId: Number(graphRecordValue(record, 'relationId')),
  }))
}

export async function findNeo4jMaterialPath(sourceItemId, targetItemId, maxDepth = 6) {
  if (!neo4jGraphEnabled()) return null
  const safeDepth = Math.max(1, Math.min(8, Math.floor(Number(maxDepth) || 6)))
  const result = await executeGraphQuery(
    `MATCH (source:RTSMaterial {space: $space, itemId: $sourceItemId}),
       (target:RTSMaterial {space: $space, itemId: $targetItemId})
     MATCH path=shortestPath((source)-[:RTS_LINK*..${safeDepth}]-(target))
     RETURN [node IN nodes(path) | node.itemId] AS itemIds,
       [edge IN relationships(path) | edge.relationId] AS relationIds
     LIMIT 1`,
    { space: GRAPH_SPACE, sourceItemId: Number(sourceItemId), targetItemId: Number(targetItemId) },
    { routing: 'READ' },
  )
  const record = result.records[0]
  if (!record) return { itemIds: [], relationIds: [] }
  return {
    itemIds: graphRecordValue(record, 'itemIds').map(Number),
    relationIds: graphRecordValue(record, 'relationIds').map(Number),
  }
}
