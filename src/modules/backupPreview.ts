import type { AppData, BackupData } from './appSupport'
import type { BackgroundAssetSummary } from './backgrounds'

export type BackupPreviewCounts = {
  materialGroups: number
  materialItems: number
  materialAssets: number
  quoteGroups: number
  quoteItems: number
  history: number
  backgroundAssets: number
  memoryPlans: number
}

export type RestorePreviewContext = {
  data: AppData | null
  backgroundSummary: Pick<BackgroundAssetSummary, 'total'>
}

export function backupPreviewCounts(backup: BackupData): BackupPreviewCounts {
  const groups = Array.isArray(backup?.groups)
    ? backup.groups.filter((group) => Boolean(group) && typeof group === 'object')
    : []
  const quoteGroups = Array.isArray(backup?.quoteGroups)
    ? backup.quoteGroups.filter((group) => Boolean(group) && typeof group === 'object')
    : []
  const history = Array.isArray(backup?.history) ? backup.history : []
  return {
    materialGroups: groups.length,
    materialItems: groups.reduce((total, group) =>
      total + (Array.isArray(group.items) ? group.items.filter((item) => Boolean(item) && typeof item === 'object').length : 0), 0),
    materialAssets: groups.reduce((total, group) =>
      total + (Array.isArray(group.items)
        ? group.items.reduce((itemTotal, item) =>
          itemTotal + (item && typeof item === 'object' && Array.isArray(item.assets) ? item.assets.length : 0), 0)
        : 0), 0),
    quoteGroups: quoteGroups.length,
    quoteItems: quoteGroups.reduce((total, group) =>
      total + (Array.isArray(group.items) ? group.items.filter((item) => Boolean(item) && typeof item === 'object').length : 0), 0),
    history: history.length,
    backgroundAssets: Array.isArray(backup?.backgroundAssets) ? backup.backgroundAssets.length : 0,
    memoryPlans: Array.isArray(backup?.memoryPlans) ? backup.memoryPlans.length : 0,
  }
}

export function currentBackupPreviewCounts(
  data: AppData | null,
  backgroundSummary: Pick<BackgroundAssetSummary, 'total'>,
): BackupPreviewCounts {
  return {
    materialGroups: data?.groups.length ?? 0,
    materialItems: data?.groups.reduce((total, group) => total + Number(group.itemCount ?? 0), 0) ?? 0,
    materialAssets: data?.items.reduce((total, item) => total + Number(item.assetCount ?? 0), 0) ?? 0,
    quoteGroups: data?.quoteGroups.length ?? 0,
    quoteItems: data?.quoteItemsTotal ?? data?.quoteItems.length ?? 0,
    history: data?.historyPage?.total ?? data?.history.length ?? 0,
    backgroundAssets: backgroundSummary.total,
    memoryPlans: data?.memory.summary.totalPlans ?? 0,
  }
}

export function restorePreviewDescription(
  backup: BackupData,
  fileName: string,
  context: RestorePreviewContext,
) {
  const incoming = backupPreviewCounts(backup)
  const current = currentBackupPreviewCounts(context.data, context.backgroundSummary)
  const warnings = Array.isArray(backup?.warnings) && backup.warnings.length ? `；备份警告 ${backup.warnings.length} 条` : ''
  return [
    `${fileName} 将覆盖当前数据${warnings}。`,
    `素材库 ${current.materialGroups} -> ${incoming.materialGroups}，素材 ${current.materialItems} -> ${incoming.materialItems}，图片 ${current.materialAssets} -> ${incoming.materialAssets}。`,
    `语录库 ${current.quoteGroups} -> ${incoming.quoteGroups}，语录 ${current.quoteItems} -> ${incoming.quoteItems}，历史 ${current.history} -> ${incoming.history}，记忆计划 ${current.memoryPlans} -> ${incoming.memoryPlans}。`,
    `模拟竞争记录将按备份恢复，共 ${Array.isArray(backup?.competitionRuns) ? backup.competitionRuns.length : 0} 条。`,
    backup?.personalKnowledge === undefined ? '旧备份未包含个人知识，当前服务端个人知识将保留。'
      : `服务端个人知识将按备份恢复，共 ${Array.isArray(backup.personalKnowledge) ? backup.personalKnowledge.reduce((total, collection) => total + (Array.isArray(collection?.entries) ? collection.entries.length : 0), 0) : 0} 条；本机知识不受影响。`,
  ].join(' ')
}

/** 备份按完整快照写入；分别展示写入的内容数与会被覆盖的现有内容数。 */
export function restorePreviewMetrics(backup: BackupData | null, context: RestorePreviewContext) {
  const countContent = (counts: BackupPreviewCounts) => counts.materialItems + counts.quoteItems
    + counts.history + counts.backgroundAssets + counts.memoryPlans
  return [
    { label: '新增内容', value: backup === null ? '待校验' : countContent(backupPreviewCounts(backup)), detail: '当前库保留' },
    { label: '覆盖内容', value: countContent(currentBackupPreviewCounts(context.data, context.backgroundSummary)), detail: '以备份快照为准' },
  ]
}
