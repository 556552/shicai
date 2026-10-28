import { parentPort } from 'node:worker_threads'
import { libraryMarkdownHtml, libraryNativeDocument, libraryReadingUrlResolver } from './library-file-reading.mjs'
import { transformLibraryHtml, transformLibraryCss } from './library-file-html.mjs'

export function transformLibraryReading({ source, mode, mimeType, row, resources, ticket, local }) {
  const resolve = libraryReadingUrlResolver(row, resources, ticket, local)
  if (mode === 'native') return libraryNativeDocument(source, mimeType, resolve)
  if (mode === 'html') return transformLibraryHtml(mimeType === 'text/markdown' ? libraryMarkdownHtml(source) : source, resolve)
  return transformLibraryCss(source, resolve)
}

parentPort?.on('message', ({ id, payload }) => {
  try { parentPort.postMessage({ id, result: transformLibraryReading(payload) }) }
  catch (error) { parentPort.postMessage({ id, error: error instanceof Error ? error.message : `${error}` }) }
})