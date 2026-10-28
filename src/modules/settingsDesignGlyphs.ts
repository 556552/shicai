import baziGlyph from '../assets/settings/bazi.svg'
import knowledgeGlyph from '../assets/settings/knowledge.svg'
import competitionGlyph from '../assets/settings/competition.svg'
import examGlyph from '../assets/settings/exam.svg'
import memoryGlyph from '../assets/settings/memory.svg'
import historyGlyph from '../assets/settings/history.svg'
import generatorGlyph from '../assets/settings/generator.svg'
import materialsGlyph from '../assets/settings/materials.svg'
import materialsAccessGlyph from '../assets/settings/materials-access.svg'
import type { WorkspaceModule } from './workspaceRegistry'

// 中文注释：设置图标保留Figma原始矢量，符号选择仍按用户偏好映射，不改变其它工作区默认资源。
export const SETTINGS_DESIGN_GLYPHS: Record<WorkspaceModule, string> = { bazi: baziGlyph, knowledge: knowledgeGlyph, competition: competitionGlyph, exam: examGlyph, memory: memoryGlyph, history: historyGlyph, generator: generatorGlyph, materials: materialsGlyph }
export const SETTINGS_ACCESS_GLYPHS = { ...SETTINGS_DESIGN_GLYPHS, materials: materialsAccessGlyph }