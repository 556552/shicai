import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Solar } from 'lunar-javascript'
import moment from 'moment-timezone'

const OUTPUT_DIR = resolve('fixtures/calendar')
const GAN = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸']
const ZHI = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥']
const JIE = ['小寒', '立春', '惊蛰', '清明', '立夏', '芒种', '小暑', '立秋', '白露', '寒露', '立冬', '大雪']

function pad(value) {
  return `${value}`.padStart(2, '0')
}

function localPartsFromUtcMilliseconds(milliseconds) {
  const value = new Date(milliseconds)
  return {
    year: value.getUTCFullYear(),
    month: value.getUTCMonth() + 1,
    day: value.getUTCDate(),
    hour: value.getUTCHours(),
    minute: value.getUTCMinutes(),
    second: value.getUTCSeconds(),
  }
}

function addLocalSeconds(parts, seconds) {
  return localPartsFromUtcMilliseconds(Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second + seconds,
  ))
}

function exactInput(parts, zoneId = 'Asia/Shanghai') {
  return {
    date: { year: parts.year, month: parts.month, day: parts.day },
    time: {
      kind: 'observed',
      time: { hour: parts.hour, minute: parts.minute, second: parts.second },
      resolution: 'second',
    },
    zoneId,
  }
}

function referencePillars(parts, ruleId = 'standard_bazi_v1') {
  const lunar = Solar.fromYmdHms(
    parts.year,
    parts.month,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  ).getLunar()
  const day = ruleId === 'standard_bazi_v1' ? lunar.getDayInGanZhiExact() : lunar.getDayInGanZhiExact2()
  const dayStem = GAN.indexOf(day[0])
  const hourBranch = Math.floor(((parts.hour + 1) % 24) / 2)
  const hour = `${GAN[(dayStem * 2 + hourBranch) % 10]}${ZHI[hourBranch]}`
  return [lunar.getYearInGanZhiExact(), lunar.getMonthInGanZhiExact(), day, hour].join(' ')
}

function engineVector(id, parts, ruleId = 'standard_bazi_v1') {
  return {
    id,
    input: exactInput(parts),
    ruleId,
    expected: { candidateCount: 1, pillars: [referencePillars(parts, ruleId)] },
  }
}

function fixtureFile(reference, vectors) {
  return {
    schemaVersion: 'calendar-golden-v1',
    reference,
    referenceVersions: {
      lunar: 'lunar-javascript@1.7.7',
      timezone: `moment-timezone@${moment.tz.version}/${moment.tz.dataVersion}`,
    },
    vectorCount: vectors.length,
    vectors,
  }
}

function writeFixture(name, value) {
  const content = `${JSON.stringify(value, null, 2)}\n`
  writeFileSync(resolve(OUTPUT_DIR, name), content)
  return { name, sha256: createHash('sha256').update(content).digest('hex'), vectors: value.vectorCount }
}

mkdirSync(OUTPUT_DIR, { recursive: true })

const fixedPillars = Array.from({ length: 60 }, (_, index) => {
  const parts = localPartsFromUtcMilliseconds(Date.UTC(2000, 0, 7 + index, 12, 0, 0))
  return engineVector(`fixed-cycle-${String(index + 1).padStart(2, '0')}`, parts)
})

const yearBoundaries = [1990, 2000, 2026].flatMap((year) => {
  const solar = Solar.fromYmdHms(year, 7, 1, 12, 0, 0).getLunar().getJieQiTable()['立春']
  const boundary = {
    year: solar.getYear(), month: solar.getMonth(), day: solar.getDay(),
    hour: solar.getHour(), minute: solar.getMinute(), second: solar.getSecond(),
  }
  return [-1, 0, 1].map((offset) => engineVector(`li-chun-${year}-${offset < 0 ? 'before' : offset ? 'after' : 'exact'}`, addLocalSeconds(boundary, offset)))
})

const monthBoundaries = JIE.flatMap((name) => {
  const solar = Solar.fromYmdHms(2026, 7, 1, 12, 0, 0).getLunar().getJieQiTable()[name]
  const boundary = {
    year: solar.getYear(), month: solar.getMonth(), day: solar.getDay(),
    hour: solar.getHour(), minute: solar.getMinute(), second: solar.getSecond(),
  }
  return [-1, 0, 1].map((offset) => engineVector(`jie-${name}-${offset < 0 ? 'before' : offset ? 'after' : 'exact'}`, addLocalSeconds(boundary, offset)))
})

