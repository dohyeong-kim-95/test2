import fs from 'node:fs'
import path from 'node:path'

const SOURCE = /\.(c|cc|cpp|cxx|h|hh|hpp|ino)$/i
const keepShape = s => s.replace(/[^\n]/g, ' ')

export const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function blank(text) {
  const plain = text.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, keepShape)
  const constants = [...plain.matchAll(/^[ \t]*#[ \t]*define[ \t]+(\w+)[ \t]+([^\n]+)$/gm)].map(m => [m[1], m[2].trim()])
  return { code: plain.replace(/^[ \t]*#(?:[^\n]*\\\n)*[^\n]*/gm, keepShape), constants }
}

export function load(sandbox) {
  const holder = path.join(sandbox, 'program')
  const commits = fs.readdirSync(holder)
  if (commits.length !== 1) throw new Error(`program 폴더에 커밋이 하나가 아님: ${commits.length}개`)
  let base = path.join(holder, commits[0])
  const inside = fs.readdirSync(base, { withFileTypes: true })
  if (inside.length === 1 && inside[0].isDirectory()) base = path.join(base, inside[0].name)
  const files = fs.readdirSync(base, { recursive: true, withFileTypes: true })
    .filter(e => e.isFile() && SOURCE.test(e.name))
    .map(e => path.join(e.parentPath, e.name))
    .sort()
    .map(full => {
      const raw = fs.readFileSync(full, 'utf8').replaceAll('\r\n', '\n')
      const starts = [0]
      for (let i = raw.indexOf('\n'); i >= 0; i = raw.indexOf('\n', i + 1)) starts.push(i + 1)
      return { name: path.relative(base, full).replaceAll('\\', '/'), raw, starts, ...blank(raw) }
    })
  if (!files.length) throw new Error('읽을 소스 파일이 없음')
  return { commit: commits[0], base, files }
}

export function lineAt(file, index) {
  let low = 0
  let high = file.starts.length - 1
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (file.starts[mid] <= index) low = mid
    else high = mid - 1
  }
  return low + 1
}

export function closing(text, open) {
  const pairs = { '(': ')', '{': '}', '[': ']', '<': '>' }
  const [a, b] = [text[open], pairs[text[open]]]
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === a) depth++
    else if (text[i] === b && --depth === 0) return i
  }
  return -1
}

export function splitTop(text) {
  const parts = []
  let depth = 0
  let from = 0
  for (let i = 0; i < text.length; i++) {
    if ('([{<'.includes(text[i])) depth++
    else if (')]}>'.includes(text[i])) depth--
    else if (text[i] === ',' && depth === 0) {
      parts.push(text.slice(from, i))
      from = i + 1
    }
  }
  parts.push(text.slice(from))
  return parts.map(p => p.trim()).filter(Boolean)
}

export function statements(file) {
  if (file.statements) return file.statements
  const { code } = file
  const open = []
  const cut = new Set()
  for (let i = 0; i < code.length; i++) {
    if (code[i] === '{') open.push({ i, block: false })
    else if (code[i] === ';') for (const o of open) o.block = true
    else if (code[i] === '}') {
      const o = open.pop()
      if (o?.block) cut.add(o.i).add(i)
    }
  }
  for (const o of open) cut.add(o.i)
  const list = []
  let from = 0
  const push = to => {
    const text = code.slice(from, to)
    const lead = text.search(/\S/)
    if (lead >= 0) list.push({ start: from + lead, end: to, text: text.slice(lead) })
    from = to + 1
  }
  for (let i = 0; i < code.length; i++) if (code[i] === ';' || cut.has(i)) push(i)
  push(code.length)
  return (file.statements = list)
}

export const mentions = (text, name) => new RegExp(`(?<![\\w.])${escape(name)}(?!\\w)`).test(text.replaceAll('->', '.'))

export function linkedParts(text, table) {
  const spans = []
  const open = []
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') open.push(i)
    else if (text[i] === '}' && open.length) spans.push([open.pop(), i])
  }
  return [...text.matchAll(new RegExp(`(?<![\\w.])${escape(table)}(?!\\w)`, 'g'))].map(m => {
    const inner = spans.filter(([a, b]) => a < m.index && m.index < b).sort((p, q) => p[1] - p[0] - (q[1] - q[0]))[0]
    return inner ? text.slice(inner[0], inner[1] + 1) : text
  })
}
