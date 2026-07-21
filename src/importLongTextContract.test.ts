import { describe, expect, it } from 'vitest'
import app from './App.tsx?raw'
import browserImportStaging from '../server/runtime/import-staging.mjs?raw'
import browserImportsRepository from '../server/domain/imports.repository.mjs?raw'
import browserSchema from '../server/runtime/schema.mjs?raw'
import tauriImportCommands from '../src-tauri/src/import_commands.rs?raw'
import tauriLib from '../src-tauri/src/lib.rs?raw'
import tauriSchemaMigrations from '../src-tauri/src/schema_migrations.rs?raw'

const tauri = `${tauriLib}\n${tauriImportCommands}\n${tauriSchemaMigrations}`

describe('long import text contract', () => {
  it('keeps full complex material text separate from bounded list previews', () => {
    expect(app).toContain('text: draft.text')
    expect(app).toContain('textPreview: draft.text.slice(0, 1200)')

    expect(browserSchema).toContain('value LONGTEXT NOT NULL')
    expect(browserSchema).toContain('text_content LONGTEXT NULL')
    expect(browserSchema).toContain("name: 'long_material_text_content'")
    expect(browserImportStaging).toContain("item.textContent = row.text_content ?? row.text_preview ?? ''")
    expect(browserImportsRepository).toContain('const text = `${item.textContent ?? item.textPreview ?? \'\'}')
    expect(browserImportsRepository).toContain('text_content = VALUES(text_content)')
    expect(browserImportsRepository).toContain("COALESCE(ii.text_content, ii.text_preview, '')")

    expect(tauri).toContain('value LONGTEXT NOT NULL')
    expect(tauri).toContain('text_content LONGTEXT NULL')
    expect(tauri).toContain('LONG_MATERIAL_TEXT_SCHEMA_NAME: &str = "long_material_text_content"')
    expect(tauri).toContain('#[serde(skip_serializing)]')
    expect(tauri).toContain('.text_content')
    expect(tauri).toContain('text_content = VALUES(text_content)')
    expect(tauri).toContain('COALESCE(ii.text_content, ii.text_preview, \'\')')
  })
})
