import { describe, expect, it } from 'vitest'
import importTaskCreationSource from './modules/useImportTaskCreation.ts?raw'
import browserImportStaging from '../server/runtime/import-staging.mjs?raw'
import browserImportsRepository from '../server/domain/imports.repository.mjs?raw'
import browserSchema from '../server/runtime/schema.mjs?raw'

describe('long import text contract', () => {
  it('keeps full complex material text separate from bounded list previews', () => {
    expect(importTaskCreationSource).toContain('text: draft.text')
    expect(importTaskCreationSource).toContain('textPreview: draft.text.slice(0, 1200)')

    expect(browserSchema).toContain('value LONGTEXT NOT NULL')
    expect(browserSchema).toContain('text_content LONGTEXT NULL')
    expect(browserSchema).toContain("name: 'long_material_text_content'")
    expect(browserImportStaging).toContain("item.textContent = row.text_content ?? row.text_preview ?? ''")
    expect(browserImportsRepository).toContain(
      "const text = sourceArtifactPreferredCanonicalText(item.sourceArtifact, item.textContent ?? item.textPreview ?? '')",
    )
    expect(browserImportsRepository).toContain('text_content = VALUES(text_content)')
    expect(browserImportsRepository).toContain('source_artifact_json = VALUES(source_artifact_json)')
    expect(browserImportsRepository).toContain("COALESCE(ii.text_content, ii.text_preview, '')")
  })
})
