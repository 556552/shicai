/** 菜单共享可用项过滤，隐藏、禁用和子菜单动作不进入当前层的键盘循环。 */
export function nativeMenuItems(root: HTMLElement | null): HTMLElement[] {
  return root ? [...root.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]')]
    .filter((item) => item.closest('[role="menu"]') === root
      && !item.matches(':disabled, [aria-disabled="true"]') && !item.closest('[hidden], [inert], [aria-hidden="true"]')
      && item.getClientRects().length > 0 && getComputedStyle(item).visibility === 'visible') : []
}

/** 菜单形态可以是浮层或对话框，方向键与首尾定位使用同一套可用项规则。 */
export function moveNativeMenuFocus(root: HTMLElement | null, key: string): boolean {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) return false
  const items = nativeMenuItems(root)
  const current = items.indexOf(document.activeElement as HTMLElement)
  const offset = key === 'ArrowDown' ? 1 : -1
  const index = key === 'Home' ? 0 : key === 'End' ? items.length - 1
    : current < 0 ? (offset > 0 ? 0 : items.length - 1) : (current + offset + items.length) % items.length
  items[index]?.focus()
  return true
}