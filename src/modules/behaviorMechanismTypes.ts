import type { FeedbackTrainingContext } from './feedbackTraining'

export type BehaviorMechanismDomain = 'cognitive' | 'environment' | 'learning' | 'motivation' | 'self-regulation' | 'social' | 'systems'
export type BehaviorMechanismStage = 'action' | 'expectation' | 'maintenance' | 'outcome'
export type BehaviorMechanismGoal = 'collaborate' | 'decide' | 'habit' | 'initiate' | 'learn' | 'persist' | 'regulate'
export type BehaviorMechanismEvidence = 'context-dependent' | 'established' | 'supported'
export type BehaviorMechanismRisk = 'low' | 'moderate'

export type BehaviorMechanismContentPoint = {
  detail: string
  example?: string
  id: string
  label: string
}

export type BehaviorMechanismClassification = {
  description?: string
  id: string
  label: string
  options: readonly BehaviorMechanismContentPoint[]
}

export type BehaviorMechanismExample = {
  description: string
  id: string
  title: string
  tone?: 'caution' | 'neutral' | 'positive'
}

export type BehaviorMechanismReference = {
  id: string
  label: string
  note?: string
  publisher?: string
  url?: string
}

export type BehaviorMechanismDiscipline = {
  description: string
  group: 'application' | 'economics' | 'management' | 'psychology' | 'systems'
  id: string
  label: string
}

export type BehaviorMechanism = {
  actionTemplate: string
  aliases: readonly string[]
  cautions: readonly string[]
  classificationAxes: readonly BehaviorMechanismClassification[]
  contexts: readonly FeedbackTrainingContext[]
  definition: string
  disciplines: readonly string[]
  domain: BehaviorMechanismDomain
  ethicalBoundary: string
  evidence: BehaviorMechanismEvidence
  evidenceNote: string
  examples: readonly BehaviorMechanismExample[]
  factors: readonly BehaviorMechanismContentPoint[]
  goals: readonly BehaviorMechanismGoal[]
  id: string
  label: string
  legacyIds: readonly string[]
  limitations: readonly string[]
  mechanism: string
  misconceptionIds: readonly string[]
  references: readonly BehaviorMechanismReference[]
  relatedMechanismIds: readonly string[]
  risk: BehaviorMechanismRisk
  stages: readonly BehaviorMechanismStage[]
  summary: string
  tags: readonly string[]
  whyItWorks: readonly BehaviorMechanismContentPoint[]
}

export type BehaviorMechanismDistinction = {
  criterion: string
  example: string
  id: string
  keywords: readonly string[]
  left: string
  mechanismIds: readonly string[]
  right: string
  summary: string
}

export type BehaviorMechanismLibraryPackage = {
  description: string
  disciplines: readonly BehaviorMechanismDiscipline[]
  distinctions: readonly BehaviorMechanismDistinction[]
  id: string
  locale: string
  mechanisms: readonly BehaviorMechanism[]
  name: string
  namespace: string
  updatedAt: string
  version: string
}

export type BehaviorMechanismMatch = {
  mechanism: BehaviorMechanism
  reasons: string[]
  score: number
}

export type BehaviorMechanismTrainingDraft = {
  confidence: number
  context: FeedbackTrainingContext
  mechanismId: string
  mechanismVersion: string
  prediction: string
  signal: string
  stopCondition: string
  successCriterion: string
  title: string
}

export type BehaviorMechanismRegistry = {
  disciplineById: ReadonlyMap<string, BehaviorMechanismDiscipline>
  disciplines: readonly BehaviorMechanismDiscipline[]
  distinctionById: ReadonlyMap<string, BehaviorMechanismDistinction>
  distinctions: readonly BehaviorMechanismDistinction[]
  mechanismById: ReadonlyMap<string, BehaviorMechanism>
  mechanisms: readonly BehaviorMechanism[]
  packages: readonly BehaviorMechanismLibraryPackage[]
}
