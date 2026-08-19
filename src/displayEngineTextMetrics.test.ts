import { describe, expect, test } from 'vitest'
import { scanTextMetrics } from './displayEngine'

// 中文注释：analyzeText 的结构指标已从 4 次 match(/g) 全量扫描改为单趟 charCode 遍历。
// 这类改写最容易在空白字符集、连续段边界上出现静默偏差，因此这里用「原正则实现」作为参照，
// 对大量形态各异的文本做差分比对，确保新旧结果逐项一致。

// 改造前 analyzeText 里的原始表达式，原样保留作为参照实现。
function referenceMetrics(normalized: string) {
  return {
    tokenCount: normalized ? normalized.split(/\s+/).filter(Boolean).length : 0,
    cjkCount: (normalized.match(/[\u4e00-\u9fa5]/g) ?? []).length,
    punctuationCount: (normalized.match(/[，。；、,.|:：;()[\]{}]/g) ?? []).length,
    tabCount: (normalized.match(/\t/g) ?? []).length,
    longSpaceCount: (normalized.match(/[^\S\r\n]{2,}/g) ?? []).length,
  }
}

const fixtures: Array<[string, string]> = [
  ['空字符串', ''],
  ['纯空格', '     '],
  ['单个词', 'hello'],
  ['首尾空白', '   hello world   '],
  ['中文正文', '这是一段中文正文，包含标点。还有分号；以及顿号、括号（不在集合内）。'],
  ['中英混排', 'React 组件的 props 变更会触发重渲染，参见 App.tsx:54。'],
  ['制表符表格', 'name\tage\tcity\n张三\t18\t北京\n李四\t20\t上海'],
  ['多空格对齐', 'key    value\nlonger      value2\na  b'],
  ['恰好两个空格', 'a  b'],
  ['恰好一个空格', 'a b'],
  ['三个空格', 'a   b'],
  ['空格与换行相邻', 'a \n b'],
  ['换行紧邻空格', 'a\n  b'],
  ['回车换行', 'a\r\n\r\nb'],
  ['行尾双空格', 'line one  \nline two  \n'],
  ['制表符连续', 'a\t\t\tb'],
  ['制表符与空格混合', 'a \t b\t  c'],
  ['不间断空格', 'a\u00a0\u00a0b'],
  ['全角空格', 'a\u3000\u3000b'],
  ['零宽不换行空格', 'a\ufeff\ufeffb'],
  ['行分隔符', 'a\u2028\u2028b'],
  ['段落分隔符', 'a\u2029\u2029b'],
  ['窄不间断空格', 'a\u202f\u202fb'],
  ['中等数学空格', 'a\u205f\u205fb'],
  ['EN QUAD 区间', 'a\u2000\u2001\u2002b'],
  ['OGHAM 空格', 'a\u1680\u1680b'],
  ['垂直制表符', 'a\u000b\u000bb'],
  ['换页符', 'a\u000c\u000cb'],
  ['代码块', '```ts\nconst a = 1\nfunction f(x) { return [x, x] }\n```'],
  ['JSON', '{"a": 1, "b": [2, 3], "c": {"d": 4}}'],
  ['CJK 边界下沿', '\u4dff\u4e00\u4e01'],
  ['CJK 边界上沿', '\u9fa4\u9fa5\u9fa6'],
  ['管道分隔', 'a|b|c\n1|2|3'],
  ['冒号中英', 'key: value；键：值'],
  ['纯换行', '\n\n\n\n'],
  ['空白开头结尾混合', '\t\t中文 English  混排\u3000\u3000结尾\t'],
]

describe('scanTextMetrics matches the original regex implementation', () => {
  for (const [name, sample] of fixtures) {
    test(name, () => {
      expect(scanTextMetrics(sample)).toEqual(referenceMetrics(sample))
    })
  }

  test('随机组合文本上也保持一致', () => {
    const alphabet = [
      'a', 'b', 'Z', '9', '中', '文', '，', '。', '；', '、', ',', '.', '|', ':', '：', ';',
      '(', ')', '[', ']', '{', '}', ' ', '  ', '\t', '\n', '\r\n', '\u00a0', '\u3000',
      '\u2028', '\u2029', '\u202f', '\u205f', '\ufeff', '\u000b', '\u000c', '\u2000',
    ]
    let seed = 20260819
    const nextIndex = (bound: number) => {
      // 固定种子的线性同余，保证用例可复现。
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % bound
    }
    for (let round = 0; round < 400; round += 1) {
      let sample = ''
      const length = 1 + nextIndex(60)
      for (let index = 0; index < length; index += 1) sample += alphabet[nextIndex(alphabet.length)]
      expect(scanTextMetrics(sample), `样本：${JSON.stringify(sample)}`).toEqual(referenceMetrics(sample))
    }
  })
})
