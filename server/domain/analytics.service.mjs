import { createAnalyticsRepository } from './analytics.repository.mjs'

export function createAnalyticsService(ctx) {
  const repository = createAnalyticsRepository(ctx)

  return {
    async load_analytics_report(payload, req) {
      return repository.load_analytics_report(payload, req)
    },
  }
}
