import { describe, expect, it } from 'vitest'
import { mergeGenerationSelectionPath, type GenerationSelectionPath } from './generationSelectionPath'

const libraryPath: GenerationSelectionPath = {
  categoryId: 2, libraryId: 10, libraryCategoryId: 1, libraryIncludeDescendants: true, libraryContentMode: 'modules',
  librarySelection: 'random', librarySeed: 'library-seed', libraryPoolHash: 'libraries',
  libraryCandidateIds: [10, 20], libraryDrawnIds: [10, 10], libraryCount: 2, libraryAllowRepeat: true,
  moduleId: 11, moduleSelection: 'random', moduleSeed: 'old-module-seed', modulePoolHash: 'old-modules',
  moduleCandidateIds: [11, 12], moduleDrawnIds: [11], moduleCount: 1, moduleAllowRepeat: false,
}

describe('generation selection path stages', () => {
  it('preserves the complete library stage and replaces every module field after a new draw', () => {
    const next: GenerationSelectionPath = { categoryId: 2, libraryId: 10, librarySelection: 'manual', moduleId: 12,
      moduleSelection: 'random', moduleSeed: 'new-seed', modulePoolHash: 'new-modules', moduleCandidateIds: [12],
      moduleDrawnIds: [12, 12], moduleCount: 2, moduleAllowRepeat: true }
    expect(mergeGenerationSelectionPath(libraryPath, next)).toEqual({ ...libraryPath,
      moduleId: 12, moduleSelection: 'random', moduleSeed: 'new-seed', modulePoolHash: 'new-modules',
      moduleCandidateIds: [12], moduleDrawnIds: [12, 12], moduleCount: 2, moduleAllowRepeat: true })
  })

  it('clears previous module evidence when a different module is selected manually', () => {
    const next = { categoryId: 2, libraryId: 10, moduleId: 12, moduleSelection: 'manual' as const }
    const merged = mergeGenerationSelectionPath(libraryPath, next)
    expect(merged.librarySeed).toBe('library-seed')
    expect(Object.fromEntries(Object.entries(merged).filter(([key]) => key.startsWith('module'))))
      .toEqual({ moduleId: 12, moduleSelection: 'manual' })
  })

  it('replaces future module fields without maintaining a field whitelist', () => {
    const previous = { ...libraryPath, moduleFutureEvidence: 'stale', libraryFutureEvidence: 'keep' }
    const next = { categoryId: 2, libraryId: 10, moduleId: 12, moduleSelection: 'manual' as const, moduleFutureRule: 'new' }
    expect(mergeGenerationSelectionPath(previous, next)).toMatchObject({ libraryFutureEvidence: 'keep', moduleFutureRule: 'new' })
    expect(mergeGenerationSelectionPath(previous, next)).not.toHaveProperty('moduleFutureEvidence')
  })

  it('does not inherit a previous library stage when moving to another parent', () => {
    const next = { categoryId: null, libraryId: 30, moduleId: 31, moduleSelection: 'manual' as const }
    expect(mergeGenerationSelectionPath(libraryPath, next)).toEqual(next)
  })
})