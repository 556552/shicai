import { plainObject } from './commandSchemaUtils.mjs'
import { ACTION_COUNTER_COMMAND_PAYLOAD_SCHEMAS } from './actionCounterCommandSchemas.mjs'
import { AUTOMATION_COMMAND_PAYLOAD_SCHEMAS } from './automationCommandSchemas.mjs'
import { APP_RESOURCE_COMMAND_PAYLOAD_SCHEMAS } from './appResourceCommandSchemas.mjs'
import { BACKGROUND_COMMAND_PAYLOAD_SCHEMAS } from './backgroundCommandSchemas.mjs'
import { BACKUP_COMMAND_PAYLOAD_SCHEMAS } from './backupCommandSchemas.mjs'
import { CUSTOM_FIELD_COMMAND_PAYLOAD_SCHEMAS } from './customFieldCommandSchemas.mjs'
import { CLIPBOARD_COLLECTOR_COMMAND_PAYLOAD_SCHEMAS } from './clipboardCollectorCommandSchemas.mjs'
import { CLIPBOARD_COMMAND_PAYLOAD_SCHEMAS } from './clipboardCommandSchemas.mjs'
import { RELIABLE_RANDOM_COMMAND_PAYLOAD_SCHEMAS } from './reliableRandomCommandSchemas.mjs'
import { COMPETITION_COMMAND_PAYLOAD_SCHEMAS } from './competitionCommandSchemas.mjs'
import { DISPLAY_SEARCH_COMMAND_PAYLOAD_SCHEMAS } from './displaySearchCommandSchemas.mjs'
import { FEEDBACK_COMMAND_PAYLOAD_SCHEMAS } from './feedbackCommandSchemas.mjs'
import { GENERATION_COMMAND_PAYLOAD_SCHEMAS } from './generationCommandSchemas.mjs'
import { IMPORT_COMMAND_PAYLOAD_SCHEMAS } from './importCommandSchemas.mjs'
import { LEARNING_COMMAND_PAYLOAD_SCHEMAS } from './learningCommandSchemas.mjs'
import { LOCAL_AUTOMATION_COMMAND_PAYLOAD_SCHEMAS } from './localAutomationCommandSchemas.mjs'
import { LIBRARY_FILE_COMMAND_PAYLOAD_SCHEMAS } from './libraryFileCommandSchemas.mjs'
import { MATERIAL_CATEGORY_COMMAND_PAYLOAD_SCHEMAS } from './materialCategoryCommandSchemas.mjs'
import { MATERIAL_COMMAND_PAYLOAD_SCHEMAS } from './materialCommandSchemas.mjs'
import { MATERIAL_IMPORT_COMMAND_PAYLOAD_SCHEMAS } from './materialImportCommandSchemas.mjs'
import { MATERIAL_RELATION_COMMAND_PAYLOAD_SCHEMAS } from './materialRelationCommandSchemas.mjs'
import { PERSONAL_KNOWLEDGE_COMMAND_PAYLOAD_SCHEMAS } from './personalKnowledgeCommandSchemas.mjs'
import { MEMORY_COMMAND_PAYLOAD_SCHEMAS } from './memoryCommandSchemas.mjs'
import { NOTIFICATION_COMMAND_PAYLOAD_SCHEMAS } from './notificationCommandSchemas.mjs'
import { PRODUCT_ANALYTICS_COMMAND_PAYLOAD_SCHEMAS } from './productAnalyticsCommandSchemas.mjs'
import { QUOTE_COMMAND_PAYLOAD_SCHEMAS } from './quoteCommandSchemas.mjs'
import { READING_COMMAND_PAYLOAD_SCHEMAS } from './readingCommandSchemas.mjs'
import { RELEASE_COMMAND_PAYLOAD_SCHEMAS } from './releaseCommandSchemas.mjs'
import { SMART_VIEW_COMMAND_PAYLOAD_SCHEMAS } from './smartViewCommandSchemas.mjs'
import { SOURCE_COMMAND_PAYLOAD_SCHEMAS } from './sourceCommandSchemas.mjs'
import { SYNC_CONFLICT_COMMAND_PAYLOAD_SCHEMAS } from './syncConflictCommandSchemas.mjs'
import { SYSTEM_COMMAND_PAYLOAD_SCHEMAS } from './systemCommandSchemas.mjs'
import { TAG_COMMAND_PAYLOAD_SCHEMAS } from './tagCommandSchemas.mjs'
import { TIMER_COMMAND_PAYLOAD_SCHEMAS } from './timerCommandSchemas.mjs'
import { VERSION_OPERATION_COMMAND_PAYLOAD_SCHEMAS } from './versionOperationCommandSchemas.mjs'
import { WEBHOOK_COMMAND_PAYLOAD_SCHEMAS } from './webhookCommandSchemas.mjs'
import { WORKFLOW_COMMAND_PAYLOAD_SCHEMAS } from './workflowCommandSchemas.mjs'

