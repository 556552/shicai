export function createNotificationsRepository(ctx) {
  const {
    appData,
    getWebPushPublicConfig,
    registerWebPushSubscription,
    unregisterWebPushSubscription,
    updateAutomationTask,
    withConfiguredConn,
  } = ctx

  return {
    async get_web_push_config() {
      return getWebPushPublicConfig()
    },

    async register_web_push_subscription(payload, req) {
      await withConfiguredConn((conn) => registerWebPushSubscription(
        conn,
        payload.subscription,
        req?.headers?.['user-agent'],
        payload.timeZone,
      ))
      // 中文注释：订阅成功即启用轻量后台检查，避免用户还要到自动化中心重复配置。
      await updateAutomationTask('memory_reminder', { enabled: true })
      return { enabled: true }
    },

    async unregister_web_push_subscription(payload) {
      const result = await withConfiguredConn(async (conn) => {
        const removed = await unregisterWebPushSubscription(conn, payload.endpoint)
        const [rows] = await conn.query('SELECT COUNT(*) AS count FROM memory_push_subscriptions WHERE enabled = 1')
        return { removed, enabled: Number(rows[0]?.count ?? 0) > 0 }
      })
      if (!result.enabled) await updateAutomationTask('memory_reminder', { enabled: false })
      return result
    },

    async snooze_memory_reminders(payload) {
      const snoozedUntil = new Date(Date.now() + payload.minutes * 60 * 1000).toISOString()
      return withConfiguredConn(async (conn) => {
        await conn.execute(
          `INSERT INTO app_settings (setting_key, setting_value)
           VALUES ('memory_reminder_snoozed_until', ?)
           ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
          [snoozedUntil],
        )
        return {
          message: `已稍后 ${payload.minutes} 分钟提醒`,
          snoozedUntil,
          data: await appData(payload.groupId ?? null),
        }
      })
    },
  }
}
