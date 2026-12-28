import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'

export const LIMIT = 10 * 60 * 1000
export const NODE = 'node --permission --allow-fs-read=. --allow-fs-write=answer.json --allow-fs-write=draft.json --allow-fs-write=unknown.json --allow-fs-write=tool'
export const DENIED = ['Edit(/program/**)']

const options = () => [
  '-p', '--model', 'haiku', '--output-format', 'stream-json', '--verbose', '--no-session-persistence',
  '--restricted', '--strict-mcp-config', '--permission-mode', 'dontAsk',
  '--tools', 'Read,Glob,Grep,Write,Edit,Bash',
  '--allowedTools', 'Read', 'Glob', 'Grep', 'Edit(/answer.json)', 'Edit(/tool/**)', `Bash(${NODE} tool/*)`,
  '--disallowedTools', ...DENIED,
]

export async function launch({ sandbox, logs, prompt }) {
  fs.mkdirSync(logs, { recursive: true })
  const stream = path.join(logs, 'stream.jsonl')
  const out = fs.openSync(stream, 'w')
  const err = fs.openSync(path.join(logs, 'stderr.txt'), 'w')
  const started = Date.now()
  const child = spawn('claude', options(), { cwd: sandbox, stdio: ['pipe', out, err], windowsHide: true })
  child.stdin.end(prompt)
  let stopped = false
  const timer = setTimeout(() => {
    stopped = true
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'])
  }, LIMIT)
  const exit = await new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('close', resolve)
  })
  clearTimeout(timer)
  return { stream, exit, stopped, seconds: Math.round((Date.now() - started) / 1000) }
}
