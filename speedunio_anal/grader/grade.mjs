import fs from 'node:fs'
import { readAnswer } from './format.mjs'
import { compare } from './compare.mjs'

const EXIT = { pass: 0, fail: 10, unsubmitted: 20, error: 30 }
const LABEL = { pass: '합격', fail: '불합격', unsubmitted: '미제출 (제출 플래그 0)', error: '채점기 오류' }

function readKey(file) {
  const key = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (!Array.isArray(key.pairs) || key.pairs.length === 0) throw new Error('정답지에 쌍이 없음')
  if (!key.pairs.every(p => p.name && p.axis && p.value)) throw new Error('정답지의 쌍이 올바르지 않음')
  return key
}

function grade(answerFile, keyFile) {
  const key = readKey(keyFile)
  const { answer, errors } = readAnswer(answerFile)
  if (errors.length) return { result: 'unsubmitted', reasons: errors }
  return compare(answer, key)
}

function show(r) {
  const pair = p => `${p.name}: ${p.axis} -> ${p.value}`
  const lines = [`결과: ${LABEL[r.result]}`]
  if (r.expected) lines.push(`맞은 쌍: ${r.found}/${r.expected}`)
  const list = (title, items) => { 
    if (!items?.length) return
    lines.push(title)
    for (const i of items) lines.push(`  ${i.replace(/\p{Cc}/gu, c => JSON.stringify(c).slice(1, -1))}`)
  }
  list('이유', r.reasons)
  list('빠진 쌍', r.missing?.map(pair))
  list('틀린 쌍', r.wrong?.map(pair))
  list('표기만 다를 수 있는 쌍 (리드가 확인)', r.notation?.map(n => `${pair(n.answer)}  |  정답 ${pair(n.key)}`))
  list('참고 (합격에 영향 없음)', r.reference?.map(d => `${d.pair ? d.pair + ' ' : ''}${d.item}: 답 ${JSON.stringify(d.answer)}, 정답 ${JSON.stringify(d.key)}`))
  return lines.join('\n')
}

const args = process.argv.slice(2)
const files = args.filter(a => a !== '--json')
const json = args.includes('--json')
const render = r => (json ? JSON.stringify(r, null, 2) : show(r))
let report
let output
try {
  if (files.length !== 2) throw new Error('사용법: node grader/grade.mjs <answer.json> <정답지.json> [--json]')
  report = grade(...files)
  output = render(report)
} catch (e) {
  report = { result: 'error', reasons: [e.message] }
  output = render(report)
}
process.stdout.write(output + '\n')
process.exitCode = EXIT[report.result]
