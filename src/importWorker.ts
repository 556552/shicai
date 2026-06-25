type AnalyzeDraft = {
  text: string
  images: File[]
}

type AnalyzeRequest = {
  type: 'analyzeDrafts'
  drafts: AnalyzeDraft[]
}

async function sha256Hex(value: string | ArrayBuffer) {
  const input = typeof value === 'string' ? new TextEncoder().encode(value) : value
  const digest = await crypto.subtle.digest('SHA-256', input)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function imageSignature(file: File) {
  const buffer = await file.arrayBuffer()
  const hash = await sha256Hex(buffer)
  return {
    hash,
    size: file.size,
    type: file.type,
  }
}

self.addEventListener('message', (event: MessageEvent<AnalyzeRequest>) => {
  if (event.data.type !== 'analyzeDrafts') return
  void analyzeDrafts(event.data.drafts)
})

async function analyzeDrafts(drafts: AnalyzeDraft[]) {
  const items = []
  for (const draft of drafts) {
    const images = []
    for (const file of draft.images) {
      images.push(await imageSignature(file))
    }
    items.push({
      contentHash: await sha256Hex(JSON.stringify({
        text: draft.text,
        imageHashes: images.map((image) => image.hash).sort(),
      })),
      originalSize: images.reduce((sum, image) => sum + image.size, 0),
      imageTypes: [...new Set(images.map((image) => image.type).filter(Boolean))],
    })
  }
  self.postMessage({ type: 'analyzedDrafts', items })
}
