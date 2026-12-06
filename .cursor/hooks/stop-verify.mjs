import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'

const CODE_EXT = /\.(?:tsx|ts|mjs|js)$/
const VERIFY_TIMEOUT_MS = 60_000
const OUTPUT_LIMIT = 3500

function emit(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`)
}

function readInput() {
  const raw = readFileSync(0, 'utf8').replace(/^\uFEFF/, '').trim()
  if (!raw) return {}
  return JSON.parse(raw)
}

function unquoteGitPath(value) {
  const trimmed = value.trim()
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\')
  }
  return trimmed
}

function porcelainHasCodeChanges(porcelain) {
  return porcelain.split(/\r?\n/).some((line) => {
    if (line.length < 4) return false
    const body = line.slice(3).trim()
    if (!body) return false
    return body.split(' -> ').some((part) => CODE_EXT.test(unquoteGitPath(part)))
  })
}

function trimOutput(text) {
  const clean = text.replace(/\r\n/g, '\n').trim()
  if (clean.length <= OUTPUT_LIMIT) return clean || '(κενή έξοδος)'
  const head = 2400
  const tail = OUTPUT_LIMIT - head - 16
  return `${clean.slice(0, head)}\n…[trimmed]…\n${clean.slice(-tail)}`
}

function killTree(child) {
  if (!child.pid) return
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
      windowsHide: true,
      shell: true,
      stdio: 'ignore',
    })
    return
  }
  child.kill('SIGTERM')
}

function run(command, args, { shell, timeoutMs }) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      shell,
      windowsHide: true,
      cwd: process.cwd(),
    })
    let stdout = ''
    let stderr = ''
    let settled = false

    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }

    const timer = setTimeout(() => {
      killTree(child)
      finish({
        code: 1,
        stdout,
        stderr: `${stderr}\n[timeout after ${timeoutMs}ms]`,
      })
    }, timeoutMs)

    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString()
    })
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString()
    })
    child.on('error', (error) => {
      finish({ code: 1, stdout, stderr: `${stderr}\n${error.message}` })
    })
    child.on('close', (code) => {
      finish({ code: code ?? 1, stdout, stderr })
    })
  })
}

async function main() {
  const input = readInput()
  const loopCount = Number(input.loop_count ?? 0)
  if (Number.isFinite(loopCount) && loopCount >= 4) {
    emit({})
    return
  }

  if (input.status === 'aborted') {
    emit({})
    return
  }

  const status = await run('git', ['status', '--porcelain'], {
    shell: false,
    timeoutMs: 15_000,
  })
  if (status.code !== 0) {
    emit({
      followup_message: `Το git status --porcelain απέτυχε, οπότε δεν μπορώ να επιβεβαιώσω αν χρειάζεται verify:fast.\n${trimOutput(`${status.stdout}\n${status.stderr}`)}`,
    })
    return
  }

  if (!porcelainHasCodeChanges(status.stdout)) {
    emit({})
    return
  }

  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const verify = await run(npm, ['run', 'verify:fast'], {
    shell: process.platform === 'win32',
    timeoutMs: VERIFY_TIMEOUT_MS,
  })
  if (verify.code === 0) {
    emit({})
    return
  }

  emit({
    followup_message: `Το npm run verify:fast απέτυχε. Διόρθωσε τα παρακάτω σφάλματα χωρίς suppressions:\n${trimOutput(`${verify.stdout}\n${verify.stderr}`)}`,
  })
}

try {
  await main()
} catch (error) {
  const message = error instanceof Error ? error.message : 'unknown error'
  emit({
    followup_message: `Το stop-verify απέτυχε πριν ολοκληρωθεί το npm run verify:fast. Διόρθωσε το πρόβλημα χωρίς suppressions:\n${message}`,
  })
}
