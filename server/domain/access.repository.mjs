export function createAccessRepository(ctx) {
  const {
    DEFAULT_SETTINGS,
    appData,
    assertAccessNotLocked,
    clearAccessFailures,
    ensureDatabase,
    errorMessage,
    issueAccessToken,
    mergeStoredPassword,
    normalizeDesiredRetention,
    recordAccessFailure,
    requestAccessToken,
    saveSettingsToDb,
    testMysqlConnection,
    verifyAccessPassword,
    verifyAccessToken,
    withConfiguredConn,
    writeDbConfig,
  } = ctx

  const accessCommands = {
    // 中文注释：是什么：access_status 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 access_status 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async access_status(_payload, req) {
      return {
        required: Boolean(ctx.accessConfig?.required),
        authenticated: verifyAccessToken(requestAccessToken(req)),
      }
    },

    // 中文注释：是什么：verify_access 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 verify_access 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async verify_access(payload, req) {
      assertAccessNotLocked(req)
      if (!ctx.accessConfig?.required) {
        return { token: issueAccessToken(), message: '无需访问密码' }
      }
      if (!verifyAccessPassword(payload.password)) {
        recordAccessFailure(req)
        const error = new Error('访问密码不正确')
        error.statusCode = 401
        throw error
      }
      clearAccessFailures(req)
      return {
        token: issueAccessToken(),
        message: '验证成功',
      }
    },
  }

  const appCommands = {
    // 中文注释：是什么：load_app_data 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 load_app_data 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async load_app_data(payload) {
      return appData(payload.groupId ?? null, {
        materialQuery: payload.materialQuery,
        historyQuery: payload.historyQuery,
      })
    },
  }

  const appConfigCommands = {
    // 中文注释：是什么：initialize_database 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 initialize_database 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async initialize_database(payload) {
      const config = await mergeStoredPassword(payload.config)
      await ensureDatabase(config)
      await writeDbConfig(config)
      return appData(null)
    },

    // 中文注释：是什么：test_connection 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 test_connection 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async test_connection(payload) {
      try {
        return { ok: true, message: await testMysqlConnection(await mergeStoredPassword(payload.config)) }
      } catch (error) {
        return { ok: false, message: errorMessage(error) }
      }
    },

    // 中文注释：是什么：save_app_settings 的函数实现；为什么：该逻辑被单独封装，需要明确它负责的输入、输出或副作用边界；用处：集中处理 save_app_settings 相关流程；目的：降低后续维护时定位、复用和修改该逻辑的成本。
    async save_app_settings(payload) {
      const settings = { ...DEFAULT_SETTINGS, ...payload.settings }
      // 中文注释：是什么：withConfiguredConn 的内联回调；为什么：回调用于把当前异步、集合、事件或状态更新步骤封装为可传入函数；用处：在当前位置完成 withConfiguredConn 相关的局部处理；目的：让匿名函数的触发点和职责在阅读时可快速识别。
      return withConfiguredConn(async (conn) => {
        await saveSettingsToDb(conn, settings)
        await conn.execute('UPDATE memory_plans SET desired_retention = ? WHERE enabled = 1', [
          normalizeDesiredRetention(settings.memoryDesiredRetention),
        ])
        return appData(settings.defaultGroupId)
      })
    },
  }

  return {
    ...accessCommands,
    ...appCommands,
    ...appConfigCommands,
  }
}
