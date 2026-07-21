export type OpenExportFormat = 'obsidian' | 'notion' | 'anki' | 'templates_rules_json'

export type OpenImportKind = 'markdown_frontmatter' | 'templates_rules_json'

export type OpenWebhookSettings = {
  enabled: boolean
  url: string
  secret: string
  secretConfigured?: boolean
  events: string[]
}

export type OpenCapabilitySettings = {
  webhook: OpenWebhookSettings
}

export type OpenCapabilitiesState = {
  settings: OpenCapabilitySettings
}

export type IssueApiTokenResult = {
  message: string
  token: string
  bookmarkToken?: string
  expiresAt?: string
  bookmarkExpiresAt?: string
}

export type OpenWebhookTestResult = {
  message: string
  ok: boolean
  status?: number | null
}
