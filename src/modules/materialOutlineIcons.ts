import { createLucideIcon } from 'lucide-react'

// 统一 24px 画布与圆角轮廓；颜色、字重沿用主题和用户偏好，不引入图片资源。
export const MaterialCategoryIcon = createLucideIcon('MaterialCategory', [
  ['path', { d: 'M3 7a2 2 0 0 1 2-2h3.5a2 2 0 0 1 1.4.6L11.3 7H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z', fill: 'currentColor', fillOpacity: '0.08', key: 'folder' }],
])

// 展开状态保持同一轮廓尺寸，以前侧开口表达状态，不靠放大或跳动提示。
export const MaterialCategoryOpenIcon = createLucideIcon('MaterialCategoryOpen', [
  ['path', { d: 'M3 16V7a2 2 0 0 1 2-2h3.5a2 2 0 0 1 1.4.6L11.3 7H18a2 2 0 0 1 2 2v2', key: 'back' }],
  ['path', { d: 'M5 11h15a1 1 0 0 1 1 1.3l-1.5 5.2A2 2 0 0 1 17.6 19H4.4a1.5 1.5 0 0 1-1.4-2l1.1-5.2A1 1 0 0 1 5 11Z', fill: 'currentColor', fillOpacity: '0.08', key: 'front' }],
])

export const MaterialLibraryIcon = createLucideIcon('MaterialLibrary', [
  ['path', { d: 'M8 3h8M5 6h14', key: 'stack' }],
  ['rect', { x: '3', y: '9', width: '18', height: '12', rx: '2.5', fill: 'currentColor', fillOpacity: '0.08', key: 'library' }],
  ['path', { d: 'M9 13h6', key: 'label' }],
])

export const MaterialModuleIcon = createLucideIcon('MaterialModule', [
  ['path', { d: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z', fill: 'currentColor', fillOpacity: '0.08', key: 'document' }],
  ['path', { d: 'M14 3v5h5M9 12h6M9 16h4', key: 'detail' }],
])