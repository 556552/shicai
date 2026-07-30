declare module 'lunar-javascript' {
  export type LunarSolar = {
    getYear(): number
    getMonth(): number
    getDay(): number
    getHour(): number
    getMinute(): number
    getSecond(): number
    toYmdHms(): string
    toYmd(): string
  }

  export type LunarDate = {
    getJieQiTable(): Record<string, LunarSolar>
    getSolar(): LunarSolar
  }

  export const Solar: {
    fromYmdHms(year: number, month: number, day: number, hour: number, minute: number, second: number): {
      getLunar(): LunarDate
    }
  }

  export const Lunar: {
    fromYmd(year: number, month: number, day: number): LunarDate
  }
}
