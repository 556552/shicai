import { X } from 'lucide-react'
import type { ComponentProps } from 'react'
import { InspectorPane, NativeButton } from '../ui/native'
import type { GeneratorInspectorProps } from './generatorInspector'
import { AuxiliaryWorkspaceSurface } from './auxiliaryWorkspaceSurface'
import {
  HistoryInspector,
  MaterialsInspector,
  MemoryInspector,
} from './moduleInspectors'
import { WorkspaceModuleLoading } from './workspaceIdentity'
import { workspaceRegistration, type WorkspaceModule } from './workspaceRegistry'

export type AppWorkspaceInspectorProps = {
  activeModule: WorkspaceModule
  generator: GeneratorInspectorProps
  history: ComponentProps<typeof HistoryInspector>
  materials: ComponentProps<typeof MaterialsInspector>
  memory: ComponentProps<typeof MemoryInspector>
  onClose: () => void
  visible: boolean
}

/** Right-hand workspace inspector; module-specific prop bags retain their existing contracts. */
export function AppWorkspaceInspector({
  activeModule,
  generator,
  GeneratorInspector,
  generatorFailed,
  history,
  materials,
  memory,
  onClose,
  visible,
}: AppWorkspaceInspectorProps & { GeneratorInspector?: typeof import('./generatorInspector')['GeneratorInspector']; generatorFailed: boolean }) {
  return (
    <InspectorPane
      id="workspace-inspector"
      className={`module-inspector module-inspector-${activeModule}`}
      aria-hidden={!visible}
      inert={!visible ? true : undefined}
    >
      <header className="module-inspector-shell-header">
        <span><small>检查器</small><strong>{workspaceRegistration(activeModule).label}</strong></span>
        <NativeButton className="native-icon-action" aria-label="关闭检查器" title="关闭检查器" onClick={onClose}>
          <X size={17} />
        </NativeButton>
      </header>

      {activeModule === 'generator' ? GeneratorInspector ? <GeneratorInspector {...generator} />
        : generatorFailed ? <span role="status">生成设置暂时无法加载</span>
          : <WorkspaceModuleLoading module="generator" /> : null}

      {activeModule === 'materials' ? <MaterialsInspector {...materials} /> : null}
      {activeModule === 'history' ? <HistoryInspector {...history} /> : null}
      {activeModule === 'memory' ? <MemoryInspector {...memory} /> : null}
      {activeModule === 'knowledge' ? <AuxiliaryWorkspaceSurface surface="knowledge-inspector" /> : null}
      {activeModule === 'competition' ? <AuxiliaryWorkspaceSurface surface="competition-inspector" /> : null}
    </InspectorPane>
  )
}
