import { describe, expect, it } from 'vitest'
import app from './App.tsx?raw'
import server from '../server/lan-server.mjs?raw'
import tauri from '../src-tauri/src/lib.rs?raw'

describe('long import text contract', () => {
  it('keeps full complex material text separate from bounded list previews', () => {
    expect(app).toContain('text: draft.text')
    expect(app).toContain('textPreview: draft.text.slice(0, 1200)')

    expect(server).toContain('value LONGTEXT NOT NULL')
    expect(server).toContain('text_content LONGTEXT NULL')
    expect(server).toContain("name: 'long_material_text_content'")
    expect(server).toContain('const text = `${item.textContent ?? item.textPreview ?? \'\'}')
    expect(server).toContain('text_content = VALUES(text_content)')
    expect(server).toContain("COALESCE(ii.text_content, ii.text_preview, '')")

    expect(tauri).toContain('value LONGTEXT NOT NULL')
    expect(tauri).toContain('text_content LONGTEXT NULL')
    expect(tauri).toContain('LONG_MATERIAL_TEXT_SCHEMA_NAME: &str = "long_material_text_content"')
    expect(tauri).toContain('#[serde(skip_serializing)]')
    expect(tauri).toContain('.text_content')
    expect(tauri).toContain('text_content = VALUES(text_content)')
    expect(tauri).toContain('COALESCE(ii.text_content, ii.text_preview, \'\')')
  })
})
