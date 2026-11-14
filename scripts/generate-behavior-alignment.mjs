import { readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { gunzipSync, strFromU8, unzipSync } from 'fflate'

const SOURCE_COMMIT = '4b7fec9777e91e5a42ba8068356284006d48e282'
const SNAPSHOT_DATE = '2026-08-06'
const RETRIEVED_AT = '2026-08-13'
const THEORY_URL = 'https://theory-database.hbcptools.org/'
const MOA_URL = `https://raw.githubusercontent.com/HumanBehaviourChangeProject/ontologies/${SOURCE_COMMIT}/MechanismOfAction/BCIO-moa-hierarchy.xlsx`
const BCT_URL = `https://raw.githubusercontent.com/HumanBehaviourChangeProject/ontologies/${SOURCE_COMMIT}/BehaviourChangeTechniques/BCIO-bcto-hierarchy.xlsx`
const OUTPUT_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../src/data/behavior-mechanism-alignment-v2026-08-06.json',
)
const COMPRESSED_OUTPUT_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../src/data/behavior-mechanism-alignment-v2026-08-06.ts',
)

function decodeXml(value = '') {
  return value
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function normalizeText(value = '') {
  return decodeXml(value.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
}

function columnIndex(reference) {
  const letters = reference.match(/[A-Z]+/i)?.[0] ?? ''
  return [...letters.toUpperCase()].reduce((value, letter) => value * 26 + letter.charCodeAt(0) - 64, 0) - 1
}

function textNodes(value = '') {
  return [...value.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
    .map((match) => decodeXml(match[1]))
    .join('')
}

function parseWorkbook(bytes) {
  const archive = unzipSync(new Uint8Array(bytes))
  const worksheet = strFromU8(archive['xl/worksheets/sheet1.xml'])
  const sharedXml = archive['xl/sharedStrings.xml'] ? strFromU8(archive['xl/sharedStrings.xml']) : ''
  const sharedStrings = [...sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((match) => textNodes(match[1]))

  return [...worksheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((rowMatch) => {
    const row = []
    const cellPattern = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
    for (const cell of rowMatch[1].matchAll(cellPattern)) {
      const attributes = cell[1] ?? ''
      const body = cell[2] ?? ''
      const reference = attributes.match(/\br="([^"]+)"/)?.[1]
      if (!reference) continue
      const value = attributes.includes('t="inlineStr"')
        ? textNodes(body)
        : attributes.includes('t="s"')
          ? sharedStrings[Number(body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? -1)] ?? ''
          : decodeXml(body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '')
      row[columnIndex(reference)] = value.trim()
    }
    return row
  })
}

function splitSynonyms(value = '') {
  return [...new Set(value.split(/\s*(?:\||;)\s*/).map((item) => item.trim()).filter(Boolean))]
}

function hierarchyRows(rows) {
  const header = rows[0]
  const definitionIndex = header.findIndex((value) => value === 'Definition')
  const subontologyIndex = header.findIndex((value) => value === 'subontology')
  const synonymsIndex = header.findIndex((value) => value === 'synonyms')
  if (definitionIndex < 2 || subontologyIndex < 0) throw new Error('Unexpected HBCP hierarchy workbook format')

  const parents = new Map()
  return rows.slice(1).flatMap((row) => {
    const sourceId = row[0]?.trim()
    const depth = row.slice(1, definitionIndex).findIndex(Boolean) + 1
    if (!sourceId || depth < 1) return []
    const parentSourceId = parents.get(depth - 1)
    for (const key of [...parents.keys()]) if (key >= depth) parents.delete(key)
    parents.set(depth, sourceId)
    return [{
      sourceId,
      label: row[depth]?.trim() ?? '',
      definition: row[definitionIndex]?.trim() ?? '',
      subontology: row[subontologyIndex]?.trim() ?? '',
      synonyms: splitSynonyms(row[synonymsIndex]),
      parentSourceId,
      hierarchyDepth: depth,
    }]
  })
}

async function fetchResource(url) {
  let lastError
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url)
      if (response.ok) return response
      lastError = new Error(`Unable to download ${url}: ${response.status}`)
    } catch (error) {
      lastError = error
    }
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)))
  }
  throw lastError
}

async function fetchText(url) {
  return (await fetchResource(url)).text()
}

async function fetchBytes(url) {
  return (await fetchResource(url)).arrayBuffer()
}

