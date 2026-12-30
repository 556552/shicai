import { ArrowRight, Command } from 'lucide-react'
import { NativeAssetIcon } from '../ui/NativeAssetIcon'
import commandEmptyAsset from '../assets/states/command-empty.svg'
import commandQueryAsset from '../assets/states/command-query.svg'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { DialogPortal, NativeButton, NativeDialog, NativeEmptyState, NativeSearchField } from '../ui/native'
import type { CommandPaletteItem } from './commandPalette'
import { useMobileTabBarLayout } from './useAppEnvironment'

const COMMAND_RESULT_LIMIT = 14

export type CommandPaletteDialogProps = {
  commands: CommandPaletteItem[]
  onClose: () => void
  onSearch: (query: string) => void
}

function commandMatches(command: CommandPaletteItem, query: string) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return true
  const haystack = [
    command.title,
    command.section,
    command.description,
    command.shortcut,
    ...(command.keywords ?? []),
  ].filter(Boolean).join(' ').toLowerCase()
  return terms.every((term) => haystack.includes(term))
}

/** Loaded only when invoked so keyboard command infrastructure stays light at startup. */
export function CommandPaletteDialog({ commands, onClose, onSearch }: CommandPaletteDialogProps) {
  const searchId = useId()
  const listId = `${searchId}-commands`
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const leaveWorkspaceChrome = useMobileTabBarLayout()
  const trimmedQuery = query.trim()

  const visibleCommands = useMemo(() => {
    const filtered = commands.filter((command) => commandMatches(command, query)).slice(0, COMMAND_RESULT_LIMIT)
    if (!trimmedQuery) return filtered
    // 没有命令匹配时保留真实空态；素材搜索仍由独立辅助操作提供。
    if (!filtered.length) return filtered
    const searchCommand: CommandPaletteItem = {
      id: `global-search:${trimmedQuery}`,
      title: `全局搜索：${trimmedQuery}`,
      section: '搜索',
      description: '搜索素材、语录、历史、导入任务和标签',
      keywords: ['search', 'find', '全局', '搜索'],
      shortcut: 'Enter',
      icon: <NativeAssetIcon asset={commandQueryAsset} size={18} />,
      action: () => onSearch(trimmedQuery),
    }
    // 查询首行已经承担全局搜索，避免重复列出同一入口。
    return [searchCommand, ...filtered.filter(command => command.id !== 'global-search-focus')].slice(0, COMMAND_RESULT_LIMIT)
  }, [commands, onSearch, query, trimmedQuery])

  // 重试会替换加载弹窗，在首次绘制前接管键盘，避免快速按下的 Escape 落到原入口。
  useLayoutEffect(() => {
    inputRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => setActiveIndex(0), 0)
    return () => window.clearTimeout(timer)
  }, [query])

  useEffect(() => {
    // 搜索框保留键盘焦点，长列表随当前命令滚动，避免 Home / End 选中屏外项。
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, visibleCommands])

  // 筛选结果变短时，视觉选择和读屏引用仍指向同一条现存命令。
  const selectedIndex = Math.min(activeIndex, visibleCommands.length - 1)

  function runCommand(command: CommandPaletteItem) {
    if (command.disabled) return
    onClose()
    void command.action()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // 输入法确认候选词期间不执行命令或关闭面板。
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    if (event.key === 'Escape') {
      event.preventDefault()
      if (query) {
        setQuery('')
        setActiveIndex(0)
        return
      }
      onClose()
      return
    }
    if (!visibleCommands.length) {
      if (event.key === 'Enter' && trimmedQuery) {
        event.preventDefault()
        onClose()
        onSearch(trimmedQuery)
      }
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((index) => Math.min(visibleCommands.length - 1, index + 1))
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) => Math.max(0, index - 1))
      return
    }
    if (event.key === 'Home') {
      event.preventDefault()
      setActiveIndex(0)
      return
    }
    if (event.key === 'End') {
      event.preventDefault()
      setActiveIndex(visibleCommands.length - 1)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      runCommand(visibleCommands[selectedIndex])
    }
  }

  return (
    <DialogPortal>
      <NativeDialog
        className={`command-palette-dialog${trimmedQuery ? ' has-command-query' : ''}`}
        label="命令面板"
        leaveWorkspaceChrome={leaveWorkspaceChrome}
        overlayClassName="command-palette-overlay"
        title={trimmedQuery ? visibleCommands.length ? '命令面板 · 匹配结果' : '命令面板 · 没有匹配命令' : '命令面板'}
        eyebrow="快捷操作"
        onClose={onClose}
      >
        <div className="command-palette-search">
          <label htmlFor={searchId}>搜索命令</label>
          <NativeSearchField
            aria-label="搜索命令"
            aria-autocomplete="list"
            aria-controls={visibleCommands.length ? listId : undefined}
            aria-activedescendant={visibleCommands.length ? `${listId}-${selectedIndex}` : undefined}
            data-dialog-autofocus
            id={searchId}
            placeholder="输入命令、素材库或搜索词"
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
          />
        </div>

        {visibleCommands.length ? (
          <div className="command-palette-list" id={listId} role="listbox" aria-label="可执行命令" ref={listRef}>
            {visibleCommands.map((command, index) => (
              <NativeButton
                aria-disabled={command.disabled || undefined}
                aria-selected={index === selectedIndex}
                className={index === selectedIndex ? 'command-palette-row active' : 'command-palette-row'}
                disabled={command.disabled}
                id={`${listId}-${index}`}
                key={command.id}
                onClick={() => runCommand(command)}
                onMouseEnter={() => setActiveIndex(index)}
                role="option"
                title={command.disabled ? command.disabledReason : command.title}
                type="button"
              >
                <span className="command-palette-icon">{command.icon ?? <Command size={17} />}</span>
                <span className="command-palette-copy">
                  <strong>{command.title}</strong>
                  <small>{command.section ? <><em>{command.section}</em><span aria-hidden="true"> · </span></> : null}{command.disabled ? command.disabledReason : command.description}</small>
                </span>
                {command.shortcut ? (
                  <span className="command-palette-shortcut" aria-hidden="true">
                    {command.shortcut.split(/\s+/).map((token, tokenIndex) => (
                      <kbd key={`${command.id}-${tokenIndex}`}>{token}</kbd>
                    ))}
                  </span>
                ) : <ArrowRight size={15} />}
              </NativeButton>
            ))}
          </div>
        ) : (
          <NativeEmptyState
            className="command-palette-empty"
            icon={<NativeAssetIcon asset={commandEmptyAsset} size={24} />}
            title="没有匹配命令"
            description="换一个关键词或直接输入搜索词。"
          />
        )}
        {!visibleCommands.length && trimmedQuery ? (
          <NativeButton variant="secondary" onClick={() => { onClose(); onSearch(trimmedQuery) }}>
            全局搜索：{trimmedQuery}
          </NativeButton>
        ) : null}
      </NativeDialog>
    </DialogPortal>
  )
}