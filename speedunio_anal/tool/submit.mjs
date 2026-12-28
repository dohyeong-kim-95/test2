import fs from 'node:fs'
import path from 'node:path'

const sandbox = path.resolve(import.meta.dirname, '..')
const text = fs.readFileSync(path.join(sandbox, 'draft.json'), 'utf8')
fs.writeFileSync(path.join(sandbox, 'answer.json'), text)
console.log(`answer.json에 ${JSON.parse(text).pairs.length}쌍을 적었다.`)
