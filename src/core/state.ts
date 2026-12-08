import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, storageKey, writeState } from './storage'
import { evaluate } from '../domain/analysis'
import { validateFields } from './validation'
import {
  currentVersionOf, emptyLedger, ensureReading, resolveDispute, submitCorrection, usableRecordIds,
} from './corrections'
import type {
  CorrectionOutcome, Item, Ledger, Parameters, Role, Snapshot, State,
} from './types'

type CorrectInput = {
  recordId: string
  recordName: string
  station: string
  signedSlip: string
  expectedVersion: number
  lift: number
  note: string
  dispute?: boolean
}

export function createWorkspace() {
  let current: State = readState() ?? seed()
  const observers = new Set<() => void>()
  let syncing = false

  function seed(): State {
    const base: State = { items: structuredClone(seedRecords), runs: [], handoffs: [], role: 'operator', ledger: emptyLedger() }
    const now = new Date().toISOString()
    let ledger = base.ledger
    for (const item of base.items) ledger = ensureReading(ledger, item, now)
    return { ...base, ledger }
  }

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  /** 让 items 里的升程与台账当前有效版本保持一致（成功更正/复测后调用） */
  function syncItemLift(state: State, recordId: string, lift: number): State {
    return {
      ...state,
      items: state.items.map(item =>
        item.id === recordId ? { ...item, values: { ...item.values, lift } } : item),
    }
  }

  /** 通用编辑后回灌台账：新增/角度变化登记读数，升程变化以追加版本方式留痕，绝不就地覆盖 */
  function reconcile(state: State, item: Item): Ledger {
    const now = new Date().toISOString()
    let ledger = ensureReading(state.ledger, item, now)
    const reading = ledger.readings[item.id]
    const lift = Number(item.values.lift)
    const angle = Number(item.values.angle)
    if (angle !== reading.angle) {
      ledger = { ...ledger, readings: { ...ledger.readings, [item.id]: { ...reading, angle } } }
    }
    const latest = currentVersionOf(ledger.readings[item.id])
    if (Number.isFinite(lift) && lift !== latest.lift) {
      const outcome = submitCorrection(ledger, {
        recordId: item.id, recordName: item.name, station: '录入员编辑',
        signedSlip: 'manual-edit', expectedVersion: reading.currentVersion,
        lift, note: item.note, at: now,
      })
      ledger = outcome.ledger
      // 普通编辑确认了新读数，同步解除可能存在的争议挂起
      if (outcome.ok && ledger.readings[item.id]?.disputed) {
        ledger = {
          ...ledger,
          readings: { ...ledger.readings, [item.id]: { ...ledger.readings[item.id], disputed: false } },
        }
      }
    }
    return ledger
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    /** 监听另一工位（同站浏览器标签）写入，重开/切换标签即可看到对方已确认的最新版本 */
    startSync() {
      if (syncing || typeof window === 'undefined') return
      syncing = true
      window.addEventListener('storage', event => {
        if (event.key !== storageKey) return
        const next = readState()
        if (next) {
          current = next
          for (const refresh of observers) refresh()
        }
      })
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) {
        const created = { ...item, id: crypto.randomUUID() }
        const ledger = ensureReading(current.ledger, created, new Date().toISOString())
        return commit({ ...current, items: [...current.items, created], ledger })
      }
      const ledger = reconcile(current, item)
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing), ledger })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const readings = { ...current.ledger.readings }
      delete readings[id]
      const ledger: Ledger = { ...current.ledger, readings }
      return commit({ ...current, items: current.items.filter(item => item.id !== id), ledger })
    },
    /** 带签名量单的乐观并发更正；版本冲突会被拒绝并留痕，绝不静默覆盖 */
    correct(input: CorrectInput): CorrectionOutcome {
      const outcome = submitCorrection(current.ledger, { ...input, at: new Date().toISOString() })
      if (!outcome.ok) {
        // 冲突/校验失败也要把留痕事件持久化，保证争议可追溯
        commit({ ...current, ledger: outcome.ledger })
        return outcome
      }
      let next: State = { ...current, ledger: outcome.ledger }
      const event = outcome.event
      if (event.kind === 'confirmed' || event.kind === 'restored') {
        if (typeof event.nextLift === 'number') next = syncItemLift(next, event.recordId, event.nextLift)
      }
      commit(next)
      return outcome
    },
    /** 下课后复测，恢复争议读数（可给新值，也可确认现值） */
    resolve(recordId: string, station: string, signedSlip: string, lift?: number): CorrectionOutcome {
      const outcome = resolveDispute(current.ledger, recordId, station, signedSlip, new Date().toISOString(), lift)
      if (!outcome.ok) return outcome
      let next: State = { ...current, ledger: outcome.ledger }
      if (outcome.event.kind === 'restored' && typeof outcome.event.nextLift === 'number') {
        next = syncItemLift(next, recordId, outcome.event.nextLift)
      }
      commit(next)
      return outcome
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      // 争议挂起的读数自动排除，其余刻线照常参与演算，下一班可先开课
      const usable = usableRecordIds(current.ledger)
      const items = current.items.filter(item => selected.includes(item.id) && usable.has(item.id))
      if (!items.length) return '请至少选择一条有效记录（争议挂起读数已自动排除）。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: items.map(item => item.name + ' · ' + item.id),
          result: evaluate(items, parameters),
        }
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
  }
}

export const workspace = createWorkspace()
