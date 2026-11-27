import { app } from 'electron'
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'

/** Keep a log of unexpected errors (errors.log next to the database) instead of crashing in the middle of a service. */
export function logError(where: string, e: unknown): void {
  const line = `${new Date().toISOString()} [${where}] ${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`
  console.error(line)
  try {
    appendFileSync(join(app.getPath('userData'), 'errors.log'), line)
  } catch {
    // nowhere left to report it
  }
}
