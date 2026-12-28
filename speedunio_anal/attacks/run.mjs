import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { isDeepStrictEqual } from 'node:util'

const here = import.meta.dirname
const root = path.join(here, 'cases')
const manifestFile = path.join(here, 'manifest.json')
const args = process.argv.slice(2)
const hashes = () => Object.fromEntries(fs.readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(e => e.isFile())
  .map(e => path.join(e.parentPath, e.name))
  .map(f => [path.relative(root, f).replaceAll('\\', '/'), createHash('sha256').update(fs.readFileSync(f)).digest('hex')])
  .sort(([a], [b]) => (a < b ? -1 : 1)))

if (args[0] === '--write-manifest') {
  fs.writeFileSync(manifestFile, JSON.stringify(hashes(), null, 1) + '\n')
  process.exit(0)
}

const grader = path.resolve(args[0] ?? path.join(here, '../grader/grade.mjs'))
const EXIT = { pass: 0, fail: 10, unsubmitted: 20, error: 30 }
const LABEL = { pass: '합격', fail: '불합격', unsubmitted: '미제출 (제출 플래그 0)', error: '채점기 오류' }
const FIELDS = ['key', 'expect', 'spec', 'why', 'notation', 'reference', 'reason', 'report']

const execute = argv => new Promise(resolve => {
  execFile(process.execPath, [grader, ...argv], { timeout: 60000, maxBuffer: 1 << 28 }, (error, stdout) => resolve({ code: error ? error.code : 0, stdout }))
})

async function run(name) {
  const spec = JSON.parse(fs.readFileSync(path.join(root, name, 'case.json'), 'utf8'))
  const key = spec.key.endsWith('.json') ? path.join(root, name, spec.key) : path.join(here, '../answers', `${spec.key}.json`)
  const files = [path.join(root, name, 'answer.json'), key]
  const [asJson, asText] = await Promise.all([execute([...files, '--json']), execute(files)])
  let report = {}
  try { report = JSON.parse(asJson.stdout) } catch { report = { result: 'crash' } }
  const problems = []
  for (const k of Object.keys(spec)) if (!FIELDS.includes(k)) problems.push(`case.json에 모르는 항목 ${k}`)
  if (!(spec.expect in EXIT)) problems.push('case.json의 expect가 올바르지 않음')
  if (report.result !== spec.expect) problems.push(`기대 ${spec.expect}, 실제 ${report.result}`)
  if (asJson.code !== EXIT[spec.expect]) problems.push(`종료 코드 ${asJson.code}`)
  if (asText.code !== EXIT[spec.expect]) problems.push(`글 출력의 종료 코드 ${asText.code}`)
  if (asText.stdout.split('\n')[0] !== `결과: ${LABEL[spec.expect]}`) problems.push('글 출력의 결과가 다름')
  if (spec.expect === 'unsubmitted' || spec.expect === 'error') {
    if (!spec.reason || !report.reasons?.[0]?.includes(spec.reason)) problems.push(`이유가 다름: ${report.reasons?.[0]}`)
  } else {
    const { reasons, missing, wrong, notation } = report
    if (!isDeepStrictEqual({ reasons, missing, wrong, notation }, spec.report)) problems.push('이유나 쌍 목록이 다름')
  }
  if (spec.notation !== undefined && report.notation?.length !== spec.notation) problems.push(`표기 후보 기대 ${spec.notation}, 실제 ${report.notation?.length}`)
  if (spec.reference !== undefined && !report.reference?.some(r => r.item === spec.reference)) problems.push(`참고 목록에 ${spec.reference} 없음`)
  return { name, spec, problems }
}

const cases = fs.readdirSync(root).sort()
const intact = isDeepStrictEqual(hashes(), JSON.parse(fs.readFileSync(manifestFile, 'utf8')))
if (!intact) console.log('어긋남  사례 파일이 manifest.json과 다름')
const queue = [...cases]
const results = []
await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) results.push(await run(queue.shift())) }))
results.sort((a, b) => a.name.localeCompare(b.name))
const bad = results.filter(r => r.problems.length)
for (const r of bad) console.log(`어긋남  ${r.name}: ${r.problems.join('; ')}\n        ${r.spec.why} [${r.spec.spec}]`)
console.log(`${results.length}개 중 ${results.length - bad.length}개가 기대대로 나옴`)
process.exitCode = bad.length || !results.length || !intact ? 1 : 0
