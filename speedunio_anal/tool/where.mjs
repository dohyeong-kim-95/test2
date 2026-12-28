import path from 'node:path'
import { escape, lineAt, load, statements } from './code.mjs'

const LONG = 600
const names = process.argv.slice(2)
if (!names.length || names.some(n => !/^\w+$/.test(n))) {
  console.log('사용법: tool/where.mjs 표이름 [표이름 ...]')
  process.exit(1)
}
const { files } = load(path.resolve(import.meta.dirname, '..'))
for (const name of names) {
  const shown = new Map()
  for (const file of files) {
    if (!file.raw.includes(name)) continue
    for (const m of file.raw.matchAll(new RegExp(`(?<!\\w)${escape(name)}(?!\\w)`, 'g'))) {
      const inCode = file.code.startsWith(name, m.index)
      const s = inCode && statements(file).find(s => s.start <= m.index && m.index < s.end)
      const whole = s && s.end - s.start <= LONG
      const line = lineAt(file, m.index)
      const from = whole ? s.start : file.starts[line - 1]
      const to = whole ? s.end + 1 : (file.starts[line] ?? file.raw.length + 1) - 1
      shown.set(`${file.name}:${from}:${to}`, `${file.name}:${lineAt(file, from)}  ${file.raw.slice(from, to).trim()}`)
    }
  }
  console.log(`${name}: ${shown.size}곳`)
  for (const text of shown.values()) console.log(`  ${text.replaceAll('\n', '\n      ')}`)
}
