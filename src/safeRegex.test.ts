import { describe, expect, it } from 'vitest'
import { isSafeRegexPattern } from '../shared/safeRegex.mjs'

describe('configurable regular expression safety', () => {
  it.each([
    'a{999999999}',
    'a{999999999,999999999}',
    '^((a+))+$',
    '^(?:(?:a|aa))+$',
    '^((a?)){2,}$',
    '^(?<outer>(?<inner>a+))+$',
    '^(?<value>a+)\\k<value>$',
    '^a+a+$',
    '^(a+)(a+)$',
    '^[a-z]+[a-z]+$',
    '^\\w+\\w+$',
    '^a+[a]+$',
    '^a+\\w+$',
    '^[a-z]+[a-zA-Z]+$',
    '^a+b?a+$',
    '^a+(?:b|)a+$',
    '^a+(?:b)?a+$',
    '^a+(?:b*)a+$',
    '^a+\\u0061+$',
    '^a+[A]+$',
    '^' + 'a?'.repeat(80) + 'a{80}$',
    '^' + '(?:a|aa)'.repeat(29) + '$',
    'a+$',
    '^a+|b+',
    '[^a]a+',
    '^\\012+\\n+$',
    '^\\01+\\x01+$',
    '^\\00+\\x00+$',
    '^' + '\\012?'.repeat(20) + '\\n{20}$',
    '^' + String.fromCodePoint(0x1f600) + '+[\\uDE00]+$',
    '^' + String.fromCodePoint(0x1f600) + '+$',
    '^(' + String.fromCodePoint(0x1f600) + '){2,}$',
    '^[' + String.fromCodePoint(0x1f600) + ']+$',
    '^(?:\\u{61})+u+$',
    '^\\p{L}+$',
  ])('rejects nested ambiguity and backreferences: %s', (pattern) => {
    expect(isSafeRegexPattern(pattern)).toBe(false)
  })

  it.each([
    '^([^:]+):([^:]+)$',
    '^\\[module(?:A|B)\\]$',
    '^a{12001}$',
    '^(?<name>[^:]+):(?<body>.+)$',
    '^[()+*?]+$',
    '^\\(a\\+\\)+$',
    '^((ab))+$',
    '^a+b+$',
    '^\\d+\\s+\\w+$',
    '^第[一二三]+章.+$',
    '^a+b+a+$',
    '(?:^a+|^b+)',
    '^a+(?:b+|c+)',
    '^(?:ab|ac)_(?:de|df)$',
    '^\\d+(?:\\.\\d+)?$',
    'urgent|notice',
    '^\\0+a+$',
    '^\\x00+a+$',
    '^' + String.fromCodePoint(0x1f600) + 'label$',
    '^' + String.fromCodePoint(0x1f600) + 'a+$',
  ])('retains ordinary bounded syntax: %s', (pattern) => {
    expect(isSafeRegexPattern(pattern)).toBe(true)
  })
})