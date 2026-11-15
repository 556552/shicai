import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const mode = process.argv[2] ?? '--quick'
if (process.argv.length > 3 || !['--quick', '--browser'].includes(mode)) throw new Error('用法：node scripts/check-material-generation.mjs [--quick|--browser]')

// 清单对应功能能力；重命名测试时同步迁移，缺失文件不能被测试框架静默忽略。
const unitTests = [
  'src/materialGenerationRetentionContract.test.ts',
  'src/modules/generationNodeSelection.test.ts',
  'src/modules/generationHierarchyStage.test.ts',
  'src/modules/generationSelectionPath.test.ts',
  'src/modules/generationMultilevel.test.ts',
  'src/modules/materialLibraryOutline.test.ts',
  'src/ui/CategoryOutline.test.tsx',
  'src/modules/temporaryMaterialModeReceipts.test.ts',
  'src/modules/temporaryMaterialCreationReceipts.test.ts',
  'src/modules/historyRuleRestore.test.ts',
  'src/modules/useGenerationPresetActions.test.ts',
  'src/imageViewerNavigation.test.ts',
]
const serverTests = [
  'server/runtime/material-hierarchy-generation.test.mjs',
  'server/runtime/material-hierarchy.test.mjs',
  'server/runtime/material-group-name-scope.test.mjs',
  'server/runtime/material-hierarchy-undo.test.mjs',
  'server/runtime/material-hierarchy-version-restore.test.mjs',
  'server/runtime/material-hierarchy-concurrency.test.mjs',
  'shared/materialGroupTree.test.mjs',
  'server/runtime/library-file-hierarchy-backup.test.mjs',
  'server/runtime/generation-preset.integration.test.mjs',
  'server/runtime/recycle-bin.test.mjs',
  'server/runtime/material-archive-query.test.mjs',
]
const browserCases = {
  'tests/e2e/temporary-material-continuous-create.spec.ts': ['continuously create three directories', 'creating a third directory reveals', 'new positions remain visible'],
  'tests/e2e/simple-generation-save.spec.ts': ['nested directory and parent library', 'a committed', 'a lost library creation receipt', 'position receipt survives closing'],
  'tests/e2e/material-mobile-save-navigation.spec.ts': ['creation saves to a reselected parent', 'a container parent retains search'],
  'tests/e2e/material-library-long-path.spec.ts': ['long library paths keep temporary-save', 'long library paths keep child-library'],
  'tests/e2e/material-library-unified-view.spec.ts': ['module creation, rename'],
  'tests/e2e/material-multilevel-management.spec.ts': ['mixed libraries retain own materials', 'switching an empty mixed library', 'creating a nested container', 'a mixed library keeps its material reachable', 'narrow mixed-library navigation', 'returning to a mixed parent preserves'],
  'tests/e2e/generator-multilevel.spec.ts': ['mixed libraries retain own content'],
  'tests/e2e/material-multilevel.spec.ts': ['temporary saving traverses twelve', 'an existing content-only library gains child capability', 'not resurrected'],
  'tests/e2e/generator-node-sources.spec.ts': [
    'selected categories produce categories', 'explicit large and small libraries',
    'six same-level libraries', 'a narrow picker',
  ],
  'tests/e2e/generation-saved-rules.spec.ts': [
    'deleted saved sources are rejected', 'the shared saved-rule path restores', 'complete preset UI saves advanced rules',
  ],
  'tests/e2e/material-archive.spec.ts': [
    'archived libraries can be found and restored', 'archive search and pages keep restoring parents separate',
  ],
  'tests/e2e/governance-paths.spec.ts': ['recycle bin pages beyond', 'recycle search cancels'],
  'tests/e2e/material-library-ordering.spec.ts': ['generation source uses the same pinned'],
  'tests/e2e/library-file-upload-recovery.spec.ts': ['文件搜索 Escape'],
  'tests/e2e/generator-hierarchy.spec.ts': ['failed module draws', 'content generation can be cancelled'],
  'tests/e2e/material-detail.spec.ts': ['image viewer keeps navigation visible when tools are collapsed'],
}
const imagePerformanceTest = 'tests/e2e/image-viewer-performance.spec.ts'
for (const file of [...unitTests, ...serverTests, ...Object.keys(browserCases), imagePerformanceTest]) {
  if (!existsSync(join(root, file))) throw new Error(`长期保留功能缺少验收文件：${file}`)
}
for (const [file, titles] of Object.entries(browserCases)) {
  const source = readFileSync(join(root, file), 'utf8')
  for (const title of titles) if (!source.includes(title)) throw new Error(`长期保留功能缺少验收场景：${file} / ${title}`)
}

function run(args) {
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: process.env })
  if (result.error) throw result.error
  if (result.signal || result.status !== 0) process.exit(result.status || 1)
}

if (mode === '--quick') {
  run(['scripts/check-performance-guardrails.mjs'])
  run(['scripts/check-mysql-sql-dialect.mjs'])
  run(['node_modules/vitest/vitest.mjs', 'run', '--allowOnly=false', ...unitTests])
  run(['--test', ...serverTests])
} else {
  // 复用既有真实页面回归，只启动开发服务；日常验收不触发完整生产构建。
  run(['scripts/run-playwright.mjs', 'E2E_DEV_SERVER=1', '--', '--forbid-only', '--project=chromium', '--project=webkit-mobile',
    ...Object.keys(browserCases), '--grep', Object.values(browserCases).flat().join('|')])
  // 逐帧性能计数使用 Chromium；触屏图片导航由上面的 WebKit 用例覆盖。
  run(['scripts/run-playwright.mjs', 'E2E_DEV_SERVER=1', '--', '--forbid-only', '--project=chromium', imagePerformanceTest])
}
console.log(`Material generation retention contract passed (${mode.slice(2)}).`)