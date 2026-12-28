const pairKey = p => JSON.stringify([p.name, p.axis, p.value])
const unique = pairs => [...new Map(pairs.map(p => [pairKey(p), p])).values()]
const need = ({ reason, name, axis, value }) => ({ reason, name, axis, value })
const brief = ({ name, axis, value }) => ({ name, axis, value })

const plain = s => s.replace(/[\p{Cf}\s&*()]/gu, '').replace(/\[0\]$/, '').replaceAll('->', '.')
const sameArray = (said, key) => {
  const [a, k] = [plain(said), plain(key)]
  return a === k || (a !== '' && !a.includes('.') && k.endsWith(`.${a}`))
}

const sameSet = (a = [], b = []) => JSON.stringify([...new Set(a)].sort()) === JSON.stringify([...new Set(b)].sort())

function referenceDiffs(answer, key) {
  const diffs = []
  if (answer.commit !== key.commit) diffs.push({ item: 'commit', answer: answer.commit, key: key.commit })
  const said = new Map(answer.pairs.map(p => [pairKey(p), p]))
  for (const k of key.pairs) {
    const a = said.get(pairKey(k))
    if (!a) continue
    const add = (item, x, y) => diffs.push({ pair: k.name, item, answer: x ?? null, key: y })
    if ((a.length ?? null) !== k.length) add('length', a.length, k.length)
    for (const item of ['inputs', 'lookups', 'declared']) if (!sameSet(a[item], k[item])) add(item, a[item], k[item])
    if (!(a.lookups ?? []).length !== !k.lookups.length) add('조회 코드 없음', !(a.lookups ?? []).length, !k.lookups.length)
  }
  if (answer.needs_check.length || key.needs_check.length) diffs.push({ item: 'needs_check', answer: answer.needs_check.map(need), key: key.needs_check.map(need) })
  return diffs
}

export function compare(answer, key) {
  const said = unique(answer.pairs)
  const saidKeys = new Set(said.map(pairKey))
  const trueKeys = new Set(key.pairs.map(pairKey))
  const missing = key.pairs.filter(p => !saidKeys.has(pairKey(p))).map(brief)
  const wrong = said.filter(p => !trueKeys.has(pairKey(p))).map(brief)
  const reasons = []
  if (answer.status !== 'ok') reasons.push('status가 "failed"')
  if (said.length === 0) reasons.push('pairs가 비어 있음')
  if (missing.length) reasons.push(`빠진 쌍 ${missing.length}개`)
  if (wrong.length) reasons.push(`틀린 쌍 ${wrong.length}개`)
  const notation = wrong.flatMap(w => {
    const k = missing.find(m => plain(m.name) === plain(w.name) && sameArray(w.axis, m.axis) && sameArray(w.value, m.value))
    return k ? [{ answer: w, key: k }] : []
  })
  return { result: reasons.length ? 'fail' : 'pass', reasons, expected: key.pairs.length, found: key.pairs.length - missing.length, missing, wrong, notation, reference: referenceDiffs(answer, key) }
}
