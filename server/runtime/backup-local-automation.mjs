import {
  LOCAL_AUTOMATION_RECIPE_TYPES,
  normalizeLocalAutomationRecipeDefinition,
} from '../../shared/localAutomationCommandSchemas.mjs'

const MAX_LOCAL_AUTOMATION_BACKUP_RECIPES = 1_000
const LOCAL_AUTOMATION_CLEAR_TABLES = [
  'local_automation_events',
  'local_automation_jobs',
  'local_automation_runs',
  'local_automation_plans',
  'local_automation_pairings',
  'local_automation_devices',
  'local_automation_recipes',
]

function plainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function requiredText(value, label, maxLength) {
  if (typeof value !== 'string') throw new Error(`${label}格式不正确`)
  const text = value.trim()
  if (!text || text.length > maxLength) throw new Error(`${label}格式不正确`)
  return text
}

function parseStoredDefinition(value) {
  if (typeof value !== 'string') throw new Error('本机自动化配方定义格式不正确')
  try {
    const parsed = JSON.parse(value)
    if (!plainObject(parsed)) throw new Error('invalid definition')
    return parsed
  } catch {
    throw new Error('本机自动化配方定义格式不正确')
  }
}

function normalizeBackupRecipe(value, index) {
  if (!plainObject(value)) throw new Error(`备份本机自动化配方 ${index + 1} 格式不正确`)
  const name = requiredText(value.name, '本机自动化配方名称', 120)
  const recipeType = requiredText(value.recipeType, '本机自动化配方类型', 48)
  if (!LOCAL_AUTOMATION_RECIPE_TYPES.has(recipeType)) {
    throw new Error('本机自动化配方类型不支持')
  }
  if (!plainObject(value.definition)) throw new Error('本机自动化配方定义格式不正确')
  return {
    name,
    recipeType,
    definition: normalizeLocalAutomationRecipeDefinition(recipeType, value.definition),
  }
}

function normalizeBackupRecipes(value) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > MAX_LOCAL_AUTOMATION_BACKUP_RECIPES) {
    throw new Error('备份本机自动化配方格式不正确')
  }
  return value.map(normalizeBackupRecipe)
}

export async function loadBackupLocalAutomationRecipes(conn) {
  const [rows] = await conn.query(`
    SELECT name, recipe_type, definition_json
    FROM local_automation_recipes
    WHERE deleted_at_ms IS NULL AND enabled <> 0
    ORDER BY id ASC
  `)
  return rows.map((row, index) => normalizeBackupRecipe({
    name: row.name,
    recipeType: row.recipe_type,
    definition: parseStoredDefinition(row.definition_json),
  }, index))
}

export async function clearBackupLocalAutomationState(conn) {
  for (const table of LOCAL_AUTOMATION_CLEAR_TABLES) {
    await conn.query(`DELETE FROM ${table}`)
  }
}

// 此函数由完整备份恢复事务调用；先完成验证再删除旧状态，避免坏备份触发半恢复。
export async function restoreBackupLocalAutomation(conn, backup) {
  const recipes = normalizeBackupRecipes(backup?.localAutomationRecipes)
  await clearBackupLocalAutomationState(conn)
  const now = Date.now()
  for (const recipe of recipes) {
    await conn.execute(`
      INSERT INTO local_automation_recipes
        (revision, name, recipe_type, enabled, definition_json, created_by, created_at_ms, updated_at_ms)
      VALUES (1, ?, ?, 1, ?, 'backup_restore', ?, ?)
    `, [recipe.name, recipe.recipeType, JSON.stringify(recipe.definition), now, now])
  }
}
