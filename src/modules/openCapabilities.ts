import type { AppData, ComplexMaterialPayload } from './appSupport'
import type { ConfigTemplate, ConfigTemplateType } from './configTemplateTypes'
import type { AutoTagMatchMode, AutoTagRule, AutoTagSource } from './tagCenterTypes'
import type { OpenCapabilitySettings, OpenExportFormat } from './openCapabilitiesTypes'

export type TemplatesRulesBundle = {
  templates: Array<Pick<ConfigTemplate, 'templateType' | 'name' | 'description' | 'config' | 'sourceGroupId'>>
  autoTagRules: Array<Pick<AutoTagRule, 'name' | 'sourceType' | 'matchMode' | 'pattern' | 'targetTags' | 'enabled' | 'priority'>>
}

export const defaultOpenCapabilitySettings: OpenCapabilitySettings = {
  webhook: {
    enabled: false,
    url: '',
    secret: '',
    events: ['*'],
  },
}

export function normalizeOpenCapabilitySettings(value: Partial<OpenCapabilitySettings> | null | undefined): OpenCapabilitySettings {
  const webhook = value?.webhook ?? defaultOpenCapabilitySettings.webhook
  const events = normalizeStringList(webhook.events)
  return {
    webhook: {
      enabled: Boolean(webhook.enabled),
      url: stringValue(webhook.url).trim(),
      secret: stringValue(webhook.secret),
      secretConfigured: Boolean(webhook.secretConfigured),
      events: events.length ? events : ['*'],
    },
  }
}

export function cliExamples(apiBase: string, apiToken: string) {
  const base = normalizedApiBase(apiBase)
  const token = apiToken || '<API_TOKEN>'
  return [
    `curl -X POST "${base}/api/load_app_data" \\`,
    '  -H "content-type: application/json" \\',
    `  -H "x-access-token: ${token}" \\`,
    '  -d \'{"groupId":null}\'',
    '',
    `curl -X POST "${base}/api/add_items" \\`,
    '  -H "content-type: application/json" \\',
    `  -H "x-access-token: ${token}" \\`,
    '  -d \'{"groupId":1,"rawText":"第一条素材\\n第二条素材","autoDeduplicate":true}\'',
  ].join('\n')
}

export function bookmarkletCode(apiBase: string, apiToken: string) {
  const base = normalizedApiBase(apiBase)
  const token = apiToken || '<API_TOKEN>'
  const endpoint = `${base}/api/bookmark_save`
  const script = `const text=document.body&&document.body.innerText?document.body.innerText.slice(0,200000):"";const payload={title:document.title,url:location.href,selection:String(getSelection&&getSelection()||""),text};fetch(${JSON.stringify(endpoint)},{method:"POST",mode:"cors",headers:{"content-type":"text/plain","x-access-token":${JSON.stringify(token)}},body:JSON.stringify(payload)}).then(r=>alert(r.ok?"已保存网页文本":"保存失败 "+r.status)).catch(()=>alert("已发送保存请求，请回到应用查看"))`
  return `javascript:${encodeURIComponent(script)}`
}

export function openCapabilityFileName(format: OpenExportFormat) {
  const stamp = new Date().toISOString().slice(0, 10).replaceAll('-', '')
  if (format === 'obsidian') return `random-token-studio-${stamp}.md`
  if (format === 'notion') return `random-token-studio-${stamp}.csv`
  if (format === 'anki') return `random-token-studio-${stamp}.tsv`
  return `random-token-studio-templates-rules-${stamp}.json`
}

