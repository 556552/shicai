import { createLucideIcon } from 'lucide-react'

// 统一 24px 画布与圆角轮廓；颜色、字重沿用主题和用户偏好，不引入图片资源。
export const MaterialCategoryIcon = createLucideIcon('MaterialCategory', [
  ['path', { d: 'M3 7V5a2 2 0 0 1 2-2h4l3 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z', fill: 'currentColor', fillOpacity: '0.08', key: 'folder' }],
  ['path', { d: 'M3 9h18', key: 'opening' }],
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