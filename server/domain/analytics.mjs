import { createAnalyticsService } from './analytics.service.mjs'

export function createAnalyticsCommands(ctx) {
  const service = createAnalyticsService(ctx)

  return {
    async load_analytics_report(payload, req) {
      return service.load_analytics_report(payload, req)
    },
  }
}
