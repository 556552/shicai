const patternResults = new Map()
const atomDomains = new Map()
const MAX_CACHE_ENTRIES = 256
const MAX_EXPLICIT_REPEAT = 65_535
const asciiCandidates = Array.from({ length: 128 }, (_, index) => String.fromCharCode(index)).concat('\u017f', '\u212a')

function remember(cache, key, value) {
  if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value)
  cache.set(key, value)
  return value
}

function atomDomain(token) {
  if (atomDomains.has(token)) return atomDomains.get(token)
  // 执行入口同时包含 Unicode 与非 Unicode 模式，不能据代码点原子推断码元量词。
  const legacyAmbiguous = /[\uD800-\uDFFF]|\\(?:u\{|[pP]\{)/.test(token)
  let matcher
  try { matcher = new RegExp('^(?:' + token + ')$', 'isu') } catch { matcher = null }
  if (legacyAmbiguous) matcher = null
  let finite = null
  if (Array.from(token).length === 1 && token !== '.') {
    finite = [...new Set([token, token.toLowerCase(), token.toUpperCase()])]
  } else if (/^\\[dwnrtfv]$/.test(token) || (/^\[(?!\^)[\x20-\x7e]+\]$/.test(token) && !token.includes('\\'))) {
    finite = matcher ? asciiCandidates.filter((character) => matcher.test(character)) : null
  } else if (/^\\[^A-Za-z0-9]$/.test(token)) finite = [token.slice(1)]
  return remember(atomDomains, token, { matcher, finite, legacyAmbiguous })
}

function overlaps(left, right) {
  return left.some((first) => right.some((second) => {
    if (!first.matcher || !second.matcher) return true
    if (first.finite) return first.finite.some((character) => second.matcher.test(character))
    if (second.finite) return second.finite.some((character) => first.matcher.test(character))
    // 无法证明两个字符类不相交时拒绝组合，避免字符集别名绕过检查。
    return true
  }))
}

function analyzePattern(source) {
  let index = 0
  const unsafe = () => { throw new Error('unsafe regex') }
  const group = (incoming, anchoredAtStart = false, nested = false) => {
    const initial = [...incoming]
    let active = initial
    let nullable = true
    let nullableBranch = false
    let quantified = false
    let branching = false
    let anchored = anchoredAtStart
    let anchoredBranches = true
    const characters = []
    const branches = []
    while (index < source.length && source[index] !== ')') {
      const character = source[index]
      if (character === '|') {
        branches.push(...active)
        active = [...initial]
        nullableBranch ||= nullable
        anchoredBranches &&= anchored
        anchored = anchoredAtStart
        nullable = true
        branching = true
        index += 1
        continue
      }
      const before = active
      const anchoredBefore = anchored
      let atom
      if (character === '(') {
        const header = source.slice(index).match(/^\(\?(?::|<[A-Za-z][A-Za-z0-9_]*>)/)?.[0]
        if (source[index + 1] === '?' && !header) unsafe()
        index += header?.length ?? 1
        atom = group(before, anchored, true)
      } else {
        const start = index
        if (character === '[') {
          for (index += 1; index < source.length && source[index] !== ']'; index += 1) {
            if (source[index] === '\\') index += 1
          }
          if (index >= source.length) unsafe()
          index += 1
        } else if (character === '\\') {
          const escaped = source.slice(index).match(/^\\(?:u\{[\da-f]+\}|u[\da-f]{4}|x[\da-f]{2}|[pP]\{[^}]+\}|c[A-Za-z]|.)/i)?.[0]
          if (!escaped) unsafe()
          index += escaped.length
        } else index += String.fromCodePoint(source.codePointAt(index)).length
        const zeroWidth = character === '^' || character === '$' || /^\\[bB]$/.test(source.slice(start, index))
        const domains = zeroWidth ? [] : [atomDomain(source.slice(start, index))]
        atom = {
          active: zeroWidth ? before : before.filter((previous) => overlaps(previous, domains)),
          characters: domains,
          nullable: zeroWidth,
          quantified: false,
          branching: false,
          anchored: anchored || character === '^',
        }
      }
      let variableChoice = atom.branching
      const repeat = source.slice(index).match(/^(?:[+*?]|\{(\d+)(?:,(\d*))?\})/)
      if (repeat) {
        if (atom.characters.some((domain) => domain.legacyAmbiguous)) unsafe()
        const token = repeat[0]
        const minimum = token === '*' || token === '?' ? 0 : token === '+' ? 1 : Number(repeat[1])
        const maximum = token === '?' ? 1 : token === '*' || token === '+' || repeat[2] === '' ? Infinity : Number(repeat[2] ?? repeat[1])
        // 同时限制显式上下界，保留 *、+ 与 {n,} 原有的路径检查。
        if (minimum > MAX_EXPLICIT_REPEAT || Number(repeat[2]) > MAX_EXPLICIT_REPEAT) unsafe()
        if (maximum > 1 && (atom.quantified || atom.branching)) unsafe()
        if (maximum > 1 && maximum !== minimum) {
          // 每条可变重复路径都需起点约束，防止失败后在正文每个位置重新回溯。
          if (!atom.anchored) unsafe()
        }
        variableChoice ||= maximum !== minimum && (maximum > 1 || !atom.quantified)
        atom.nullable ||= minimum === 0
        if (minimum === 0) atom.anchored = anchoredBefore
        atom.quantified = true
        index += token.length
        if (source[index] === '?') index += 1
      }
      if (variableChoice) {
        if (before.some((previous) => overlaps(previous, atom.characters))) unsafe()
        atom.active = [...atom.active, atom.characters]
      }
      // 可空项不能切断前序重复候选，例如 a+b?a+ 仍有重叠的消费路径。
      active = atom.nullable ? [...new Set([...before, ...atom.active])] : atom.active
      characters.push(...atom.characters)
      nullable &&= atom.nullable
      quantified ||= atom.quantified
      branching ||= atom.branching
      anchored = atom.anchored
    }
    if (nested && source[index++] !== ')') unsafe()
    return { active: [...new Set([...branches, ...active])], characters, nullable: nullableBranch || nullable, quantified, branching, anchored: anchoredBranches && anchored }
  }
  group([])
  return index === source.length
}

// 中文注释：可配置正则只允许保守子集，避免灾难性回溯阻塞浏览器或 Node 事件循环。
export function isSafeRegexPattern(pattern, maxPatternChars = 240) {
  const source = `${pattern ?? ''}`.trim()
  if (!source || source.length > maxPatternChars) return false
  if (patternResults.has(source)) return patternResults.get(source)
  let safe = false
  if (!/\\(?:[1-9]|0\d|k<)/.test(source) && !/\(\?(?:=|!|<=|<!)/.test(source)) {
    try { safe = analyzePattern(source) } catch { /* 非保守语法在执行前拒绝。 */ }
  }
  return remember(patternResults, source, safe)
}
