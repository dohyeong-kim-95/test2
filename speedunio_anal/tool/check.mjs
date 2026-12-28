import path from 'node:path'
import { readAnswer } from './format.mjs'
import { build } from './model.mjs'
import { lineAt, linkedParts, mentions, statements } from './code.mjs'

const sandbox = path.resolve(import.meta.dirname, '..')
const squeeze = s => s.replace(/\s+/g, '')
const { answer, errors } = readAnswer(path.join(sandbox, 'answer.json'))
if (errors.length) {
  console.log('형식: 틀림')
  for (const e of errors) console.log(`  ${e}`)
  process.exit(1)
}
console.log('형식: 맞음')

const model = build(sandbox)
const callNames = model.lookups.map(l => l.name)

function problemsOf(pair) {
  const problems = []
  const parts = []
  for (const e of pair.evidence) {
    const file = model.files.find(f => f.name === e.file.replaceAll('\\', '/'))
    if (!file || e.line > file.starts.length) {
      problems.push(`근거 위치가 없음: ${e.file}:${e.line}`)
      continue
    }
    const from = file.starts[e.line - 1]
    const want = squeeze(e.code)
    if (!squeeze(file.raw.slice(from, from + e.code.length * 4 + 400)).startsWith(want)) {
      problems.push(`근거 코드가 그 위치와 다름: ${e.file}:${e.line}`)
      continue
    }
    const last = e.line + e.code.trim().split('\n').length - 1
    for (const s of statements(file)) {
      if (lineAt(file, s.end - 1) < e.line || lineAt(file, s.start) > last) continue
      if (callNames.some(n => mentions(s.text, n))) continue
      parts.push(...linkedParts(s.text, pair.name))
    }
  }
  for (const array of [pair.axis, pair.value]) if (!parts.some(p => mentions(p, array))) problems.push(`${array}: 표 이름과 같은 문장에 없음`)
  const [x, y] = [pair.axis, pair.value].map(a => model.lengthOf(a, pair.evidence[0].file))
  if (x === null || y === null) problems.push('배열 선언을 찾지 못함')
  else if (x !== y) problems.push(`길이가 다름: ${x}, ${y}`)
  return problems
}

const fresh = answer.pairs.filter(p => p.new_syntax)
const bad = fresh.map(p => [p.name, problemsOf(p)]).filter(([, problems]) => problems.length)
console.log(`근거: 새 문법 ${fresh.length}쌍 중 ${bad.length}쌍 탈락`)
for (const [name, problems] of bad) for (const p of problems) console.log(`  ${name}: ${p}`)
process.exitCode = bad.length ? 1 : 0
