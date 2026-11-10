import { withBackupCapacity } from './backup-lease.mjs'
import { populateBackupData } from './backup-populate.mjs'
import { loadBackupUserConfig } from './backup-user-config.mjs'
import { loadSettings } from '../db/settings.mjs'
import {
  loadBackupMaterialRows,
  prepareBackupMaterials,
} from './backup-create-materials.mjs'
import {
  loadBackupBackgroundRows,
  loadBackupSettingsRows,
} from './backup-create-settings.mjs'
import {
  loadBackupHistoryRows,
  loadBackupQuoteMemoryRows,
} from './backup-create-history.mjs'
import {
  loadBackupLearningFeedbackRows,
} from './backup-create-learning-feedback.mjs'
import {
  loadBackupWorkflowRows,
} from './backup-create-workflows.mjs'
import { loadBackupTimers } from './backup-timers.mjs'
import { loadBackupActionCounters } from './backup-action-counters.mjs'
import { loadBackupPersonalKnowledge } from './backup-personal-knowledge.mjs'
import { loadBackupReliableRandom } from './reliable-random-backup.mjs'
import { loadBackupCompetitionData } from './competition-cohort-backup.mjs'
import { loadBackupLocalAutomationRecipes } from './backup-local-automation.mjs'
import { assertBackupSourceBudget } from './backup-budget.mjs'
import { withConsistentBackupSnapshot } from './backup-snapshot.mjs'
import { loadBackupLibraryFileRows, withLibraryFileBackupLease } from './library-file-backup.mjs'

export const createBackupData = (connection, options = {}) => withBackupCapacity(() => withLibraryFileBackupLease(connection, async () => {
  const collect = (conn) => withConsistentBackupSnapshot(conn, () => collectBackupSnapshot(conn, options))
  // 工厂回调只采集一致快照；归档、媒体读取及最终装配均在业务连接归还后继续。
  const snapshot = await (typeof connection === 'function' ? connection(collect) : collect(connection))
  options.signal?.throwIfAborted()
  return populateBackupData(snapshot, options)
}, options))

async function collectBackupSnapshot(conn, options = {}) {
  const assetMode = options.assetMode ?? 'base64'
  const zipFiles = options.zipFiles
  await assertBackupSourceBudget(conn, assetMode)
  const settings = await loadSettings(conn)
  // 数据库读取顺序是备份一致性契约的一部分，各领域 loader 必须按此顺序执行。
  const materialRows = await loadBackupMaterialRows(conn, assetMode)
  const libraryFileRows = assetMode === 'omit' ? { files: [], resources: [], groups: [] } : await loadBackupLibraryFileRows(conn)
  const historyRows = await loadBackupHistoryRows(conn)
  const backgroundRows = await loadBackupBackgroundRows(conn)
  const quoteMemoryRows = await loadBackupQuoteMemoryRows(conn)
  const learningFeedbackRows = await loadBackupLearningFeedbackRows(conn)
  const workflowRows = await loadBackupWorkflowRows(conn)
  const settingsRows = await loadBackupSettingsRows(conn)
  const timerRows = await loadBackupTimers(conn)
  const actionCounters = await loadBackupActionCounters(conn)
  const personalKnowledge = await loadBackupPersonalKnowledge(conn)
  const competition = await loadBackupCompetitionData(conn)
  const reliableRandom = await loadBackupReliableRandom(conn)
  // 只备份启用中的配方定义；设备、配对、计划与任务属于本机运行态，其中还含代理令牌与配对码摘要，不出库。
  const localAutomationRecipes = await loadBackupLocalAutomationRecipes(conn)
  // 历史来源工件受独立快照预算约束；此处只收集字节，连接释放后才实际压缩写盘。
  const archiveEntries = []
  const archiveSink = assetMode === 'path' && zipFiles ? { add: (name, content) => { archiveEntries.push([name, content]) } } : zipFiles
  const preparedMaterials = await prepareBackupMaterials(conn, materialRows, { assetMode, settings, zipFiles: archiveSink })

  const userConfig = await loadBackupUserConfig(conn, preparedMaterials, settingsRows.smartViewRows)

  return { settings, libraryFileRows, historyRows, backgroundRows, quoteMemoryRows, learningFeedbackRows,
    workflowRows, settingsRows, timerRows, actionCounters, personalKnowledge, competition, reliableRandom, localAutomationRecipes, preparedMaterials, userConfig, archiveEntries }
}
