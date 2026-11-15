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

  it('runs document artifact checks when the env contract changes, not on docs-only edits', () => {
    expect(qualityWorkflowSource.split("'.env.example'")).toHaveLength(3)
    expect(qualityWorkflowSource).not.toContain("'docs/operations.md'")
    expect(qualityWorkflowSource).toContain('timeout-minutes:')
  })
})
