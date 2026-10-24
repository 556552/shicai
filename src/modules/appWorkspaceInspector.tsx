import { X } from 'lucide-react'
import { Suspense, type ComponentProps } from 'react'
import { InspectorPane, NativeButton } from '../ui/native'
import { GeneratorInspector } from './appLazyComponents'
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
  generator: ComponentProps<typeof GeneratorInspector>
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
  history,
  materials,
  memory,
  onClose,
  visible,
}: AppWorkspaceInspectorProps) {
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

      {activeModule === 'generator' ? (
        <Suspense fallback={<WorkspaceModuleLoading module="generator" />}>
          <GeneratorInspector {...generator} />
        </Suspense>
      ) : null}

      {activeModule === 'materials' ? <MaterialsInspector {...materials} /> : null}
      {activeModule === 'history' ? <HistoryInspector {...history} /> : null}
      {activeModule === 'memory' ? <MemoryInspector {...memory} /> : null}
      {activeModule === 'knowledge' ? <AuxiliaryWorkspaceSurface surface="knowledge-inspector" /> : null}
      {activeModule === 'competition' ? <AuxiliaryWorkspaceSurface surface="competition-inspector" /> : null}
    </InspectorPane>
  )
}
