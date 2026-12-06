import { readFileSync } from 'node:fs'

const SUPPRESSION_PATTERNS = [
  /@ts-ignore\b/g,
  /@ts-expect-error\b/g,
  /eslint-disable\b/g,
  /\bas\s+any\b/g,
]

const NEW_TEXT_KEYS = ['contents', 'content', 'new_string', 'newString', 'new_text', 'patch', 'diff']
const OLD_TEXT_KEYS = ['old_string', 'oldString', 'old_text']

const CRITICAL_EXACT = new Set([
  '/',
  '.',
  '..',
  '~',
  '*',
  '/*',
  '~/*',
  '$home',
  '$env:userprofile',
  '%userprofile%',
  '%systemroot%',
  '.git',
  'src',
  'api',
  '.cursor',
  '.cursor/hooks',
  '.githooks',
])

function emit(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`)
}

function allow() {
  return { permission: 'allow' }
}

function deny(agentMessage, userMessage) {
  return {
    permission: 'deny',
    agent_message: agentMessage,
    user_message: userMessage ?? agentMessage,
  }
}

function readInput() {
  const raw = readFileSync(0, 'utf8').replace(/^\uFEFF/, '').trim()
  if (!raw) return {}
  return JSON.parse(raw)
}

function toolArgs(input) {
  let raw = input.tool_input ?? input.toolInput ?? {}
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw)
    } catch {
      return {}
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  return raw
}

function isShell(input) {
  const event = String(input.hook_event_name ?? input.event ?? '')
  const tool = String(input.tool_name ?? input.toolName ?? '')
  if (event === 'beforeShellExecution') return true
  if (tool.toLowerCase() === 'shell') return true
  if (!tool && typeof input.command === 'string') return true
  return false
}

function shellCommand(input) {
  if (typeof input.command === 'string' && input.command.length > 0) return input.command
  const args = toolArgs(input)
  if (typeof args.command === 'string') return args.command
  return ''
}

function isFileEdit(input) {
  const tool = String(input.tool_name ?? input.toolName ?? '').toLowerCase()
  return tool === 'write' || tool === 'edit' || tool === 'strreplace'
}

function firstString(obj, keys) {
  for (const key of keys) {
    if (typeof obj[key] === 'string') return obj[key]
  }
  return null
}

function countMatches(pattern, text) {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`
  const re = new RegExp(pattern.source, flags)
  return [...text.matchAll(re)].length
}

function addsSuppression(oldText, newText) {
  return SUPPRESSION_PATTERNS.some(
    (pattern) => countMatches(pattern, newText) > countMatches(pattern, oldText),
  )
}

function normalizeRepoPath(filePath) {
  return String(filePath).replace(/\\/g, '/').replace(/^\.\//, '')
}

function isProtectedPath(filePath) {
  const normalized = normalizeRepoPath(filePath)
  const base = normalized.split('/').pop() ?? ''
  if (base.startsWith('eslint.config.')) return true
  if (normalized === '.cursor/hooks.json' || normalized.endsWith('/.cursor/hooks.json')) return true
  if (normalized === '.cursor/hooks' || normalized.endsWith('/.cursor/hooks')) return true
  if (normalized.startsWith('.cursor/hooks/') || normalized.includes('/.cursor/hooks/')) return true
  return false
}

function editedPath(input, args) {
  const candidate =
    args.path ?? args.file_path ?? args.filePath ?? args.target_file ?? input.path ?? input.file_path
  return typeof candidate === 'string' ? candidate : ''
}

function tokenize(value) {
  const tokens = []
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g
  for (const match of value.matchAll(re)) {
    tokens.push(match[1] ?? match[2] ?? match[3] ?? '')
  }
  return tokens
}

function stripWrappers(segment) {
  let body = segment.trim()
  body = body.replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)+/, '')
  body = body.replace(/^sudo\s+/, '')
  return body
}

function isCriticalTarget(raw) {
  let target = String(raw).trim()
  if (
    (target.startsWith('"') && target.endsWith('"')) ||
    (target.startsWith("'") && target.endsWith("'"))
  ) {
    target = target.slice(1, -1)
  }
  target = target.replace(/\\/g, '/')
  if (target.length > 1) target = target.replace(/\/+$/, '')

  const lower = target.toLowerCase()
  if (CRITICAL_EXACT.has(target) || CRITICAL_EXACT.has(lower)) return true
  if (/^[a-z]:$/i.test(target) || /^[a-z]:\/\*$/i.test(lower)) return true
  if (/^[a-z]:\/windows(\/|$)/i.test(lower)) return true
  if (/^[a-z]:\/users\/?$/i.test(lower)) return true

  const stripped = target.replace(/^\.\//, '')
  const strippedLower = stripped.toLowerCase()
  if (CRITICAL_EXACT.has(stripped) || CRITICAL_EXACT.has(strippedLower)) return true
  if (/(^|\/)\.cursor\/hooks$/.test(stripped)) return true
  if (/(^|\/)\.git$/.test(stripped)) return true
  if (/(^|\/)\.githooks$/.test(stripped)) return true
  if (/(^|\/)\.cursor$/.test(stripped)) return true
  if (!strippedLower.includes('/node_modules/') && !strippedLower.startsWith('node_modules/')) {
    if (/(^|\/)src$/.test(stripped) || /(^|\/)api$/.test(stripped)) return true
  }
  return false
}

function positionalTargets(args) {
  const targets = []
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? ''
    if (arg === '--') {
      targets.push(...args.slice(i + 1))
      break
    }
    if (/^-(?:Path|LiteralPath)$/i.test(arg)) {
      const next = args[i + 1]
      if (next) targets.push(next)
      i += 1
      continue
    }
    if (arg.startsWith('-')) continue
    targets.push(arg)
  }
  return targets
}

