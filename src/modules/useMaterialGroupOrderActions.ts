import { useState } from 'react'
import { createMaterialGroupOrderActions, type MaterialGroupOrderActionsOptions } from './materialGroupOrderActions'
import { useStableEvent } from './useAppEnvironment'

export function useMaterialGroupOrderActions(options: MaterialGroupOrderActionsOptions) {
  const read = useStableEvent(() => options)
  const [actions] = useState(() => createMaterialGroupOrderActions(read))
  return actions
}