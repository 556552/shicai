const SUPERSCRIPT_TO_TEX: Record<string, string> = {
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  '⁺': '+',
  '⁻': '-',
  '⁼': '=',
  '⁽': '(',
  '⁾': ')',
  ⁿ: 'n',
  ⁱ: 'i',
}

const SUBSCRIPT_TO_TEX: Record<string, string> = {
  '₀': '0',
  '₁': '1',
  '₂': '2',
  '₃': '3',
  '₄': '4',
  '₅': '5',
  '₆': '6',
  '₇': '7',
  '₈': '8',
  '₉': '9',
  '₊': '+',
  '₋': '-',
  '₌': '=',
  '₍': '(',
  '₎': ')',
  ₐ: 'a',
  ₑ: 'e',
  ₕ: 'h',
  ᵢ: 'i',
  ⱼ: 'j',
  ₖ: 'k',
  ₗ: 'l',
  ₘ: 'm',
  ₙ: 'n',
  ₒ: 'o',
  ₚ: 'p',
  ᵣ: 'r',
  ₛ: 's',
  ₜ: 't',
  ᵤ: 'u',
  ᵥ: 'v',
  ₓ: 'x',
}

const FRACTION_TO_TEX: Record<string, string> = {
  '½': '\\frac{1}{2}',
  '⅓': '\\frac{1}{3}',
  '⅔': '\\frac{2}{3}',
  '¼': '\\frac{1}{4}',
  '¾': '\\frac{3}{4}',
  '⅕': '\\frac{1}{5}',
  '⅖': '\\frac{2}{5}',
  '⅗': '\\frac{3}{5}',
  '⅘': '\\frac{4}{5}',
  '⅙': '\\frac{1}{6}',
  '⅚': '\\frac{5}{6}',
  '⅛': '\\frac{1}{8}',
  '⅜': '\\frac{3}{8}',
  '⅝': '\\frac{5}{8}',
  '⅞': '\\frac{7}{8}',
}

const OPERATOR_TO_TEX: Record<string, string> = {
  '∑': '\\sum',
  '∏': '\\prod',
  '∫': '\\int',
  '√': '\\sqrt',
  '∞': '\\infty',
  '≈': '\\approx',
  '≠': '\\neq',
  '≤': '\\leq',
  '≥': '\\geq',
  '±': '\\pm',
  '×': '\\times',
  '÷': '\\div',
  '·': '\\cdot',
  '∈': '\\in',
  '∉': '\\notin',
  '⊂': '\\subset',
  '⊃': '\\supset',
  '∪': '\\cup',
  '∩': '\\cap',
  '→': '\\rightarrow',
  '←': '\\leftarrow',
  '↔': '\\leftrightarrow',
  '∀': '\\forall',
  '∃': '\\exists',
  '∇': '\\nabla',
  '∂': '\\partial',
  '∧': '\\wedge',
  '∨': '\\vee',
  '¬': '\\neg',
  '°': '^{\\circ}',
}

const UNICODE_MATH_SIGNAL = /[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱ₀₁₂₃₄₅₆₇₈₉½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞∑∏∫√∞≈≠≤≥±×÷∈∉⊂⊃∪∩∀∃∇∂∧∨¬]/

export function hasUnicodeMathSignal(text: string) {
  return UNICODE_MATH_SIGNAL.test(String(text ?? ''))
}

/** 把页面复制出来的 Unicode 公式还原成 KaTeX 能排的 TeX，不改已经是命令的片段。 */
export function unicodeMathToTex(text: string) {
  const source = String(text ?? '')
  if (!source || !hasUnicodeMathSignal(source) && !/[×÷·±≤≥≠≈]/.test(source)) return source
  let result = ''
  let index = 0
  while (index < source.length) {
    const char = source[index] ?? ''
    if (SUPERSCRIPT_TO_TEX[char]) {
      const { token, end } = readMappedRun(source, index, SUPERSCRIPT_TO_TEX)
      result += `^{${token}}`
      index = end
      continue
    }
    if (SUBSCRIPT_TO_TEX[char]) {
      const { token, end } = readMappedRun(source, index, SUBSCRIPT_TO_TEX)
      result += `_{${token}}`
      index = end
      continue
    }
    if (FRACTION_TO_TEX[char]) {
      result += FRACTION_TO_TEX[char]
      index += 1
      continue
    }
    if (OPERATOR_TO_TEX[char] && !isAlreadyEscapedCommand(source, index)) {
      const tex = OPERATOR_TO_TEX[char]
      const next = source[index + 1] ?? ''
      result += /[A-Za-z]$/.test(tex) && /[A-Za-z\u3400-\u9fff]/.test(next) ? `${tex} ` : tex
      index += 1
      continue
    }
    result += char
    index += 1
  }
  return result
}

function readMappedRun(source: string, start: number, table: Record<string, string>) {
  let token = ''
  let index = start
  while (index < source.length && table[source[index] ?? '']) {
    token += table[source[index] ?? '']
    index += 1
  }
  return { token, end: index }
}

function isAlreadyEscapedCommand(source: string, index: number) {
  return index > 0 && source[index - 1] === '\\'
}
