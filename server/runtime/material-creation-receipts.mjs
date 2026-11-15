import { mutationRequestAlreadyApplied, mutationRequestHash, normalizeClientRequestId } from './idempotency.mjs'
import { loadMaterialBatchReceipt, saveMaterialBatchReceipt } from './material-batch-receipts.mjs'
import { httpError } from '../utils/errors.mjs'

/** 由调用方的创建事务保护；创建 ID 与请求回执同提交，不依赖后续目录刷新成功。 */
export async function withMaterialCreationReceipt(conn, commandName, clientRequestId, payload, create) {
  const requestId = normalizeClientRequestId(clientRequestId)
  if (!requestId) return create()
  const requestHash = mutationRequestHash({ commandName, ...payload })
  const applied = await mutationRequestAlreadyApplied(conn, { requestId, commandName, requestHash })
  const receipt = await loadMaterialBatchReceipt(conn, requestId, requestHash)
  if (receipt) return receipt.id
  // 不能在缺失历史回执时猜测同名对象或重复创建。
  if (applied) throw httpError('创建回执已不可用，请刷新目录后确认创建结果', 503)
  const id = await create()
  await saveMaterialBatchReceipt(conn, requestId, requestHash, { id })
  return id
}

/** 创建已提交后的刷新异常不能伪装成未受理的 4xx，客户端须保留原请求继续确认。 */
export async function loadCreatedMaterialAppData(load) {
  try { return await load() }
  catch (cause) {
    const error = httpError('创建已完成，目录刷新暂时不可用，请重试确认', 503)
    error.cause = cause
    throw error
  }
}

/** 修改也重放首次结果，避免超时重试覆盖另一设备随后完成的修改。 */
export async function withMaterialCommandReceipt(conn, commandName, clientRequestId, payload, mutate) {
  const requestId = normalizeClientRequestId(clientRequestId)
  if (!requestId) return mutate()
  const requestHash = mutationRequestHash({ commandName, ...payload })
  const applied = await mutationRequestAlreadyApplied(conn, { requestId, commandName, requestHash })
  const receipt = await loadMaterialBatchReceipt(conn, requestId, requestHash)
  if (receipt) return receipt
  if (applied) throw httpError('操作回执已不可用，请刷新后确认结果', 503)
  const result = await mutate()
  await saveMaterialBatchReceipt(conn, requestId, requestHash, result)
  return result
}