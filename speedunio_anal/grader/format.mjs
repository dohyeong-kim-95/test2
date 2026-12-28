import fs from 'node:fs'

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const isText = v => typeof v === 'string' && v.trim() !== ''
const isPositive = v => Number.isInteger(v) && v >= 1
const isPlace = v => typeof v === 'string' && /^\s*[^\s:].*:[1-9]\d*\s*$/.test(v)

function isExactInteger(raw) {
  const [, whole, fraction = '', exponent = '0'] = raw.match(/^-?(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/)
  const digits = whole + fraction
  let end = digits.length
  while (end > 0 && digits[end - 1] === '0') end -= 1
  return end === 0 || Number(exponent) - fraction.length + digits.length - end >= 0
}

function endOfString(text, start) {
  let i = start + 1
  while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1
  return i + 1
}

export function scan(text) {
  const open = []
  const inexact = []
  let last = null
  let i = 0
  while (i < text.length) {
    const c = text[i]
    const top = open.at(-1)
    if (c === '"') {
      const end = endOfString(text, i)
      last = [i, end]
      i = end
      continue
    }
    if (c === '{') open.push({ keys: new Set(), at: null })
    else if (c === '[') open.push({ keys: null, at: 0 })
    else if (c === '}' || c === ']') open.pop()
    else if (c === ',' && top.keys === null) top.at += 1
    else if (c === ':') {
      const key = JSON.parse(text.slice(...last))
      if (top.keys.has(key)) return { repeated: key, inexact }
      top.keys.add(key)
      top.at = key
    } else if (c === '-' || (c >= '0' && c <= '9')) {
      let end = i + 1
      while (end < text.length && /[\d.eE+-]/.test(text[end])) end += 1
      if (open.length <= 5 && open[0]?.at === 'pairs' && !isExactInteger(text.slice(i, end))) inexact.push(open.map(o => o.at))
      i = end
      continue
    }
    i += 1
  }
  return { repeated: null, inexact }
}

function checkNumbers(answer, inexact) {
  const errors = []
  for (const [, pair, field, item, key, ...rest] of inexact) {
    if (field === 'length' && item === undefined) errors.push(`pairs[${pair}].length: 1 이상의 정수나 null이어야 함`)
    if (field === 'evidence' && key === 'line' && !rest.length && answer.pairs[pair].new_syntax === true) errors.push(`pairs[${pair}].evidence[${item}]: file, line, code가 올바르지 않음`)
  }
  return errors
}

function checkPair(p, at, errors) {
  if (!isObject(p)) return errors.push(`${at}: 객체가 아님`)
  for (const k of ['name', 'axis', 'value']) if (!isText(p[k])) errors.push(`${at}.${k}: 빈칸이 아닌 문자열이어야 함`)
  if (p.length !== undefined && p.length !== null && !isPositive(p.length)) errors.push(`${at}.length: 1 이상의 정수나 null이어야 함`)
  for (const k of ['inputs', 'lookups', 'declared']) {
    if (p[k] === undefined) continue
    if (!Array.isArray(p[k]) || !p[k].every(v => typeof v === 'string')) errors.push(`${at}.${k}: 문자열 목록이어야 함`)
    else if (k !== 'inputs' && !p[k].every(isPlace)) errors.push(`${at}.${k}: "파일:줄" 형식이어야 함`)
  }
  if (typeof p.new_syntax !== 'boolean') errors.push(`${at}.new_syntax: true나 false여야 함`)
  if (p.new_syntax !== true) return
  if (!Array.isArray(p.evidence) || p.evidence.length === 0) return errors.push(`${at}.evidence: new_syntax가 true면 1개 이상 있어야 함`)
  p.evidence.forEach((e, i) => {
    if (!isObject(e) || !isText(e.file) || !isText(e.code) || !isPositive(e.line)) errors.push(`${at}.evidence[${i}]: file, line, code가 올바르지 않음`)
  })
}

export function checkFormat(answer) {
  const errors = []
  if (!isObject(answer)) return ['맨 바깥이 객체가 아님']
  if (answer.status !== 'ok' && answer.status !== 'failed') errors.push('status: "ok"나 "failed"여야 함')
  if (!isText(answer.commit)) errors.push('commit: 빈칸이 아닌 문자열이어야 함')
  if (!Array.isArray(answer.pairs)) errors.push('pairs: 목록이어야 함')
  else answer.pairs.forEach((p, i) => checkPair(p, `pairs[${i}]`, errors))
  if (!Array.isArray(answer.needs_check)) errors.push('needs_check: 목록이어야 함')
  else answer.needs_check.forEach((n, i) => {
    if (!isObject(n) || !isText(n.reason)) return errors.push(`needs_check[${i}].reason: 빈칸이 아닌 문자열이어야 함`)
    for (const k of ['name', 'axis', 'value']) if (n[k] !== undefined && typeof n[k] !== 'string') errors.push(`needs_check[${i}].${k}: 문자열이어야 함`)
  })
  if (answer.note !== undefined && typeof answer.note !== 'string') errors.push('note: 문자열이어야 함')
  return errors
}

export function readAnswer(file) {
  let bytes
  try { bytes = fs.readFileSync(file) } catch (e) { return { errors: [`파일을 읽을 수 없음: ${e.code}`] } }
  let text
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) } catch (e) {
    if (e.code !== 'ERR_ENCODING_INVALID_ENCODED_DATA') throw e
    return { errors: ['UTF-8이 아님'] }
  }
  let answer
  try { answer = JSON.parse(text) } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
    return { errors: [`올바른 JSON이 아님: ${e.message}`] }
  }
  const { repeated, inexact } = scan(text)
  if (repeated !== null) return { errors: [`같은 항목이 두 번 있음: ${repeated}`] }
  const errors = checkFormat(answer)
  return { answer, errors: errors.length ? errors : checkNumbers(answer, inexact) }
}
