import { meta } from './workspace'
import { emptyLedger, ensureReading } from './corrections'
import type { Ledger, State } from './types'

const key = meta.slug + ':workspace:v1'

/** 兼容旧版本（无 ledger）状态，并为每条采样记录引导 v0 初始版本 */
export function hydrateState(raw: unknown): State | undefined {
  const data = raw as Partial<State> | null
  if (!data || !Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) return
  const role = data.role
  if (!role || !['operator', 'reviewer', 'reader'].includes(role)) return
  const now = new Date().toISOString()
  let ledger: Ledger = data.ledger && data.ledger.readings && Array.isArray(data.ledger.events)
    ? data.ledger
    : emptyLedger()
  for (const item of data.items) {
    ledger = ensureReading(ledger, item, now)
  }
  return { items: data.items, runs: data.runs, handoffs: data.handoffs, role, ledger }
}

export function readState(): State | undefined {
  try {
    return hydrateState(JSON.parse(localStorage.getItem(key) ?? 'null'))
  } catch {
    return undefined
  }
}

export function writeState(state: State) {
  try {
    localStorage.setItem(key, JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}

export const storageKey = key
