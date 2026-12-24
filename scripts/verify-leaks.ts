import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

/*
 * This repository is public: no tracked text file may hold a secret, a path of one person's machine or a link to a
 * private page. It knows the usual shapes only, and does not read pictures or fonts. Prints the file, the line and the kind of finding, never the text itself, since the log is public too.
 */

const RULES: { kind: string; pattern: RegExp }[] = [
  { kind: 'private key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { kind: 'GitHub token', pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/ },
  { kind: 'npm token', pattern: /\bnpm_[A-Za-z0-9]{30,}/ },
  { kind: 'API key', pattern: /\bsk-[A-Za-z0-9_-]{20,}/ },
  { kind: 'service token', pattern: /\b(?:sk_live_|glpat-|vcp_)[A-Za-z0-9_-]{16,}/ },
  { kind: 'AWS key', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { kind: 'Google key', pattern: /\bAIza[0-9A-Za-z_-]{35}/ },
  { kind: 'Slack token', pattern: /\bxox[abposr]-[0-9A-Za-z-]{10,}/ },
  { kind: 'home folder path', pattern: /(?<![.\w])(?:\/Users|\/home)\/[A-Za-z][\w.-]*|\/root\/|~\/(?:Projects|Library)\// },
  { kind: 'machine path', pattern: /\/Volumes\/\w|\/mnt\/|\/opt\/pw-browsers/ },
  { kind: 'private chat or artifact link', pattern: /claude\.ai\/(?:code|chat|artifact|project|share)|claude\.site|notion\.so\/|docs\.google\.com\/|figma\.com\/(?:design|file|board)\// },
  { kind: 'personal mail address', pattern: /[\w.+-]+@(?:gmail|icloud|me|outlook|hotmail|qq|163)\.com\b/i },
]
const OWN = 'scripts/verify-leaks.ts'
/** Licences name their authors, some by mail address. */
const isLicence = (file: string) => /LICENSE|ARPHICPL/.test(file)

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter((file) => file && file !== OWN)
let found = 0
for (const file of files) {
  const text = readFileSync(file)
  if (text.includes(0)) continue
  text.toString('utf8').split('\n').forEach((line, index) => {
    for (const { kind, pattern } of RULES) {
      if (kind === 'personal mail address' && isLicence(file)) continue
      if (!pattern.test(line)) continue
      found += 1
      console.log(`FAIL ${file}:${index + 1} ${kind}`)
    }
  })
}
if (!files.length) throw new Error('git lists no files')
if (found) process.exitCode = 1
else console.log(`ok   ${files.length} tracked files checked, no known shape of secret, local path or private link`)
