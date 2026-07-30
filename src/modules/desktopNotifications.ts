import { isTauriRuntime } from '../backend'

export async function requestSystemNotificationPermission() {
  if (isTauriRuntime()) {
    try {
      const { isPermissionGranted, requestPermission } = await import('@tauri-apps/plugin-notification')
      if (await isPermissionGranted()) return true
      return await requestPermission() === 'granted'
    } catch {
      return false
    }
  }
  if (!('Notification' in window)) return false
  const permission =
    Notification.permission === 'default'
      ? await Notification.requestPermission()
      : Notification.permission
  return permission === 'granted'
}

export async function showSystemNotification(title: string, body: string) {
  if (isTauriRuntime()) {
    try {
      const { isPermissionGranted, sendNotification } = await import('@tauri-apps/plugin-notification')
      if (!await isPermissionGranted()) return false
      sendNotification({ title, body })
      return true
    } catch {
      return false
    }
  }
  if (!('Notification' in window) || Notification.permission !== 'granted') return false
  new Notification(title, { body })
  return true
}
