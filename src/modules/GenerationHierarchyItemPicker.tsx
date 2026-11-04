import { useEffect, useState, type ComponentProps } from 'react'
import { DialogPortal, NativeButton, NativeDialog } from '../ui/native'
import { loadDeferredModule } from '../ui/deferredModule'

type PickerComponent = typeof import('./GenerationItemScopeDialog')['GenerationItemScopeDialog']
type Props = ComponentProps<PickerComponent>
let resolvedPicker: PickerComponent | null = null

/** 模块失败只影响素材选择入口；节点结果与已应用的选择留在外层工作区。 */
export function GenerationHierarchyItemPicker(props: Props) {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ Component: PickerComponent | null; failed: boolean }>(() => ({ Component: resolvedPicker, failed: false }))
  useEffect(() => {
    let active = true
    void loadDeferredModule(() => resolvedPicker ? Promise.resolve(resolvedPicker) : attempt
      ? import('./GenerationItemScopeDialog?retry').then((module) => module.GenerationItemScopeDialog)
      : import('./GenerationItemScopeDialog').then((module) => module.GenerationItemScopeDialog)).then(
      (Component) => { resolvedPicker = Component; if (active) setState({ Component, failed: false }) },
      () => { if (active) setState({ Component: null, failed: true }) },
    )
    return () => { active = false }
  }, [attempt])
  if (state.Component) { const Component = state.Component; return <Component {...props} /> }
  return <DialogPortal><NativeDialog label="打开素材选择" title={state.failed ? '素材选择暂时不可用' : '正在打开素材选择'} onClose={props.onClose} aria-busy={!state.failed} footer={<>
    {state.failed && attempt === 0 ? <NativeButton variant="primary" onClick={() => { setState({ Component: null, failed: false }); setAttempt(1) }}>重试加载素材选择</NativeButton> : null}
    <NativeButton onClick={props.onClose}>返回抽取结果</NativeButton>
  </>}>
    <p role="status">{state.failed ? attempt ? '仍无法打开素材选择。可返回抽取结果，原有选择已保留。' : '素材选择加载失败，可以重试。抽取结果和原有选择已保留。' : '正在读取素材选择工具，可以随时返回抽取结果。'}</p>
  </NativeDialog></DialogPortal>
}