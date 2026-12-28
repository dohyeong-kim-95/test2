import fs from 'node:fs'
import path from 'node:path'
import { build, findCalls, findTables, placesOf } from './model.mjs'

const sandbox = path.resolve(import.meta.dirname, '..')
const dots = s => s.replaceAll('->', '.')
const pathOf = arg => dots(arg).match(/^&?\s*([A-Za-z_][\w.]*)$/)?.[1] ?? null

function bind(model, table) {
  const roles = model.lookups.filter(l => l.type === table.type.name)
  const axes = new Set(roles.flatMap(r => r.axes))
  const values = new Set(roles.flatMap(r => r.values))
  const target = model.constructorsOf(table.type).find(t => t.length === table.args.length && t.every(Boolean))
  if (!target) return { problem: '표를 만드는 문법을 해석하지 못함' }
  const only = (these, those) => target.flatMap((t, i) => (these.has(t) && !those.has(t) ? [i] : []))
  const [x, y] = [only(axes, values), only(values, axes)]
  if (x.length !== 1 || y.length !== 1) return { problem: '어느 배열이 축인지 정하지 못함' }
  const [axis, value] = [pathOf(table.args[x[0]]), pathOf(table.args[y[0]])]
  if (!axis || !value) return { problem: '배열 이름을 해석하지 못함' }
  const lengths = [model.lengthOf(axis, table.file), model.lengthOf(value, table.file), table.length].filter(n => n !== null)
  if (lengths.length < 2 || new Set(lengths).size !== 1) return { axis, value, problem: `길이를 확인하지 못함: ${lengths.join(', ') || '모름'}` }
  return { axis, value, length: lengths[0] }
}

function inputsOf(model, call, owners) {
  const enclosing = model.functions.find(f => f.file === call.file && f.open < call.index && call.index < f.end)
  const read = (text, fn) => {
    const found = []
    for (const m of dots(text).matchAll(/(?<![\w.])([A-Za-z_]\w*)\s*\.\s*([A-Za-z_]\w*)/g)) {
      const param = fn?.params.find(p => p.name === m[1])
      const type = param ? [...model.structs.keys()].find(s => new RegExp(`\\b${s}\\b`).test(param.text)) : model.variables.get(m[1])
      if (!type || owners.has(type)) continue
      const globals = [...model.variables].filter(([, t]) => t === type).map(([v]) => v)
      found.push(`${param && globals.length === 1 ? globals[0] : m[1]}.${m[2]}`)
    }
    return found
  }
  const direct = read(call.input, enclosing)
  if (direct.length) return direct
  return [...call.input.matchAll(/(?<![\w.])([A-Za-z_]\w*)(\s*\()?/g)].flatMap(([, word, isCall]) => {
    if (isCall) return model.functions.filter(f => f.name === word && !f.params.length).flatMap(f => read(f.body, f))
    if (!enclosing) return []
    return [...enclosing.body.matchAll(new RegExp(`\\b${word}\\s*=(?!=)([^;]*);`, 'g'))].flatMap(m => read(m[1], enclosing))
  })
}

const model = build(sandbox)
const tables = findTables(model)
const calls = findCalls(model)
const uniq = list => [...new Set(list)]
const pairs = new Map()
const open = new Map()
for (const t of tables) {
  if (!t.args) continue
  const result = bind(model, t)
  if (result.problem) {
    open.set(t.name, result.problem)
    continue
  }
  const key = JSON.stringify([t.name, result.axis, result.value])
  if (!pairs.has(key)) pairs.set(key, { name: t.name, axis: result.axis, value: result.value, length: result.length, inputs: [], lookups: [], declared: [], new_syntax: false })
  pairs.get(key).declared.push(`${t.file}:${t.line}`)
}
const known = new Set([...pairs.values()].map(p => p.name))
for (const t of tables) if (!known.has(t.name) && !open.has(t.name)) open.set(t.name, '표는 선언되어 있는데 어떤 배열을 묶는지 모름')
for (const c of calls) if (c.table && !known.has(c.table) && !open.has(c.table)) open.set(c.table, '표를 조회하는 코드는 있는데 어느 쌍인지 모름')
const owners = new Set([...pairs.values()].flatMap(p => [p.axis, p.value]).filter(a => a.includes('.')).map(a => model.variables.get(a.split('.')[0])))
for (const p of pairs.values()) {
  const own = calls.filter(c => c.table === p.name)
  p.lookups = uniq(own.map(c => `${c.file.name}:${c.line}`))
  p.inputs = uniq(own.flatMap(c => inputsOf(model, c, owners)))
}
const unclear = calls.filter(c => !c.table)
const list = [...pairs.values()]
const answer = {
  status: list.length ? 'ok' : 'failed',
  commit: model.commit,
  pairs: list,
  needs_check: [...open].map(([name, reason]) => ({ reason, name })).concat(unclear.map(c => ({ reason: `조회하는 표를 알 수 없음: ${c.given} (${c.file.name}:${c.line})` }))),
  note: list.length ? '' : '쌍을 하나도 찾지 못함',
}
fs.writeFileSync(path.join(sandbox, 'draft.json'), JSON.stringify(answer, null, 2) + '\n')
const places = Object.fromEntries([...open].map(([name, reason]) => [name, { reason, places: placesOf(model, name), lookups: calls.filter(c => c.table === name).map(c => ({ at: `${c.file.name}:${c.line}`, input: c.input })) }]))
fs.writeFileSync(path.join(sandbox, 'unknown.json'), JSON.stringify(places, null, 2) + '\n')

console.log(`커밋 ${model.commit}`)
console.log(`표 타입: ${uniq(model.lookups.map(l => l.type)).join(', ') || '찾지 못함'}`)
console.log(`조회 함수: ${uniq(model.lookups.map(l => l.name)).join(', ') || '찾지 못함'}`)
console.log(`찾은 쌍: ${list.length}개`)
for (const p of list) console.log(`  ${p.name}: ${p.axis} -> ${p.value} (${p.length}칸, 입력 ${p.inputs.join(', ') || '모름'}, 조회 ${p.lookups.length}곳)`)
console.log(`짝을 모르는 표: ${open.size}개`)
for (const [name, reason] of open) console.log(`  ${name}: ${reason}`)
console.log('초안은 draft.json, 짝을 모르는 표의 코드 위치는 unknown.json에 적었다.')
