import { Lunar } from 'lunar-javascript'
import { validateCivilDate } from './civil'
import { calendarError, isCalendarEngineError } from './errors'
import type { CivilDate } from './types'

export type LunarDateInput = {
  year: number
  month: number
  day: number
  leapMonth: boolean
}

const LUNAR_MONTH_NAMES = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月']
const LUNAR_DAY_NAMES = [
  '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十',
]

export function formatLunarDate(input: LunarDateInput) {
  return `${input.year}年${input.leapMonth ? '闰' : ''}${LUNAR_MONTH_NAMES[input.month - 1] ?? `${input.month}月`}${LUNAR_DAY_NAMES[input.day - 1] ?? input.day}`
}

export function lunarToCivilDate(input: LunarDateInput): CivilDate {
  if (!Number.isInteger(input.year) || !Number.isInteger(input.month) || input.month < 1 || input.month > 12 ||
    !Number.isInteger(input.day) || input.day < 1 || input.day > 30) {
    throw calendarError('INVALID_DATE', '请输入有效的农历日期。', input)
  }
  try {
    const lunar = Lunar.fromYmd(input.year, input.leapMonth ? -input.month : input.month, input.day)
    const solar = lunar.getSolar()
    const date = { year: solar.getYear(), month: solar.getMonth(), day: solar.getDay() }
    validateCivilDate(date)
    return date
  } catch (error) {
    if (isCalendarEngineError(error)) throw error
    const leapMessage = input.leapMonth ? '；该年可能没有所选闰月' : ''
    throw calendarError('INVALID_DATE', `农历日期不存在${leapMessage}。`, input)
  }
}
