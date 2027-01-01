import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

/** The version in package.json, and the commit this build is made from. Raise it for every release. */
export function version(): { name: string; commit: string } {
  const { version: name } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version: string
  }
  try {
    return { name, commit: execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim() }
  } catch {
    // Built from a copy without git history.
    return { name, commit: 'lokal' }
  }
}
