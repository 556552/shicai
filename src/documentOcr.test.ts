import { describe, expect, it } from 'vitest'
import {
  assessPdfTextLayer,
  documentOcrQualitySummaryText,
  documentOcrSourceMeta,
  isDocumentOcrReviewNeeded,
  normalizeOcrProviderConfigs,
  selectOcrProvider,
  summarizeDocumentOcrQuality,
} from './documentOcr'

describe('document OCR helpers', () => {
  it('normalizes and prioritizes OCR providers', () => {
    const providers = normalizeOcrProviderConfigs([
      { id: 'browser', name: 'Browser', type: 'browser', priority: 10 },
      { id: 'cloud', name: 'Cloud', type: 'http', priority: 100, endpoint: 'https://ocr.example.test' },
    ])

    expect(providers.map((provider) => provider.id)).toEqual(['cloud', 'browser'])
    expect(selectOcrProvider(providers)?.id).toBe('cloud')
  })

  it('classifies scanned and mixed PDFs from text layer coverage', () => {
    expect(assessPdfTextLayer({ pageCount: 10, extractedTextPages: 0, textLength: 0 })).toMatchObject({
      classification: 'scanned',
      shouldAutoOcr: true,
    })
    expect(assessPdfTextLayer({ pageCount: 10, extractedTextPages: 3, textLength: 260 })).toMatchObject({
      classification: 'mixed',
      shouldAutoOcr: true,
    })
    expect(assessPdfTextLayer({ pageCount: 3, extractedTextPages: 3, textLength: 1200 })).toMatchObject({
      classification: 'text-layer',
      shouldAutoOcr: false,
    })
  })

  it('requires review for failed and low-confidence OCR but not manual review', () => {
    expect(isDocumentOcrReviewNeeded({ ocrStatus: 'failed' })).toBe(true)
    expect(isDocumentOcrReviewNeeded({ ocrStatus: 'recognized', ocrConfidence: 0.4 })).toBe(true)
    expect(isDocumentOcrReviewNeeded({
      ocrStatus: 'recognized',
      ocrConfidence: 0.4,
      ocrEngine: 'manual-review',
      ocrMessage: '已人工确认',
    })).toBe(false)
  })

  it('summarizes OCR quality and source metadata', () => {
    const items = [
      { ocrStatus: 'recognized', ocrConfidence: 0.91, ocrEngine: 'cloud' },
      { ocrStatus: 'recognized', ocrConfidence: 0.5, ocrEngine: 'cloud' },
      { ocrStatus: 'unsupported', ocrEngine: 'unavailable' },
      { ocrStatus: 'recognized', ocrEngine: 'manual-review', ocrMessage: '已人工确认' },
    ]
    const summary = summarizeDocumentOcrQuality(items)

    expect(summary).toMatchObject({
      ocrItems: 4,
      recognized: 3,
      lowConfidence: 1,
      unsupported: 1,
      reviewed: 1,
      needsReview: 2,
      recommendation: 'configure-provider',
    })
    expect(documentOcrQualitySummaryText(summary)).toContain('待校对 2')
    expect(documentOcrSourceMeta({ ...items[1], text: '识别文本', images: [{}], pageNumber: 2 })).toMatchObject({
      ocr: {
        status: 'recognized',
        confidence: 0.5,
        needsReview: true,
        textLength: 4,
        imageCount: 1,
        pageNumber: 2,
      },
    })
  })
})
