import { closing, escape, lineAt, load, splitTop, statements } from './code.mjs'

const CONTROL = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'sizeof', 'else', 'do', 'defined'])
const NOT_TYPE = new Set([...CONTROL, 'case', 'goto', 'break', 'continue', 'new', 'delete', 'throw', 'struct', 'class', 'enum', 'union', 'namespace', 'typename', 'using', 'typedef', 'extern', 'static', 'const', 'volatile', 'constexpr', 'inline', 'mutable', 'unsigned', 'signed'])
const dots = s => s.replaceAll('->', '.')

function topLevel(body) {
  let out = ''
  let depth = 0
  for (const c of body) {
    if (c === '{') depth++
    if (depth === 0) out += c
    if (c === '}' && --depth === 0) out += ';'
  }
  return out.split(';').map(s => s.trim()).filter(Boolean)
}

function arrayMember(text) {
  let m = text.match(/\(\s*[&*]\s*(\w+)\s*\)\s*\[([^\]]*)\]\s*$/)
  if (m) return { name: m[1], extent: m[2].trim() }
  m = text.match(/^[^()=]*?(\w+)\s*\[([^\]]*)\]\s*$/)
  return m ? { name: m[1], extent: m[2].trim() } : null
}

function paramOf(text) {
  const clean = text.replace(/=.*$/s, '').trim()
  const wrapped = clean.match(/\(\s*[&*]+\s*(\w+)\s*\)/)
  const last = clean.match(/(\w+)\s*(?:\[[^\]]*\])?\s*$/)
  return { name: wrapped?.[1] ?? last?.[1] ?? '', text: clean }
}

function findStructs(files) {
  const structs = new Map()
  for (const file of files) {
    for (const m of file.code.matchAll(/\b(?:struct|class)\s+(\w+)\s*(?:final\s*)?(?::[^;{}()]*)?\{/g)) {
      const open = m.index + m[0].length - 1
      const end = closing(file.code, open)
      if (end < 0) continue
      const before = file.code.slice(Math.max(0, m.index - 400), m.index).match(/template\s*<([^<>]*)>\s*$/)
      const body = file.code.slice(open + 1, end)
      const members = topLevel(body)
      const after = file.code.slice(end + 1, end + 200).match(/^\s*(\w+)\s*(?:\[[^\]]*\])?\s*;/)
      const found = {
        name: m[1], file, body, members,
        arrays: members.map(arrayMember).filter(Boolean),
        parameters: before ? splitTop(before[1]).map(p => p.match(/(\w+)\s*(?:=.*)?$/)?.[1]) : [],
        instance: after?.[1],
      }
      const old = structs.get(m[1])
      if (!old || old.members.length < members.length) structs.set(m[1], found)
    }
  }
  return structs
}

function findFunctions(files) {
  const list = []
  for (const file of files) {
    const { code } = file
    for (const m of code.matchAll(/\)\s*(?:const|noexcept|override|\s)*\{/g)) {
      let depth = 0
      let i = m.index
      for (; i >= 0; i--) {
        if (code[i] === ')') depth++
        else if (code[i] === '(' && --depth === 0) break
        else if (code[i] === ';' || code[i] === '}') { i = -1; break }
      }
      if (i < 0) continue
      const head = code.slice(Math.max(0, i - 200), i).match(/(\w+)\s*$/)
      if (!head || CONTROL.has(head[1])) continue
      const open = m.index + m[0].length - 1
      const lineStart = code.lastIndexOf('\n', i) + 1
      let end = closing(code, open)
      if (/\S/.test(code[lineStart])) {
        const flush = code.indexOf('\n}', open)
        if (flush >= 0 && (end < 0 || flush + 1 < end)) end = flush + 1
      }
      if (end < 0) continue
      list.push({ name: head[1], file, start: i, open, end, params: splitTop(code.slice(i + 1, m.index)).map(paramOf), body: code.slice(open + 1, end) })
    }
  }
  return list
}

