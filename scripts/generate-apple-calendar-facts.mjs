import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Solar } from 'lunar-javascript'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const resourceDirectory = path.join(projectRoot, 'apple-client', 'Sources', 'ShicaiAppleUI', 'Resources')
const testResourceDirectory = path.join(projectRoot, 'apple-client', 'Tests', 'ShicaiAppleUITests', 'Resources')
const factsPath = path.join(resourceDirectory, 'calendar-facts-v1.json')
const webFactsPath = path.join(projectRoot, 'src', 'calendar', 'calendar-facts-v1.json')
const fixtureSourcePath = path.join(projectRoot, 'fixtures', 'calendar', 'fixed-pillars.json')
const fixtureTargetPath = path.join(testResourceDirectory, 'fixed-pillars.json')
const jieNames = ['小寒', '立春', '惊蛰', '清明', '立夏', '芒种', '小暑', '立秋', '白露', '寒露', '立冬', '大雪']

const years = []
for (let year = 1899; year <= 2101; year += 1) {
  const table = Solar.fromYmdHms(year, 7, 1, 12, 0, 0).getLunar().getJieQiTable()
  const terms = jieNames.map((name) => {
    const solar = table[name]
    if (!solar || solar.getYear() !== year) throw new Error(`${year} 年缺少 ${name} 节气事实`)
    const instantEpochSeconds = Math.floor(Date.UTC(
      solar.getYear(),
      solar.getMonth() - 1,
      solar.getDay(),
      solar.getHour() - 8,
      solar.getMinute(),
      solar.getSecond(),
    ) / 1000)
    return { name, instantEpochSeconds, sourceCivilTime: solar.toYmdHms() }
  }).sort((left, right) => left.instantEpochSeconds - right.instantEpochSeconds)
  years.push({ year, terms })
}

const factsSource = `${JSON.stringify({
  schemaVersion: 'shicai-apple-calendar-facts-v1',
  supportedBirthYears: { min: 1900, max: 2100 },
  source: 'lunar-javascript@1.7.7',
  sourceTimeZone: 'Asia/Shanghai',
  generatedRange: { min: 1899, max: 2101 },
  years,
}, null, 2)}\n`
const fixtureSource = await readFile(fixtureSourcePath, 'utf8')

if (process.argv.includes('--check')) {
  await assertCurrent(factsPath, factsSource)
  await assertCurrent(webFactsPath, factsSource)
  await assertCurrent(fixtureTargetPath, fixtureSource)
} else {
  await Promise.all([
    writeGenerated(factsPath, factsSource),
    writeGenerated(webFactsPath, factsSource),
    writeGenerated(fixtureTargetPath, fixtureSource),
  ])
}

async function writeGenerated(filePath, content) {
  await mkdir(path.dirname(filePath), { recursive: true })
  await writeFile(filePath, content)
}

async function assertCurrent(filePath, expected) {
  const current = await readFile(filePath, 'utf8').catch(() => '')
  if (current !== expected) throw new Error(`${path.relative(projectRoot, filePath)} 未更新，请运行 node scripts/generate-apple-calendar-facts.mjs`)
}