export function exportObsidianMarkdown(data: AppData) {
  const lines = ['---', 'source: random-token-studio', `groups: ${data.groups.length}`, `materials: ${data.items.length}`, '---', '', '# Random Token Studio Export']
  const itemsByGroup = new Map<number, typeof data.items>()
  for (const item of data.items) {
    const items = itemsByGroup.get(item.groupId)
    if (items) items.push(item)
    else itemsByGroup.set(item.groupId, [item])
  }
  for (const group of data.groups) {
    lines.push('', `## ${group.name}`)
    for (const item of itemsByGroup.get(group.id) ?? []) {
      lines.push('', `### ${item.title || materialPreview(item.value)}`, '', item.value)
      if (item.tags?.length) lines.push('', `tags: ${item.tags.map((tag) => `#${tag}`).join(' ')}`)
    }
  }
  if (data.quoteItems.length) {
    lines.push('', '## 语录')
    for (const quote of data.quoteItems) lines.push('', `> ${quote.value}`)
  }
  return lines.join('\n')
}

export function exportNotionCsv(data: AppData) {
  const rows = [['type', 'group', 'title', 'content', 'tags', 'enabled', 'weight', 'updatedAt']]
  const materialGroupNames = new Map(data.groups.map((group) => [group.id, group.name]))
  const quoteGroupNames = new Map(data.quoteGroups.map((group) => [group.id, group.name]))
  for (const item of data.items) {
    rows.push([
      item.itemType,
      materialGroupNames.get(item.groupId) ?? '',
      item.title ?? '',
      item.value,
      item.tags?.join(', ') ?? '',
      item.enabled ? 'true' : 'false',
      String(item.weight),
      item.updatedAt,
    ])
  }
  for (const quote of data.quoteItems) {
    rows.push([
      'quote',
      quoteGroupNames.get(quote.groupId) ?? '',
      '',
      quote.value,
      quote.tags?.join(', ') ?? '',
      quote.enabled ? 'true' : 'false',
      String(quote.weight),
      quote.updatedAt,
    ])
  }
  return rows.map((row) => row.map(csvCell).join(',')).join('\n')
}

export function exportAnkiTsv(data: AppData) {
  const rows = [
    ...data.items.map((item) => [item.title || materialPreview(item.value), item.value, item.tags?.join(' ') ?? '']),
    ...data.quoteItems.map((quote) => [quote.value.slice(0, 80), quote.value, quote.tags?.join(' ') ?? '']),
  ]
  return rows.map((row) => row.map(tsvCell).join('\t')).join('\n')
}

export function exportTemplatesRulesJson(templates: ConfigTemplate[], autoTagRules: AutoTagRule[]) {
  const bundle: TemplatesRulesBundle & { version: number; exportedAt: string } = {
    version: 1,
    exportedAt: new Date().toISOString(),
    templates: templates.map((template) => ({
      templateType: template.templateType,
      name: template.name,
      description: template.description,
      config: template.config,
      sourceGroupId: template.sourceGroupId,
    })),
    autoTagRules: autoTagRules.map((rule) => ({
      name: rule.name,
      sourceType: rule.sourceType,
      matchMode: rule.matchMode,
      pattern: rule.pattern,
      targetTags: rule.targetTags,
      enabled: rule.enabled,
      priority: rule.priority,
    })),
  }
  return JSON.stringify(bundle, null, 2)
}

export function parseTemplatesRulesJson(content: string): TemplatesRulesBundle {
  const parsed = JSON.parse(content) as Partial<TemplatesRulesBundle>
  return {
    templates: Array.isArray(parsed.templates)
      ? parsed.templates.map(normalizeTemplate).filter((entry): entry is TemplatesRulesBundle['templates'][number] => entry !== null)
      : [],
    autoTagRules: Array.isArray(parsed.autoTagRules)
      ? parsed.autoTagRules.map(normalizeAutoTagRule).filter((entry): entry is TemplatesRulesBundle['autoTagRules'][number] => entry !== null)
      : [],
  }
}

export function materialEntriesFromMarkdown(content: string, fileName: string): ComplexMaterialPayload[] {
  const { meta, body } = parseFrontmatter(content)
  const entries: ComplexMaterialPayload[] = []
  for (const [index, section] of markdownSections(body).entries()) {
    const text = section.body.trim()
    if (!text) continue
    entries.push({
      title: section.title || stringValue(meta.title) || fileName.replace(/\.[^.]+$/, '') || `Markdown ${index + 1}`,
      text,
      tags: normalizeStringList(meta.tags),
      sourceMeta: { source: 'markdown_frontmatter', fileName, section: index + 1 },
      images: [],
    })
  }
  return entries
}

function normalizeTemplate(value: unknown): TemplatesRulesBundle['templates'][number] | null {
  if (!value || typeof value !== 'object') return null
  const source = value as Record<string, unknown>
  const templateType = normalizeTemplateType(source.templateType)
  const name = stringValue(source.name).trim()
  if (!templateType || !name) return null
  return {
    templateType,
    name,
    description: stringValue(source.description) || null,
    config: source.config && typeof source.config === 'object' && !Array.isArray(source.config) ? source.config as Record<string, unknown> : {},
    sourceGroupId: Number.isFinite(Number(source.sourceGroupId)) ? Number(source.sourceGroupId) : null,
  }
}

function normalizeAutoTagRule(value: unknown): TemplatesRulesBundle['autoTagRules'][number] | null {
  if (!value || typeof value !== 'object') return null
  const source = value as Record<string, unknown>
  const name = stringValue(source.name).trim()
  const pattern = stringValue(source.pattern).trim()
  const targetTags = normalizeStringList(source.targetTags)
  if (!name || !targetTags.length) return null
  return {
    name,
    sourceType: normalizeAutoTagSource(source.sourceType),
    matchMode: normalizeAutoTagMatchMode(source.matchMode),
    pattern,
    targetTags,
    enabled: source.enabled !== false,
    priority: Number.isFinite(Number(source.priority)) ? Number(source.priority) : 100,
  }
}

function parseFrontmatter(content: string) {
  const match = content.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/)
  if (!match) return { meta: {} as Record<string, unknown>, body: content }
  const meta: Record<string, unknown> = {}
  let listKey = ''
  for (const line of match[1].split(/\r?\n/)) {
    const listEntry = line.match(/^\s*-\s*(.+)$/)
    if (listKey && listEntry) {
      const current = Array.isArray(meta[listKey]) ? meta[listKey] as string[] : []
      meta[listKey] = [...current, frontmatterScalar(listEntry[1])]
      continue
    }
    const entry = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (entry) {
      listKey = entry[2] ? '' : entry[1]
      meta[entry[1]] = entry[2] ? frontmatterValue(entry[2]) : []
    }
  }
  return { meta, body: content.slice(match[0].length) }
}

