import { describe, expect, it } from 'vitest'
import linkifySource from './displayLinkify.ts?raw'
import {
  DISPLAY_LINKIFY_MAX_CHARS,
  findDisplayLinks,
  splitDisplayLinkSegments,
} from './displayLinkify'

function joinedText(source: string) {
  return splitDisplayLinkSegments(source).map((segment) => segment.text).join('')
}

function hrefs(source: string) {
  return findDisplayLinks(source).map((match) => match.href)
}

describe('displayLinkify', () => {
  it('does not turn a URL inside a math span into a link', () => {
    expect(hrefs('$https://example.com/a$')).toEqual([])
  })

  it('keeps visible text identical after splitting', () => {
    const source = '验证码链接https://2fa.live/tok/后面接秘钥，打开https://outlook.live.com/mail/0。'
    expect(joinedText(source)).toBe(source)
  })

  it('recognizes the instruction-article URLs without swallowing Chinese', () => {
    const source = [
      '验证码链接https://2fa.live/tok/后面接秘钥',
      '打开https://outlook.live.com/mail/0登录',
      '改密https://account.live.com/password/Change?mkt=de-DE&refd=account.microsoft.com&refp=security。',
      '安全https://account.live.com/proofs/manage/additional?mkt=zh。',
      '语言https://account.microsoft.com/profile/msa-language-settings。',
      'JSON https://json.chatai.codes，检测https://ippure.com/。',
    ].join('')

    expect(hrefs(source)).toEqual([
      'https://2fa.live/tok/',
      'https://outlook.live.com/mail/0',
      'https://account.live.com/password/Change?mkt=de-DE&refd=account.microsoft.com&refp=security',
      'https://account.live.com/proofs/manage/additional?mkt=zh',
      'https://account.microsoft.com/profile/msa-language-settings',
      'https://json.chatai.codes',
      'https://ippure.com/',
    ])
    expect(joinedText(source)).toBe(source)
  })

  it('splits adjacent http URLs instead of gluing them', () => {
    expect(hrefs('https://a.examplehttps://b.example/path')).toEqual([
      'https://a.example',
      'https://b.example/path',
    ])
  })

  it('accepts www, email, angle and protocol IP links', () => {
    const source = '去 www.example.com 写信 support@example.com 或 <https://outlook.live.com/mail/0>，本机 http://127.0.0.1:4174/health'
    expect(hrefs(source)).toEqual([
      'http://www.example.com',
      'mailto:support@example.com',
      'https://outlook.live.com/mail/0',
      'http://127.0.0.1:4174/health',
    ])
    const kinds = findDisplayLinks(source).map((match) => match.kind)
    expect(kinds).toEqual(['www', 'email', 'angle', 'url'])
    expect(joinedText(source)).toBe(source)
  })

  it('keeps parentheses that belong to the URL and drops the wrapping one', () => {
    expect(hrefs('见 (https://example.com/foo(bar))')).toEqual(['https://example.com/foo(bar)'])
  })

  it('ignores bare IPs, host:port, bare domains and unsafe schemes', () => {
    const source = [
      '腾讯 43.134.1.1 段不要用',
      '网关 192.168.1.8:8866',
      '工具 json.chatai.codes 可转',
      '打开 C:\\Users\\demo\\note.txt 或 /etc/hosts',
      'javascript:alert(1)',
      'file:///tmp/a.txt',
      'ftp://files.example.com/a.zip',
      'magnet:?xt=urn:btih:abc',
      '手机 13800138000',
    ].join(' ')

    expect(findDisplayLinks(source)).toEqual([])
  })

  it('does not treat nowww.example.com as a www link', () => {
    expect(findDisplayLinks('nowww.example.com')).toEqual([])
  })

  it('stops scanning at the shared display budget', () => {
    const prefix = `${'字'.repeat(80)}https://kept.example/ `
    const hidden = `${'密'.repeat(40)}https://hidden.example/`
    const source = `${prefix}${'x'.repeat(DISPLAY_LINKIFY_MAX_CHARS)}${hidden}`
    const matches = findDisplayLinks(source)
    expect(matches.map((match) => match.href)).toEqual(['https://kept.example/'])
    expect(joinedText(source)).toBe(source)
  })

  it('tracks math delimiters incrementally instead of rescanning every match prefix', () => {
    expect(linkifySource).toContain('let mathScanOffset = 0')
    expect(linkifySource).toContain('while (mathScanOffset < index)')
    expect(linkifySource).not.toContain('source.slice(0, index)')
  })
})
