/** 捕获、补读与保存共用提示身份，成功恢复后只移除已解决的图片故障。 */
export const CLIPBOARD_IMAGE_WARNINGS = Object.freeze({
  unresolved: '部分图片未能落地，仍保留原始链接；链接失效后可能无法显示',
  failed: '图片链接未能落地，已保留正文与原始链接',
  incomplete: '图片格式整理暂未完成，已保留正文与原始链接；可重试读取或主动粘贴',
})

export function isClipboardImageWarning(warning: string) {
  return Object.values(CLIPBOARD_IMAGE_WARNINGS).some((value) => value === warning)
}