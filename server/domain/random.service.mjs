import { createRandomRepository } from './random.repository.mjs'

export function createRandomService(ctx) {
  const repository = createRandomRepository(ctx)

  return {
    async generate_random_selection(payload, req) {
      return repository.generate_random_selection(payload, req)
    },

    async load_random_stats(payload, req) {
      return repository.load_random_stats(payload, req)
    },

    async clear_random_stats(payload, req) {
      return repository.clear_random_stats(payload, req)
    },
  }
}
