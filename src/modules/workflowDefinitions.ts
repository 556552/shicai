import { BUILT_IN_SCENE_TEMPLATE_PACKAGES } from './sceneTemplatePackages'
import type {
  WorkflowDefinition,
  WorkflowInputFormat,
  WorkflowInstallItem,
  WorkflowPurpose,
} from './workflowTypes'

type WorkflowExperience = Omit<WorkflowDefinition, 'config' | 'description' | 'highlights' | 'id' | 'name' | 'version'>

const PURPOSES: Record<WorkflowPurpose, { label: string; description: string }> = {
  decide: { label: '做选择', description: '公平抽取、轮换或减少选择疲劳' },
  learn: { label: '学习与阅读', description: '练习、阅读和记忆复习' },
  organize: { label: '组织事情', description: '把议题和待办内容变成可运行流程' },
  inspire: { label: '寻找灵感', description: '从文字或图片资料中获得下一步方向' },
}

const EXPERIENCE: Record<string, WorkflowExperience> = {
  'draw-lots': experience('decide', '粘贴每个签的名称，一次公平抽出一个。', 'lines', '签名列表', '每行一个签，例如：\n1 号签\n2 号签', true, 'generator'),
  'roll-call': experience('decide', '导入名单后按公平策略轮换点名。', 'lines', '成员名单', '每行一位成员，例如：\n李明\n王芳', true, 'generator'),
  'question-practice': experience('learn', '建立题库后直接进入随机练习。', 'blocks', '题目内容', '题目之间空一行；每块第一行作为题目标题。', true, 'generator'),
  'daily-reading': experience('learn', '建立阅读库，然后导入第一篇文章。', 'document', '文章内容（可稍后导入）', '粘贴一篇文章；多篇文章请用单独一行 --- 分隔。', false, 'import'),
  'meeting-agenda': experience('organize', '把待讨论事项整理成本次会议议程。', 'blocks', '会议议题', '议题之间空一行；第一行是议题名称，后续写背景和目标。', true, 'generator'),
  'menu-choice': experience('decide', '把餐厅或菜品放进候选池，马上做决定。', 'lines', '菜单候选', '每行一道菜或一家餐厅。', true, 'generator'),
  'content-ideas': experience('inspire', '积累选题并随机获得下一条创作方向。', 'blocks', '灵感条目', '条目之间空一行；第一行是选题，后续写角度和受众。', true, 'generator'),
  'memory-cards': experience('learn', '建立正反面卡片并开始随机练习。', 'blocks', '记忆卡片', '卡片之间空一行；第一行是正面，后续写答案和提示。', true, 'generator'),
  'image-inspiration-wall': experience('inspire', '先建立图片灵感墙，再拖入图片或图集。', 'images', '图片素材', '', false, 'import'),
}

function experience(
  purpose: WorkflowPurpose,
  promise: string,
  inputFormat: WorkflowInputFormat,
  inputLabel: string,
  inputPlaceholder: string,
  customContentRequired: boolean,
  nextAction: WorkflowExperience['nextAction'],
): WorkflowExperience {
  return { purpose, promise, inputFormat, inputLabel, inputPlaceholder, customContentRequired, nextAction }
}

export const WORKFLOW_PURPOSES = PURPOSES

export const WORKFLOW_DEFINITIONS: WorkflowDefinition[] = BUILT_IN_SCENE_TEMPLATE_PACKAGES.map((scene) => ({
  id: scene.id,
  version: 1,
  name: scene.name,
  description: scene.description,
  highlights: scene.highlights,
  config: scene.config,
  ...EXPERIENCE[scene.id],
}))

export function workflowDefinition(id: string) {
  return WORKFLOW_DEFINITIONS.find((definition) => definition.id === id) ?? null
}

export function parseWorkflowContent(definition: WorkflowDefinition, rawText: string): WorkflowInstallItem[] {
  const text = rawText.trim()
  if (!text || definition.inputFormat === 'images') return []
  const blocks = definition.inputFormat === 'lines'
    ? text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    : definition.inputFormat === 'document'
      ? text.split(/\r?\n\s*---\s*\r?\n/g).map((block) => block.trim()).filter(Boolean)
      : text.split(/(?:\r?\n){2,}/).map((block) => block.trim()).filter(Boolean)
  return blocks.slice(0, 500).map((block, index) => {
    const firstLine = block.split(/\r?\n/, 1)[0]?.trim() || `${definition.name} ${index + 1}`
    return {
      title: firstLine.slice(0, 200),
      text: block,
      tags: [definition.name],
    }
  })
}

export function workflowSampleItems(definition: WorkflowDefinition): WorkflowInstallItem[] {
  return definition.config.material.seedItems.map((item) => ({
    title: item.title,
    text: item.text,
    tags: item.tags,
  }))
}
