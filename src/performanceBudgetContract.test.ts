import { describe, expect, it } from 'vitest'
import budgetSource from '../scripts/check-performance-budget.mjs?raw'
import qualityWorkflowSource from '../.github/workflows/quality-closure.yml?raw'

describe('performance budget gate contract', () => {
  it('rejects missing or duplicate authenticated application imports before parsing the dependency closure', () => {
    expect(budgetSource).toContain('source.matchAll(')
    expect(budgetSource).toContain('if (authenticatedImports.length !== 1)')
    expect(budgetSource.indexOf('if (authenticatedImports.length !== 1)')).toBeLessThan(
      budgetSource.indexOf('const [{ resource, source, relativePath }] = authenticatedImports'),
    )
  })

  it('keeps quality closure manual so document edits do not start Actions', () => {
    expect(qualityWorkflowSource).toContain('workflow_dispatch:')
    expect(qualityWorkflowSource).not.toContain('pull_request:')
    expect(qualityWorkflowSource).not.toContain('push:')
    expect(qualityWorkflowSource).not.toContain('schedule:')
  })
})
