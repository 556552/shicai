import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { SearchSunLongitude } from 'astronomy-engine'
import { Solar } from 'lunar-javascript'
import moment from 'moment-timezone'

const fixtureUrl = new URL('../fixtures/calendar/', import.meta.url)
const acceptance = JSON.parse(await readFile(new URL('reference-acceptance.json', fixtureUrl), 'utf8'))
const timezoneFixture = JSON.parse(await readFile(new URL(acceptance.timezone.fixture, fixtureUrl), 'utf8'))

assert.equal(acceptance.schemaVersion, 'calendar-reference-acceptance-v1')
assert.equal(acceptance.astronomy.version, '2.1.19')
assert.ok(acceptance.astronomy.toleranceSeconds > 0)

function solarTermUtcMilliseconds(solar) {
  return Date.UTC(
    solar.getYear(),
    solar.getMonth() - 1,
    solar.getDay(),
    solar.getHour() - 8,
    solar.getMinute(),
    solar.getSecond(),
  )
}

let astronomyChecks = 0
let maximumDifferenceSeconds = 0
for (const year of acceptance.astronomy.sampleYears) {
  const table = Solar.fromYmdHms(year, 7, 1, 12, 0, 0).getLunar().getJieQiTable()
  for (const [name, longitude] of Object.entries(acceptance.astronomy.jieLongitudes)) {
    const solar = table[name]
    assert.ok(solar, `${year} 年缺少${name}`)
    const actualMilliseconds = solarTermUtcMilliseconds(solar)
    const reference = SearchSunLongitude(longitude, new Date(actualMilliseconds - 3 * 86_400_000), 6)
    assert.ok(reference, `Astronomy Engine 未找到 ${year} 年${name}`)
    const differenceSeconds = Math.abs(actualMilliseconds - reference.date.getTime()) / 1000
    maximumDifferenceSeconds = Math.max(maximumDifferenceSeconds, differenceSeconds)
    assert.ok(
      differenceSeconds <= acceptance.astronomy.toleranceSeconds,
      `${year} 年${name}与独立太阳黄经相差 ${differenceSeconds.toFixed(3)} 秒`,
    )
    astronomyChecks += 1
  }
}

const formatters = new Map()
function localParts(instant, zoneId) {
  let formatter = formatters.get(zoneId)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: zoneId,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    formatters.set(zoneId, formatter)
  }
  return Object.fromEntries(
    formatter.formatToParts(instant)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)]),
  )
}

function sameLocalTime(parts, local) {
  return parts.year === local.date.year &&
    parts.month === local.date.month &&
    parts.day === local.date.day &&
    parts.hour === local.time.hour &&
    parts.minute === local.time.minute &&
    parts.second === local.time.second
}

function intlInstants(local, searchWindowHours) {
  const naiveMilliseconds = Date.UTC(
    local.date.year,
    local.date.month - 1,
    local.date.day,
    local.time.hour,
    local.time.minute,
    local.time.second,
  )
  const matches = []
  for (let minute = -searchWindowHours * 60; minute <= searchWindowHours * 60; minute += 1) {
    const instant = new Date(naiveMilliseconds + minute * 60_000)
    if (sameLocalTime(localParts(instant, local.zoneId), local)) {
      matches.push(instant.toISOString().replace('.000Z', 'Z'))
    }
  }
  return matches
}

function intlOffsetSeconds(instant, zoneId) {
  const parts = localParts(instant, zoneId)
  const localMilliseconds = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  )
  return (localMilliseconds - instant.getTime()) / 1000
}

for (const vector of timezoneFixture.vectors) {
  assert.deepEqual(
    intlInstants(vector.local, acceptance.timezone.searchWindowHours),
    vector.expectedInstants,
    `${vector.id} 与宿主 ICU 时区事实不一致`,
  )
}

for (const check of acceptance.timezone.instantChecks) {
  const instant = new Date(check.instant)
  const zone = moment.tz.zone(check.zoneId)
  assert.ok(zone, `moment-timezone 缺少 ${check.zoneId}`)
  assert.equal(
    Math.round(-zone.utcOffset(instant.getTime()) * 60),
    intlOffsetSeconds(instant, check.zoneId),
    `${check.zoneId} 在 ${check.instant} 的历史偏移与宿主 ICU 不一致`,
  )
}

console.log(
  `Calendar references verified: ${astronomyChecks} solar terms (max ${maximumDifferenceSeconds.toFixed(3)}s), ` +
  `${timezoneFixture.vectors.length} timezone cases, ${acceptance.timezone.instantChecks.length} historical offsets`,
)
