import { lazy, Suspense } from 'react'
import { WorkspaceModuleLoading } from './workspaceIdentity'
import { preloadWorkspaceModule, type WorkspaceModule } from './workspaceRegistry'

export type AuxiliaryWorkspaceSurfaceName = 'bazi' | 'knowledge' | 'knowledge-inspector'

const BaziWorkspace = lazy(async () => ({ default: ((await preloadWorkspaceModule('bazi')) as typeof import('./baziWorkspace')).BaziWorkspace }))
const KnowledgeWorkspace = lazy(async () => ({ default: ((await preloadWorkspaceModule('knowledge')) as typeof import('./knowledgeWorkspace')).KnowledgeWorkspace }))
const KnowledgeInspector = lazy(async () => ({ default: ((await preloadWorkspaceModule('knowledge')) as typeof import('./knowledgeWorkspace')).KnowledgeInspector }))

function surfaceModule(surface: AuxiliaryWorkspaceSurfaceName): WorkspaceModule {
  return surface === 'knowledge-inspector' ? 'knowledge' : surface
}

/** Keeps low-frequency workspace chunks and their loading state outside the startup component. */
export function AuxiliaryWorkspaceSurface({ surface }: { surface: AuxiliaryWorkspaceSurfaceName }) {
  const component = surface === 'bazi' ? <BaziWorkspace />
    : surface === 'knowledge-inspector' ? <KnowledgeInspector />
      : <KnowledgeWorkspace />
  return <Suspense fallback={<WorkspaceModuleLoading module={surfaceModule(surface)} />}>{component}</Suspense>
}
