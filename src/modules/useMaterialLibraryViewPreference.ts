import { useState } from 'react'
import type { DbConfig } from './appSupport'
import { materialCategoryOutlinePreferenceKey } from './materialCategoryOutlinePreference'
import { normalizeMaterialLibraryViewPreference, type MaterialLibraryViewPreference } from './materialLibraryView'

function readPreference(key: string) {
  try {
    return normalizeMaterialLibraryViewPreference(JSON.parse(window.localStorage.getItem(key) ?? 'null'))
  } catch {
    return normalizeMaterialLibraryViewPreference(null)
  }
}

export function useMaterialLibraryViewPreference(config: DbConfig) {
  // 复用无密码的数据源作用域，显示偏好独立于分类树，也不影响其他用户的服务端排序。
  const key = materialCategoryOutlinePreferenceKey(config, 'library-view')
  const [state, setState] = useState(() => ({ key, preference: readPreference(key) }))
  const preference = state.key === key ? state.preference : readPreference(key)

  function setPreference(value: MaterialLibraryViewPreference) {
    const next = normalizeMaterialLibraryViewPreference(value)
    try {
      window.localStorage.setItem(key, JSON.stringify(next))
    } catch {
      // 隐私模式或配额不足时仍可在当前会话切换视图与排序。
    }
    setState({ key, preference: next })
  }

  return { preference, setPreference }
}