async function theoryRecords(html) {
  const index = []
  const seen = new Set()
  for (const match of html.matchAll(/href="\/theory\/(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/g)) {
    const sourceId = match[1]
    if (seen.has(sourceId)) continue
    const label = normalizeText(match[2]).replace(/^\d+\s*:\s*/, '')
    if (!label) continue
    seen.add(sourceId)
    index.push({ label, sourceId })
  }
  const theories = []
  // Keep request batches small so source refreshes remain polite and reproducible.
  for (let offset = 0; offset < index.length; offset += 8) {
    const batch = await Promise.all(index.slice(offset, offset + 8).map(async ({ label, sourceId }) => {
      const sourceUrl = `${THEORY_URL}theory/${sourceId}`
      const detail = await fetchText(sourceUrl)
      const constructCount = Number(detail.match(/Number of Constructs:\s*(\d+)/i)?.[1])
      const tripleCount = Number(detail.match(/Number of Triples:\s*(\d+)/i)?.[1])
      const tripleSection = detail.match(/Theory triples[\s\S]*?<ul>([\s\S]*?)<\/ul>/i)?.[1] ?? ''
      const triples = [...tripleSection.matchAll(/<li>([\s\S]*?)<\/li>/gi)].map((match) => normalizeText(match[1]))
      if (!Number.isInteger(constructCount) || !Number.isInteger(tripleCount) || triples.length !== tripleCount) {
        throw new Error(`Theory ${sourceId} graph is incomplete: expected ${tripleCount}, found ${triples.length}`)
      }
      return {
        id: `theory:${sourceId}`,
        kind: 'theory',
        source: 'HBCP Theory Database',
        sourceId,
        label,
        definition: `${label} is a formalised behaviour change theory represented in the Human Behaviour-Change Project Theory Database by ${constructCount} constructs and ${tripleCount} stated relations.`,
        synonyms: [],
        constructCount,
        tripleCount,
        triples,
        sourceUrl,
        sourceVersion: RETRIEVED_AT,
      }
    }))
    theories.push(...batch)
  }
  return theories
}

function ontologyRecord(row, kind, source, sourceUrl) {
  return {
    id: `${kind === 'mechanism' ? 'moa' : 'bct'}:${row.sourceId}`,
    kind,
    source,
    sourceId: row.sourceId,
    label: row.label,
    definition: row.definition,
    synonyms: row.synonyms,
    ...(row.parentSourceId ? { parentSourceId: row.parentSourceId } : {}),
    hierarchyDepth: row.hierarchyDepth,
    sourceUrl,
    sourceVersion: SNAPSHOT_DATE,
  }
}

async function generateCatalog() {
  const [theoryHtml, moaBytes, bctBytes] = await Promise.all([
    fetchText(THEORY_URL),
    fetchBytes(MOA_URL),
    fetchBytes(BCT_URL),
  ])
  const theories = await theoryRecords(theoryHtml)
  const mechanisms = hierarchyRows(parseWorkbook(moaBytes))
    .filter((row) => row.subontology === 'Mechanisms of action')
    .map((row) => ontologyRecord(row, 'mechanism', 'BCIO Mechanism of Action Ontology', MOA_URL))
  const bctRows = hierarchyRows(parseWorkbook(bctBytes))
  const rootIndex = bctRows.findIndex((row) => row.label.toLowerCase() === 'behaviour change technique')
  if (rootIndex < 0) throw new Error('Behaviour change technique root was not found')
  const rootDepth = bctRows[rootIndex].hierarchyDepth
  const techniqueRows = []
  for (const row of bctRows.slice(rootIndex + 1)) {
    if (row.hierarchyDepth <= rootDepth) break
    techniqueRows.push(row)
  }
  const techniqueRecords = techniqueRows.map((row) => ontologyRecord(
    row,
    'technique',
    'Behaviour Change Technique Ontology',
    BCT_URL,
  ))

  const entries = [...theories, ...mechanisms, ...techniqueRecords]
  const counts = {
    theories: theories.length,
    mechanisms: mechanisms.length,
    techniques: techniqueRecords.length,
    total: entries.length,
  }
  const expected = { theories: 76, mechanisms: 571, techniques: 305, total: 952 }
  if (JSON.stringify(counts) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected catalog counts: ${JSON.stringify(counts)}`)
  }
  if (new Set(entries.map((entry) => entry.id)).size !== entries.length) {
    throw new Error('Duplicate alignment record IDs detected')
  }

  return {
    schemaVersion: 1,
    catalogVersion: '4.0.0',
    snapshotDate: SNAPSHOT_DATE,
    retrievedAt: RETRIEVED_AT,
    sourceCommit: SOURCE_COMMIT,
    counts,
    sources: [
      { name: 'HBCP Theory Database', url: THEORY_URL, version: RETRIEVED_AT },
      { name: 'BCIO Mechanism of Action Ontology', url: MOA_URL, version: SNAPSHOT_DATE },
      { name: 'Behaviour Change Technique Ontology', url: BCT_URL, version: SNAPSHOT_DATE },
    ],
    entries,
  }
}

if (process.argv.includes('--check')) {
  const [existing, existingCompressed] = await Promise.all([
    readFile(OUTPUT_PATH, 'utf8'),
    readFile(COMPRESSED_OUTPUT_PATH, 'utf8'),
  ])
  const encoded = existingCompressed.match(/^export default '([A-Za-z\d+/=]+)'$/)?.[1]
  const catalog = JSON.parse(existing)
  const actualCounts = {
    theories: catalog.entries.filter((entry) => entry.kind === 'theory').length,
    mechanisms: catalog.entries.filter((entry) => entry.kind === 'mechanism').length,
    techniques: catalog.entries.filter((entry) => entry.kind === 'technique').length,
    total: catalog.entries.length,
  }
  const expectedCounts = { theories: 76, mechanisms: 571, techniques: 305, total: 952 }
  if (!encoded || strFromU8(gunzipSync(Buffer.from(encoded, 'base64'))) !== existing) throw new Error('The compressed behavior alignment catalog does not match the auditable JSON snapshot')
  if (JSON.stringify(actualCounts) !== JSON.stringify(expectedCounts) || new Set(catalog.entries.map((entry) => entry.id)).size !== expectedCounts.total) throw new Error(`Invalid checked-in behavior alignment catalog: ${JSON.stringify(actualCounts)}`)
  console.log('Behavior alignment catalog is current: 952 records')
} else {
  const output = JSON.stringify(await generateCatalog())
  // Node 的压缩器生成更小的标准 gzip；前端仍用原解码器读取同一份权威快照。
  const compressedOutput = `export default '${gzipSync(output, { level: 9 }).toString('base64')}'`
  await Promise.all([
    writeFile(OUTPUT_PATH, output),
    writeFile(COMPRESSED_OUTPUT_PATH, compressedOutput),
  ])
  console.log(`Generated ${OUTPUT_PATH}: 952 records`)
}