const dayTimes = [
  [22, 59, 59], [23, 0, 0], [23, 59, 59], [0, 0, 0], [0, 0, 1],
]
const dayBoundaries = ['standard_bazi_v1', 'midnight_day_v1'].flatMap((ruleId) => dayTimes.map(([hour, minute, second]) => {
  const day = hour === 0 ? 2 : 1
  return engineVector(`day-${ruleId}-${pad(hour)}${pad(minute)}${pad(second)}`, {
    year: 1990, month: 1, day, hour, minute, second,
  }, ruleId)
}))

const hourBoundaries = Array.from({ length: 12 }, (_, index) => index * 2 + 1).flatMap((hour) => [
  engineVector(`hour-${pad(hour)}-before`, { year: 1990, month: 1, day: 1, hour: hour - 1, minute: 59, second: 59 }),
  engineVector(`hour-${pad(hour)}-exact`, { year: 1990, month: 1, day: 1, hour, minute: 0, second: 0 }),
])

const timezoneVectors = [
  ['shanghai-standard', 1990, 1, 1, 12, 0, 0, 'Asia/Shanghai', ['1990-01-01T04:00:00Z']],
  ['new-york-overlap', 2024, 11, 3, 1, 30, 0, 'America/New_York', ['2024-11-03T05:30:00Z', '2024-11-03T06:30:00Z']],
  ['new-york-gap', 2024, 3, 10, 2, 30, 0, 'America/New_York', []],
  ['kathmandu-quarter', 2026, 7, 17, 12, 0, 0, 'Asia/Kathmandu', ['2026-07-17T06:15:00Z']],
  ['kolkata-half', 2026, 7, 17, 12, 0, 0, 'Asia/Kolkata', ['2026-07-17T06:30:00Z']],
  ['eucla-quarter', 2026, 7, 17, 12, 0, 0, 'Australia/Eucla', ['2026-07-17T03:15:00Z']],
  ['st-johns-half', 2026, 7, 17, 12, 0, 0, 'America/St_Johns', ['2026-07-17T14:30:00Z']],
  ['chatham-quarter', 2026, 7, 17, 12, 0, 0, 'Pacific/Chatham', ['2026-07-16T23:15:00Z']],
  ['apia-skipped-day', 2011, 12, 30, 12, 0, 0, 'Pacific/Apia', []],
  ['lord-howe-overlap', 2024, 4, 7, 1, 45, 0, 'Australia/Lord_Howe', ['2024-04-06T14:45:00Z', '2024-04-06T15:15:00Z']],
  ['utc', 2026, 7, 17, 12, 0, 0, 'UTC', ['2026-07-17T12:00:00Z']],
  ['paris-summer', 2026, 7, 17, 12, 0, 0, 'Europe/Paris', ['2026-07-17T10:00:00Z']],
].map(([id, year, month, day, hour, minute, second, zoneId, expectedInstants]) => ({
  id,
  local: { date: { year, month, day }, time: { hour, minute, second }, zoneId },
  expectedInstants,
}))

const manifest = [
  writeFixture('fixed-pillars.json', fixtureFile('Independent lunar sexagenary APIs; 60-day cycle', fixedPillars)),
  writeFixture('year-boundary.json', fixtureFile('Li Chun boundary at -1s, exact, +1s', yearBoundaries)),
  writeFixture('month-boundary.json', fixtureFile('Twelve Jie boundaries at -1s, exact, +1s', monthBoundaries)),
  writeFixture('day-boundary.json', fixtureFile('Zi-start and civil-midnight day rules', dayBoundaries)),
  writeFixture('hour-boundary.json', fixtureFile('All twelve two-hour civil boundaries', hourBoundaries)),
  writeFixture('timezone.json', fixtureFile('Pinned IANA transition and fractional-offset cases', timezoneVectors)),
]
const totalVectors = manifest.reduce((total, item) => total + item.vectors, 0)
writeFileSync(resolve(OUTPUT_DIR, 'manifest.json'), `${JSON.stringify({
  schemaVersion: 'calendar-golden-manifest-v1',
  totalVectors,
  files: manifest,
}, null, 2)}\n`)
console.log(`Generated ${totalVectors} frozen calendar vectors in ${OUTPUT_DIR}`)
