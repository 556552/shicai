import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import domainControllerSource from './modules/useAppGenerationDomainController.ts?raw'
import navigationSource from './modules/useWorkspaceNavigationActions.ts?raw'
import sourceActionsSource from './modules/useGenerationSourceActions.ts?raw'
import appDataControllerSource from './modules/useAppDataController.ts?raw'

const appDataSource = readFileSync(new URL('../server/runtime/app-data.mjs', import.meta.url), 'utf8')
const resourceSchemaSource = readFileSync(new URL('../shared/appResourceCommandSchemas.mjs', import.meta.url), 'utf8')
const accessRepositorySource = readFileSync(new URL('../server/domain/access.repository.mjs', import.meta.url), 'utf8')
const lanServerSource = readFileSync(new URL('../server/lan-server.mjs', import.meta.url), 'utf8')
const changeEventsSource = readFileSync(new URL('../server/runtime/change-events.mjs', import.meta.url), 'utf8')

describe('material library open stays off the full AppData path', () => {
  it('switches the current group locally and persists defaultGroupId in the background', () => {
    const selectStart = sourceActionsSource.indexOf('async function selectGroup(')
    const activateIndex = sourceActionsSource.indexOf('activateGroup(groupId)', selectStart)
    const persistIndex = sourceActionsSource.indexOf('void persistSettings({ defaultGroupId: groupId })', activateIndex)
    expect(selectStart).toBeGreaterThan(-1)
    expect(activateIndex).toBeGreaterThan(selectStart)
    expect(persistIndex).toBeGreaterThan(activateIndex)
    expect(sourceActionsSource.slice(selectStart, persistIndex)).not.toContain('await saveSettingsInOrder')
    expect(sourceActionsSource.slice(selectStart, persistIndex)).not.toContain('loadDataForGroup')
    expect(sourceActionsSource.slice(selectStart, persistIndex)).not.toContain('runAction')
    expect(domainControllerSource).toContain('activateGroup: dataRuntime.activateGroup')
    expect(appDataControllerSource).toContain('const activateGroup = useStableEvent((groupId: number) => {')
    expect(appDataControllerSource).toContain('activeGroupId: groupId')
  })

  it('opens the overlay without waiting for a materials catalog reload', () => {
    const openStart = navigationSource.indexOf('async function openMaterialLibrary(')
    const openFn = navigationSource.slice(openStart, navigationSource.indexOf('function openRecentEntry', openStart))
    expect(openFn).toContain('overlays.setMaterialLibraryOpen(true)')
    expect(openFn).not.toContain("loadResource('materials'")
    expect(openFn).not.toContain('materials.busy')
    expect(openFn).toContain('await materials.selectGroup(groupId)')
  })

  it('counts catalog items without grouping large JSON columns', () => {
    expect(appDataSource).toContain('FROM material_items')
    expect(appDataSource).toContain('GROUP BY group_id')
    expect(appDataSource).not.toContain('GROUP BY g.id, g.name, g.category_id, g.sort_order, g.display_config_json')
    expect(appDataSource).toContain('includeCatalog !== false')
    expect(resourceSchemaSource).toContain('includeCatalog: source.includeCatalog !== false')
  })

  it('does not invalidate memory when save_app_settings only changes the login library', () => {
    expect(accessRepositorySource).toContain('settingsAffectMemoryPlans(previous, settings)')
    expect(accessRepositorySource).toContain('memorySettingsChanged = settingsAffectMemoryData(previous, settings)')
    expect(changeEventsSource).toContain("name === 'save_app_settings' && result?.memorySettingsChanged === false")
    expect(lanServerSource).toContain('shouldInvalidateMemoryDataCache')
    expect(lanServerSource).toContain("name === 'save_app_settings'")
    expect(lanServerSource).not.toContain('if (/(?:memory|history|restore|initialize|app_settings)/.test(name)) invalidateMemoryDataCache()')
  })
})