const COMMAND_PAYLOAD_SCHEMAS = {
  ...ACTION_COUNTER_COMMAND_PAYLOAD_SCHEMAS,
  ...AUTOMATION_COMMAND_PAYLOAD_SCHEMAS,
  ...APP_RESOURCE_COMMAND_PAYLOAD_SCHEMAS,
  ...BACKGROUND_COMMAND_PAYLOAD_SCHEMAS,
  ...BACKUP_COMMAND_PAYLOAD_SCHEMAS,
  ...CUSTOM_FIELD_COMMAND_PAYLOAD_SCHEMAS,
  ...CLIPBOARD_COMMAND_PAYLOAD_SCHEMAS,
  ...COMPETITION_COMMAND_PAYLOAD_SCHEMAS,
  ...RELIABLE_RANDOM_COMMAND_PAYLOAD_SCHEMAS,
  ...CLIPBOARD_COLLECTOR_COMMAND_PAYLOAD_SCHEMAS,
  ...DISPLAY_SEARCH_COMMAND_PAYLOAD_SCHEMAS,
  ...FEEDBACK_COMMAND_PAYLOAD_SCHEMAS,
  ...GENERATION_COMMAND_PAYLOAD_SCHEMAS,
  ...IMPORT_COMMAND_PAYLOAD_SCHEMAS,
  ...LEARNING_COMMAND_PAYLOAD_SCHEMAS,
  ...LOCAL_AUTOMATION_COMMAND_PAYLOAD_SCHEMAS,
  ...LIBRARY_FILE_COMMAND_PAYLOAD_SCHEMAS,
  ...MATERIAL_CATEGORY_COMMAND_PAYLOAD_SCHEMAS,
  ...MATERIAL_COMMAND_PAYLOAD_SCHEMAS,
  ...MATERIAL_IMPORT_COMMAND_PAYLOAD_SCHEMAS,
  ...MATERIAL_RELATION_COMMAND_PAYLOAD_SCHEMAS,
  ...PERSONAL_KNOWLEDGE_COMMAND_PAYLOAD_SCHEMAS,
  ...MEMORY_COMMAND_PAYLOAD_SCHEMAS,
  ...NOTIFICATION_COMMAND_PAYLOAD_SCHEMAS,
  ...PRODUCT_ANALYTICS_COMMAND_PAYLOAD_SCHEMAS,
  ...QUOTE_COMMAND_PAYLOAD_SCHEMAS,
  ...READING_COMMAND_PAYLOAD_SCHEMAS,
  ...RELEASE_COMMAND_PAYLOAD_SCHEMAS,
  ...SMART_VIEW_COMMAND_PAYLOAD_SCHEMAS,
  ...SOURCE_COMMAND_PAYLOAD_SCHEMAS,
  ...SYNC_CONFLICT_COMMAND_PAYLOAD_SCHEMAS,
  ...SYSTEM_COMMAND_PAYLOAD_SCHEMAS,
  ...TAG_COMMAND_PAYLOAD_SCHEMAS,
  ...TIMER_COMMAND_PAYLOAD_SCHEMAS,
  ...VERSION_OPERATION_COMMAND_PAYLOAD_SCHEMAS,
  ...WEBHOOK_COMMAND_PAYLOAD_SCHEMAS,
  ...WORKFLOW_COMMAND_PAYLOAD_SCHEMAS,
}

export function validateCommandPayload(command, payload = {}) {
  const source = payload === undefined || payload === null ? {} : payload
  const validator = COMMAND_PAYLOAD_SCHEMAS[command]
  return validator ? validator(source) : plainObject(source)
}

export function commandHasSharedSchema(command) {
  return Boolean(COMMAND_PAYLOAD_SCHEMAS[command])
}
