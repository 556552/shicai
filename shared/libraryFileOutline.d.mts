import type { Root } from 'mdast'
export type LibraryOutlineEntry = { id: string; title: string; level: number; parentId: string | null; target: string }
export function libraryMarkdownTree(content: string): Root
export function markdownFileOutline(content: string): LibraryOutlineEntry[]
export function markdownTreeOutline(tree: Root): LibraryOutlineEntry[]
export function htmlFileOutline(content: string): LibraryOutlineEntry[]
export function hierarchicalFileOutline(headings: { title: string; level: number; target: string }[]): LibraryOutlineEntry[]