function frontmatterValue(value: string): unknown {
  const text = value.trim()
  if (text.startsWith('[') && text.endsWith(']')) {
    return text.slice(1, -1).split(',').map(frontmatterScalar).filter(Boolean)
  }
  return frontmatterScalar(text)
}

function frontmatterScalar(value: string) {
  return value.trim().replace(/^['"]|['"]$/g, '')
}

function markdownSections(content: string) {
  const sections = content.split(/\n(?=##?\s+)/)
  return sections.map((section) => ({
    title: section.match(/^#+\s+(.+)$/m)?.[1]?.trim() ?? '',
    body: section.trim(),
  }))
}

function normalizeTemplateType(value: unknown): ConfigTemplateType | null {
  return value === 'scene' || value === 'random' || value === 'display' || value === 'import' ? value : null
}

function normalizeAutoTagSource(value: unknown): AutoTagSource {
  return value === 'material' || value === 'quote' ? value : 'all'
}

function normalizeAutoTagMatchMode(value: unknown): AutoTagMatchMode {
  return value === 'starts_with' || value === 'ends_with' || value === 'equals' || value === 'tagless' ? value : 'contains'
}

function normalizeStringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(stringValue).map((entry) => entry.trim()).filter(Boolean)
  return stringValue(value).split(/[,，、;；\n]/).map((entry) => entry.trim()).filter(Boolean)
}

function normalizedApiBase(value: string) {
  return (value || 'http://127.0.0.1:4174').replace(/\/$/, '')
}

function stringValue(value: unknown) {
  if (typeof value === 'object' || typeof value === 'function') return ''
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- 结构化对象已在上方排除。
  return value == null ? '' : String(value)
}

function materialPreview(value: string) {
  return value.trim().replace(/\s+/g, ' ').slice(0, 80) || '未命名素材'
}

function spreadsheetSafeCell(value: string) {
  return /^[\t ]*[=+\-@]/.test(value) ? `'${value}` : value
}

function csvCell(value: string) {
  const text = spreadsheetSafeCell(value.replace(/[\r\n]/g, ' '))
  return /[",]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

function tsvCell(value: string) {
  return spreadsheetSafeCell(value.replace(/[\r\n\t]+/g, ' ').trim())
}