function findLookups(structs, functions) {
  const lookups = []
  for (const f of functions) {
    if (f.params.length !== 2) continue
    f.params.forEach((table, at) => {
      const type = [...structs.values()].find(s => s.arrays.length === 2 && /[&*]/.test(table.text) && new RegExp(`\\b${s.name}\\b`).test(table.text))
      const input = f.params[1 - at]
      if (!type || !input.name || /[&*[]/.test(input.text)) return
      const body = dots(f.body)
      const op = '(?:[<>]=?|==)'
      const axes = type.arrays.map(a => a.name).filter(name => {
        const cell = `\\b${table.name}\\s*\\.\\s*${name}\\s*\\[[^\\]]*\\]`
        return new RegExp(`\\b${input.name}\\s*\\)?\\s*${op}\\s*\\(?\\s*${cell}|${cell}\\s*\\)?\\s*${op}\\s*\\(?\\s*${input.name}\\b`).test(body)
      })
      const values = type.arrays.map(a => a.name).filter(name => !axes.includes(name) && new RegExp(`\\b${table.name}\\s*\\.\\s*${name}\\b`).test(body))
      if (axes.length && values.length) lookups.push({ name: f.name, type: type.name, tableAt: at, axes, values, file: f.file.name })
    })
  }
  return lookups
}

function constructorsOf(type) {
  const list = []
  for (const m of type.body.matchAll(new RegExp(`\\b${type.name}\\s*\\(`, 'g'))) {
    const open = m.index + m[0].length - 1
    const end = closing(type.body, open)
    const rest = type.body.slice(end + 1)
    const init = rest.match(/^\s*(?:noexcept\s*)?:([^;]*?)\{\s*\}?/)
    if (end < 0 || !init) continue
    const params = splitTop(type.body.slice(open + 1, end)).map(paramOf)
    const target = params.map(p => {
      const hits = splitTop(init[1]).filter(s => new RegExp(`^\\w+\\s*[({][^)}]*\\b${p.name}\\b`).test(s))
      return hits.length === 1 ? hits[0].match(/^\w+/)[0] : null
    })
    list.push(target)
  }
  return list
}

export function build(sandbox) {
  const source = load(sandbox)
  const { files } = source
  const constants = new Map(files.flatMap(f => f.constants))
  const size = (text, depth = 0) => {
    if (text === null || text === undefined || depth > 5) return null
    const words = text.replace(/\b(0x[\da-f]+|\d+)[ul]+\b/gi, '$1').replace(/\b[A-Za-z_]\w*\b/g, w => (constants.has(w) ? `(${size(constants.get(w), depth + 1)})` : 'null'))
    if (!/^[\s\da-fx()+*/-]+$/i.test(words)) return null
    const value = Number(Function(`return (${words})`)())
    return Number.isInteger(value) && value > 0 ? value : null
  }
  const structs = findStructs(files)
  const functions = findFunctions(files)
  const lookups = findLookups(structs, functions)
  const typeNames = new Map()
  for (const { type } of lookups) typeNames.set(type, { type: structs.get(type), given: null })
  for (const file of files) {
    for (const m of file.code.matchAll(/\busing\s+(\w+)\s*=\s*(?:struct\s+)?(\w+)\s*(?:<([^;]*)>)?\s*;|\btypedef\s+(?:struct\s+)?(\w+)\s*(?:<([^;]*)>)?\s+(\w+)\s*;/g)) {
      const [alias, from, given] = m[1] ? [m[1], m[2], m[3]] : [m[6], m[4], m[5]]
      if (typeNames.has(from)) typeNames.set(alias, { type: typeNames.get(from).type, given: given ? splitTop(given) : typeNames.get(from).given })
    }
  }
  const variables = new Map()
  const arrays = new Map()
  for (const s of structs.values()) if (s.instance && !NOT_TYPE.has(s.instance)) variables.set(s.instance, s.name)
  for (const file of files) {
    for (const m of file.code.matchAll(/\b([A-Za-z_]\w*)\s+([A-Za-z_]\w*)\s*(?=[;={])/g)) if (structs.has(m[1]) && !typeNames.has(m[1]) && !variables.has(m[2])) variables.set(m[2], m[1])
    for (const m of file.code.matchAll(/\b([A-Za-z_]\w*)\s+([A-Za-z_]\w*)\s*\[([^\][]*)\]\s*(?=[;=])/g)) {
      if (NOT_TYPE.has(m[1])) continue
      if (!arrays.has(m[2])) arrays.set(m[2], [])
      arrays.get(m[2]).push({ file: file.name, extent: m[3] })
    }
  }
  const lengthOf = (where, file) => {
    const parts = dots(where).split('.')
    if (parts.length === 1) {
      const known = arrays.get(parts[0]) ?? []
      return size((known.find(a => a.file === file) ?? known[0])?.extent)
    }
    let type = structs.get(variables.get(parts[0]))
    for (const step of parts.slice(1, -1)) type = structs.get(type?.members.map(s => s.match(new RegExp(`(\\w+)\\s+${escape(step)}$`))?.[1]).find(Boolean))
    return size(type?.arrays.find(a => a.name === parts.at(-1))?.extent)
  }
  return { ...source, structs, functions, lookups, typeNames, variables, size, lengthOf, constructorsOf }
}

export function findTables(model) {
  const { files, typeNames, size } = model
  const names = [...typeNames.keys()].map(escape).join('|')
  if (!names) return []
  const found = []
  for (const file of files) {
    for (const m of file.code.matchAll(new RegExp(`\\b(${names})\\b(?:\\s*<([^;{}()]*)>)?\\s+(\\w+)\\s*([;({=\\[])`, 'g'))) {
      const { type, given } = typeNames.get(m[1])
      const at = m.index + m[0].length - 1
      const table = { name: m[3], file: file.name, line: lineAt(file, m.index), index: m.index, type, args: null }
      if (m[4] === '(' || m[4] === '{') {
        const end = closing(file.code, at)
        const args = end < 0 ? [] : splitTop(file.code.slice(at + 1, end))
        if (m[4] === '(' && (!args.length || args.some(a => /\w\s+[\w*&]/.test(a)))) continue
        table.args = args
      }
      const actual = m[2] ? splitTop(m[2]) : given
      const extents = new Set(type.arrays.map(a => a.extent))
      const slot = extents.size === 1 ? type.parameters.indexOf([...extents][0]) : -1
      table.length = slot >= 0 && actual ? size(actual[slot]) : null
      found.push(table)
    }
  }
  return found
}

export function findCalls(model) {
  const calls = []
  const byName = new Map(model.lookups.map(l => [l.name, l]))
  if (!byName.size) return calls
  for (const file of model.files) {
    for (const m of file.code.matchAll(new RegExp(`\\b(${[...byName.keys()].map(escape).join('|')})\\s*(?:<[^;(){}]*>)?\\s*\\(`, 'g'))) {
      const open = m.index + m[0].length - 1
      const end = closing(file.code, open)
      const args = end < 0 ? [] : splitTop(file.code.slice(open + 1, end))
      const { tableAt } = byName.get(m[1])
      if (args.length !== 2 || /^\s*\{/.test(file.code.slice(end + 1)) || /\b(?:const|struct)\b/.test(args[tableAt])) continue
      const direct = args[tableAt].match(/^&?\s*(\w+)$/)
      calls.push({ table: direct?.[1] ?? null, given: args[tableAt], input: args[1 - tableAt], file, index: m.index, line: lineAt(file, m.index) })
    }
  }
  return calls
}

export function placesOf(model, table) {
  const callNames = model.lookups.map(l => l.name)
  const word = new RegExp(`(?<![\\w.])${escape(table)}(?!\\w)`)
  return model.files.flatMap(file => (file.code.includes(table) ? statements(file) : [])
    .filter(s => word.test(s.text) && !callNames.some(n => new RegExp(`\\b${n}\\b`).test(s.text)))
    .map(s => ({ file: file.name, line: lineAt(file, s.start), code: file.raw.slice(s.start, s.end).trim() })))
}
