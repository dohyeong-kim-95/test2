import fs from 'node:fs'
import path from 'node:path'
import { NODE, launch } from './launch.mjs'
import { inspect } from './inspect.mjs'

const root = path.resolve(import.meta.dirname, '..')
const commit = process.argv[2]
if (!/^[0-9a-f]{7}$/.test(commit ?? '')) throw new Error('사용법: node lead/run.mjs <커밋 번호>')

const used = fs.readdirSync(root).map(n => Number(n.match(/^sandbox_H(\d+)$/)?.[1] ?? 0))
const id = `H${String(Math.max(0, ...used) + 1).padStart(2, '0')}`
const sandbox = path.join(root, `sandbox_${id}`)
const logs = path.join(root, 'runs', id)
fs.mkdirSync(path.join(sandbox, 'program'), { recursive: true })
const original = path.join(root, 'programs', commit)
const copy = path.join(sandbox, 'program', commit)
fs.cpSync(original, copy, { recursive: true })
fs.cpSync(path.join(root, 'tool'), path.join(sandbox, 'tool'), { recursive: true })
fs.copyFileSync(path.join(root, 'grader', 'format.mjs'), path.join(sandbox, 'tool', 'format.mjs'))

const listing = dir => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.relative(dir, path.join(e.parentPath, e.name))).sort()
const same = () => {
  const [a, b] = [listing(original), listing(copy)]
  return a.length === b.length && a.every((n, i) => n === b[i] && fs.readFileSync(path.join(original, n)).equals(fs.readFileSync(path.join(copy, n))))
}
const forbidden = listing(sandbox).filter(n => /\.ini$/i.test(n) || /answer/i.test(n))
if (forbidden.length) throw new Error(`샌드박스에 넣으면 안 되는 파일: ${forbidden.join(', ')}`)
if (!same()) throw new Error('코드 복사본이 원본과 다름')

const prompt = fs.readFileSync(path.join(root, 'tool', 'instructions.md'), 'utf8')
if (!prompt.includes(`${NODE} tool/extract.mjs`)) throw new Error('지시문의 명령이 허용한 명령과 다름')
const { stream, exit, stopped, seconds } = await launch({ sandbox, logs, prompt })

const { events, uses, outside, leaked, outsideRead } = inspect(stream, sandbox)
const last = events.findLast(e => e.type === 'result')
const report = {
  id, commit, seconds, stopped, exit, model: events.find(e => e.subtype === 'init')?.model, tools: events.find(e => e.subtype === 'init')?.tools,
  uses: uses.map(u => `${u.name} ${u.input.command ?? u.input.file_path ?? `${u.input.pattern ?? ''} ${u.input.path ?? ''}`}`.replaceAll(sandbox, '.')),
  outside, leaked, outsideRead, programUnchanged: same(),
  toolChanged: listing(path.join(root, 'tool')).filter(n => !fs.existsSync(path.join(sandbox, 'tool', n)) || !fs.readFileSync(path.join(root, 'tool', n)).equals(fs.readFileSync(path.join(sandbox, 'tool', n)))),
  denied: last?.permission_denials ?? [], turns: last?.num_turns, cost: last?.total_cost_usd, said: last?.result,
}
fs.writeFileSync(path.join(logs, 'report.json'), JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify(report, null, 2))