function shortFlagHas(args, letter) {
  return args.some((arg) => {
    if (!arg.startsWith('-') || arg.startsWith('--') || arg === '--') return false
    return arg.toLowerCase().includes(letter)
  })
}

function isRmRf(args) {
  const recursive = args.some((arg) => arg === '--recursive') || shortFlagHas(args, 'r')
  const force = args.some((arg) => arg === '--force') || shortFlagHas(args, 'f')
  return recursive && force
}

function isRemoveItemRf(args) {
  const recurse = args.some((arg) => /^-Recurse$/i.test(arg) || arg === '-r')
  const force = args.some((arg) => /^-Force$/i.test(arg) || arg === '-f' || arg === '-fo')
  return recurse && force
}

function isRmdirSq(args) {
  const recursive = args.some((arg) => /^\/s$/i.test(arg))
  const quiet = args.some((arg) => /^\/q$/i.test(arg))
  return recursive && quiet
}

function isDangerousRm(command) {
  const chunks = command.split(/(?:&&|\|\||\n|;)/)
  return chunks.some((chunk) => {
    const body = stripWrappers(chunk)
    const rm = body.match(/^rm(?:\.exe)?\s+([\s\S]*)$/i)
    if (rm?.[1] && isRmRf(tokenize(rm[1])) && positionalTargets(tokenize(rm[1])).some(isCriticalTarget)) {
      return true
    }
    const removeItem = body.match(/^(?:Remove-Item|ri)\s+([\s\S]*)$/i)
    if (
      removeItem?.[1] &&
      isRemoveItemRf(tokenize(removeItem[1])) &&
      positionalTargets(tokenize(removeItem[1])).some(isCriticalTarget)
    ) {
      return true
    }
    const rmdir = body.match(/^rmdir\s+([\s\S]*)$/i)
    if (
      rmdir?.[1] &&
      isRmdirSq(tokenize(rmdir[1])) &&
      positionalTargets(tokenize(rmdir[1])).some(isCriticalTarget)
    ) {
      return true
    }
    return false
  })
}

function isForcePush(command) {
  return command.split(/(?:&&|\|\||\n|;)/).some((segment) => {
    if (!/\bgit(?:\.exe)?\b/i.test(segment) || !/\bpush\b/i.test(segment)) return false
    return (
      /(?:^|\s)--force(?:\s|=|$)/i.test(segment) ||
      /(?:^|\s)--force-with-lease(?:\s|=|$)/i.test(segment) ||
      /(?:^|\s)-f(?:\s|$)/.test(segment)
    )
  })
}

function shellDenial(command) {
  if (command.includes('--no-verify')) {
    return 'Απαγορεύεται εντολή που περιέχει --no-verify. Μην παρακάμπτεις hooks ή checks.'
  }
  if (isForcePush(command)) {
    return 'Απαγορεύεται το git push --force (συμπεριλαμβάνονται --force-with-lease και -f).'
  }
  if (isDangerousRm(command)) {
    return 'Απαγορεύεται το rm -rf (και Remove-Item -Recurse -Force / rmdir /s /q) σε κρίσιμους φακέλους: root, home, drive, ., .., .git, src, api, .cursor, .githooks.'
  }
  return null
}

function evaluate(input) {
  if (isShell(input)) {
    const reason = shellDenial(shellCommand(input))
    if (reason) return deny(reason)
    return allow()
  }

  if (!isFileEdit(input)) return allow()

  const args = toolArgs(input)
  const path = editedPath(input, args)
  const newText = firstString(args, NEW_TEXT_KEYS)
  const oldText = firstString(args, OLD_TEXT_KEYS)
  if (newText !== null && addsSuppression(oldText ?? '', newText)) {
    return deny(
      'Απαγορεύεται η προσθήκη @ts-ignore, @ts-expect-error, eslint-disable ή `as any`. Διόρθωσε τον τύπο ή το lint χωρίς suppressions.',
    )
  }
  if (path && isProtectedPath(path)) {
    return deny(
      'Τα eslint.config.*, το .cursor/hooks.json και τα .cursor/hooks/* είναι προστατευμένα. Μην τα τροποποιείς χωρίς ρητή έγκριση του χρήστη. Σταμάτα και εξήγησε τον κανόνα — μην τα αλλάξεις για να περάσει ένα check.',
    )
  }
  return allow()
}

try {
  emit(evaluate(readInput()))
} catch (error) {
  const message = error instanceof Error ? error.message : 'unknown error'
  emit(
    deny(
      `pre-tool-guard απέτυχε κλειστά: ${message}. Η ενέργεια μπλοκάρεται αντί να επιτραπεί σιωπηλά.`,
    ),
  )
}
