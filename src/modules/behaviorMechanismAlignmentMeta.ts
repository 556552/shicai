/** 中文注释：轻量清单与完整目录分离，只有打开“权威对齐”时才加载 952 条详细数据。 */
export const BEHAVIOR_ALIGNMENT_MANIFEST = Object.freeze({
  catalogVersion: '4.0.0',
  counts: Object.freeze({ mechanisms: 571, techniques: 305, theories: 76, total: 952 }),
  retrievedAt: '2026-08-13',
  snapshotDate: '2026-08-06',
  sourceCommit: '4b7fec9777e91e5a42ba8068356284006d48e282',
})

export const BEHAVIOR_ALIGNMENT_COVERAGE = Object.freeze({
  ...BEHAVIOR_ALIGNMENT_MANIFEST.counts,
  snapshotDate: BEHAVIOR_ALIGNMENT_MANIFEST.snapshotDate,
  sourceCommit: BEHAVIOR_ALIGNMENT_MANIFEST.sourceCommit,
})
