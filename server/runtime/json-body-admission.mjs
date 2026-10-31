import { httpError } from '../utils/errors.mjs'
import { readNumberEnv } from '../utils/numbers.mjs'
import { MAX_JSON_BODY_BYTES } from './config.mjs'

/** 共享预算持续到响应结束，包含已解析但仍排队等待业务处理的请求。 */
export function createJsonBodyAdmission({ maxRequests, maxBytes }) {
  let requests = 0
  let bytes = 0
  return {
    reserve(initialBytes = 0) {
      if (requests >= maxRequests || bytes + initialBytes > maxBytes) throw httpError('请求正文处理繁忙，请稍后重试', 503)
      requests += 1
      bytes += initialBytes
      let reserved = initialBytes
      let released = false
      return {
        grow(received) {
          if (released || received <= reserved) return
          if (bytes + received - reserved > maxBytes) throw httpError('请求正文处理繁忙，请稍后重试', 503)
          bytes += received - reserved
          reserved = received
        },
        release() { if (!released) { released = true; requests -= 1; bytes -= reserved } },
      }
    },
    get usage() { return { requests, bytes } },
  }
}

export const jsonBodyAdmission = createJsonBodyAdmission({
  maxRequests: readNumberEnv('HTTP_JSON_MAX_INFLIGHT_REQUESTS', 16, { integer: true, min: 1, max: 1000 }),
  maxBytes: readNumberEnv('HTTP_JSON_MAX_INFLIGHT_BYTES', MAX_JSON_BODY_BYTES * 4, { integer: true, min: 1024 * 1024 }),
})