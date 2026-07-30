import { convertCodeRepository } from '../runtime/source-conversion-service.mjs'

export function createSourcesRepository(ctx) {
  void ctx
  return {
    async snapshot_code_repository(payload) {
      return convertCodeRepository(payload)
    },
  }
}
