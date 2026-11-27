import type { Timer } from './types'

/**
 * Timers are stored as anchors (end time / start time), never as ticking counters,
 * so every window computes the same value from the clock and nothing drifts.
 */

/** Today's (local) time for an 'HH:MM' string, as epoch ms. */
function targetToday(hhmm: string, now: number): number {
  const [h, m] = hhmm.split(':').map(Number)
  const d = new Date(now)
  d.setHours(h || 0, m || 0, 0, 0)
  return d.getTime()
}

/** Current value in ms: time left for countdowns (stops at 0, never negative), time passed for count-ups. */
export function timerValue(t: Timer, now: number): number {
  let v: number
  switch (t.kind) {
    case 'countdown':
      v = t.running ? t.anchor - now : t.valueMs
      break
    case 'toTime':
      v = targetToday(t.targetTime, now) - now
      break
    case 'elapsed':
      return t.running ? now - t.anchor : t.valueMs
  }
  return Math.max(0, v)
}

export type TimerStatus = 'normal' | 'warn' | 'over'

export function timerStatus(t: Timer, value: number): TimerStatus {
  if (t.kind === 'elapsed') return 'normal'
  if (value <= 0) return 'over'
  return value <= t.warnSec * 1000 ? 'warn' : 'normal'
}

/** "4:05", "1:02:03". Countdowns round up so 0:00 appears exactly at zero. */
export function formatTimer(t: Timer, value: number): string {
  const ms = Math.max(0, value)
  return formatSeconds(t.kind === 'elapsed' ? Math.floor(ms / 1000) : Math.ceil(ms / 1000))
}

export function formatSeconds(total: number): string {
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** Parse "30", "30:00", "1:15:00" into ms (a bare number means minutes). Null if invalid. */
export function parseDuration(text: string): number | null {
  const parts = text.trim().split(':').map((p) => p.trim())
  if (parts.length === 0 || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null
  const n = parts.map(Number)
  const secs = n.length === 1 ? n[0] * 60 : n.length === 2 ? n[0] * 60 + n[1] : n[0] * 3600 + n[1] * 60 + n[2]
  return secs * 1000
}

/** Replace `{timer}` in a stage message with the timer's current value. */
export function fillTimerToken(message: string, t: Timer | undefined, now: number): string {
  if (!message.includes('{timer}')) return message
  return message.replaceAll('{timer}', t ? formatTimer(t, timerValue(t, now)) : '--:--')
}
