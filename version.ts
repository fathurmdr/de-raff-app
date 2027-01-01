import { execFileSync } from 'node:child_process'

/** The commit this build is made from, shown in the app so a tester can tell which version is open. */
export function version(): { commit: string; date: string } {
  try {
    const [commit, date] = execFileSync('git', ['log', '-1', '--format=%h %cI'], { encoding: 'utf8' }).trim().split(' ')
    return { commit, date }
  } catch {
    // Built from a copy without git history.
    return { commit: 'lokal', date: new Date().toISOString() }
  }
}
