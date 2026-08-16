import { useEffect } from 'react'
import { readLocalStorageItem, writeLocalStorageItem } from './appRuntime'
import { MEMORY_NOTICE_KEY, type AppSettings, type MemoryData } from './appSupport'
import {
  DESKTOP_OPEN_MEMORY_EVENT,
  memoryReminderAllowedNow,
  showSystemNotification,
  syncDesktopMemoryNotifications,
} from './desktopNotifications'
import { useStableEvent } from './useAppEnvironment'

export type MemoryLifecycleOptions = {
  notification: {
    browserMode: boolean
    memory: MemoryData | undefined
    settings: AppSettings | undefined
    statusOk: boolean
    onNotice: (message: string) => void
  }
  navigation: {
    openMemory: () => void
  }
}

/**
 * 中文注释：统一处理页内复习提醒、桌面定时通知同步和通知点击导航。
 * 导航回调保持稳定引用，避免 App 每次渲染都重新绑定桌面事件。
 */
export function useMemoryLifecycle({ notification, navigation }: MemoryLifecycleOptions) {
  const { browserMode, memory, onNotice, settings, statusOk } = notification
  const openMemory = useStableEvent(navigation.openMemory)

  useEffect(() => {
    const summary = memory?.summary
    if (!summary?.shouldNotify || !summary.notificationDate || !summary.notificationText) return
    if (!settings || !memoryReminderAllowedNow(settings)) return
    const notificationsEnabled = browserMode
      ? settings.memoryWebPushEnabled
      : settings.memoryDesktopNotificationsEnabled
    if (!notificationsEnabled) return
    if (readLocalStorageItem(MEMORY_NOTICE_KEY) === summary.notificationDate) return

    writeLocalStorageItem(MEMORY_NOTICE_KEY, summary.notificationDate)
    const timer = window.setTimeout(() => onNotice(summary.notificationText), 0)
    if (!browserMode) void showSystemNotification('蓍蔡复习提醒', summary.notificationText)
    return () => window.clearTimeout(timer)
  }, [
    browserMode,
    memory?.summary,
    onNotice,
    settings,
  ])

  useEffect(() => {
    if (!statusOk || !settings || !memory) return
    void syncDesktopMemoryNotifications(settings, memory)
  }, [memory, settings, statusOk])

  useEffect(() => {
    window.addEventListener(DESKTOP_OPEN_MEMORY_EVENT, openMemory)
    return () => window.removeEventListener(DESKTOP_OPEN_MEMORY_EVENT, openMemory)
  }, [openMemory])
}
