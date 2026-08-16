import type { ComponentProps, Key } from 'react'
import {
  MemoryCardManagerDialog,
  MemoryStudyDialog,
  MemoryTimelineDialog,
} from './appLazyComponents'

export type AppMemoryStudyDialog = {
  key: Key
  props: ComponentProps<typeof MemoryStudyDialog>
}

export type AppMemoryDialogsProps = {
  cardManager: ComponentProps<typeof MemoryCardManagerDialog> | null
  study: AppMemoryStudyDialog | null
  timeline: ComponentProps<typeof MemoryTimelineDialog> | null
}

/** Memory dialogs preserve the active review key so a new card resets dialog-local state. */
export function AppMemoryDialogs({ cardManager, study, timeline }: AppMemoryDialogsProps) {
  return (
    <>
      {cardManager ? <MemoryCardManagerDialog {...cardManager} /> : null}
      {study ? <MemoryStudyDialog key={study.key} {...study.props} /> : null}
      {timeline ? <MemoryTimelineDialog {...timeline} /> : null}
    </>
  )
}
