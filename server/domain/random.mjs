import { createRandomService } from './random.service.mjs'

export function createRandomCommands(ctx) {
  const service = createRandomService(ctx)

  return {
    async generate_random_selection(payload, req) {
      return service.generate_random_selection(payload, req)
    },

    async load_random_stats(payload, req) {
      return service.load_random_stats(payload, req)
    },

    async clear_random_stats(payload, req) {
      return service.clear_random_stats(payload, req)
    },
  }
}
