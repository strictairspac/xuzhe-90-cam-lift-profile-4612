import type {
  CorrectionEvent, CorrectionOutcome, CorrectionRequest, Item, Ledger, ReadingState, ReadingVersion,
} from './types'

/** 空台账 */
export function emptyLedger(): Ledger {
  return { readings: {}, events: [] }
}

function createId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : 'evt-' + Math.random().toString(36).slice(2)
}

/**
 * 从既有采样记录引导出版本号为 0 的初始版本。
 * 同一记录重复引导是幂等的，已存在则原样返回。
 */
export function ensureReading(ledger: Ledger, item: Item, at: string): Ledger {
  if (ledger.readings[item.id]) return ledger
  const angle = Number(item.values.angle)
  const lift = Number(item.values.lift)
  const initial: ReadingVersion = {
    version: 0,
    lift: Number.isFinite(lift) ? lift : 0,
    note: item.note || '初始读盘记录',
    station: '原班次',
    signedSlip: 'seed-0',
    at,
  }
  const state: ReadingState = {
    recordId: item.id,
    angle: Number.isFinite(angle) ? angle : 0,
    currentVersion: 0,
    disputed: false,
    versions: [initial],
  }
  return { ...ledger, readings: { ...ledger.readings, [item.id]: state } }
}

/** 取某条记录的当前版本链；未登记时返回 undefined */
export function readingOf(ledger: Ledger, recordId: string): ReadingState | undefined {
  return ledger.readings[recordId]
}

/** 当前有效版本（版本链最后一个不可变版本） */
export function currentVersionOf(state: ReadingState): ReadingVersion {
  return state.versions[state.versions.length - 1]
}

/** 该读数此刻能否参与演算：存在且未挂起 */
export function isUsable(ledger: Ledger, recordId: string): boolean {
  const state = ledger.readings[recordId]
  return !!state && !state.disputed
}

/** 可参与演算的记录 id 集合，供 Workbench 排除争议读数、保证其他刻线照常开课 */
export function usableRecordIds(ledger: Ledger): Set<string> {
  return new Set(
    Object.values(ledger.readings)
      .filter(state => !state.disputed)
      .map(state => state.recordId),
  )
}

function pushEvent(ledger: Ledger, event: CorrectionEvent): Ledger {
  return { ...ledger, events: [...ledger.events, event] }
}

function appendVersion(ledger: Ledger, recordId: string, version: ReadingVersion, disputed: boolean): Ledger {
  const state = ledger.readings[recordId]
  const nextState: ReadingState = {
    ...state,
    currentVersion: version.version,
    disputed,
    versions: [...state.versions, version],
  }
  return { ...ledger, readings: { ...ledger.readings, [recordId]: nextState } }
}

function setDisputed(ledger: Ledger, recordId: string, disputed: boolean): Ledger {
  const state = ledger.readings[recordId]
  return { ...ledger, readings: { ...ledger.readings, [recordId]: { ...state, disputed } } }
}

/**
 * 乐观并发控制的读盘更正。
 *
 * 关键不变式：提交方必须基于它打开读盘时看到的版本号 expectedVersion。
 * 若该记录当前版本已被另一工位推进，说明期间发生过并发更正，本次请求被拒绝
 * （返回 ok:false 且记一条 conflict 事件），绝不静默覆盖对方已确认的读数。
 *
 * dispute=true 表示提交方持有签名量单但与现值不一致且暂无法判定，
 * 读数转入争议挂起（不覆盖），等待下课后复测；其余刻线不受影响。
 */
export function submitCorrection(ledger: Ledger, request: CorrectionRequest): CorrectionOutcome {
  const state = ledger.readings[request.recordId]
  if (!state) {
    return { ok: false, reason: '该刻线读数尚未登记，无法更正，请先新增读盘记录。', ledger }
  }
  if (!request.signedSlip.trim()) {
    return { ok: false, reason: '更正必须附上带签名的量单编号，否则不予受理。', ledger }
  }
  if (!Number.isFinite(request.lift)) {
    return { ok: false, reason: '更正读数需要填写有效数值。', ledger }
  }

  const current = currentVersionOf(state)
  const base = {
    id: createId(),
    at: request.at,
    recordId: request.recordId,
    recordName: request.recordName,
    station: request.station,
    signedSlip: request.signedSlip.trim(),
    expectedVersion: request.expectedVersion,
  }

  // CAS：版本号不匹配 => 并发冲突，拒绝且留痕，不覆盖。
  if (request.expectedVersion !== state.currentVersion) {
    const event: CorrectionEvent = {
      ...base,
      kind: 'conflict',
      appliedVersion: state.currentVersion,
      previousLift: current.lift,
      nextLift: null,
      detail: `基于第 ${request.expectedVersion} 版提交，但当前已是第 ${state.currentVersion} 版（${current.lift} mm，工位 ${current.station}）。本次 ${request.lift} mm 被拒绝，原值保留，请刷新后基于最新版本重新提交。`,
    }
    return { ok: false, reason: event.detail, event, ledger: pushEvent(ledger, event) }
  }

  // 争议挂起：不覆盖现值，只标记 disputed，等待复测。
  if (request.dispute) {
    const event: CorrectionEvent = {
      ...base,
      kind: 'disputed',
      appliedVersion: state.currentVersion,
      previousLift: current.lift,
      nextLift: current.lift,
      detail: `${request.station} 对第 ${state.currentVersion} 版 ${current.lift} mm 提出异议（量单 ${request.signedSlip.trim()}）。读数挂起待复测，期间不参与演算，其余刻线照常使用。`,
    }
    return { ok: true, event, ledger: pushEvent(setDisputed(ledger, request.recordId, true), event) }
  }

  // 正常确认更正：追加新版本，旧版本原样保留可回溯。
  const nextVersion: ReadingVersion = {
    version: current.version + 1,
    lift: request.lift,
    note: request.note.trim() || `由 ${request.station} 依据量单 ${request.signedSlip.trim()} 更正`,
    station: request.station,
    signedSlip: request.signedSlip.trim(),
    at: request.at,
  }
  const event: CorrectionEvent = {
    ...base,
    kind: 'confirmed',
    appliedVersion: nextVersion.version,
    previousLift: current.lift,
    nextLift: nextVersion.lift,
    detail: `${request.station} 确认更正：第 ${current.version} 版 ${current.lift} mm → 第 ${nextVersion.version} 版 ${nextVersion.lift} mm（量单 ${nextVersion.signedSlip}）。旧版本保留可核对。`,
  }
  const nextLedger = pushEvent(appendVersion(ledger, request.recordId, nextVersion, false), event)
  return { ok: true, event, ledger: nextLedger }
}

/**
 * 复测后恢复一条争议读数。
 * - 给出 lift 表示复测得出新值，追加为新版本并解除挂起；
 * - 不给 lift 表示复测确认现值无误，仅解除挂起，追加一条 restored 留痕，不改数值。
 */
export function resolveDispute(
  ledger: Ledger,
  recordId: string,
  station: string,
  signedSlip: string,
  at: string,
  lift?: number,
): CorrectionOutcome {
  const state = ledger.readings[recordId]
  if (!state) return { ok: false, reason: '该刻线读数尚未登记。', ledger }
  if (!state.disputed) return { ok: false, reason: '该读数当前不在争议挂起状态，无需恢复。', ledger }
  if (!signedSlip.trim()) return { ok: false, reason: '复测恢复必须附上带签名的量单编号。', ledger }

  const current = currentVersionOf(state)
  const base = {
    id: createId(), at, recordId, recordName: state.recordId, station,
    signedSlip: signedSlip.trim(), expectedVersion: state.currentVersion,
  }

  if (lift === undefined) {
    const event: CorrectionEvent = {
      ...base,
      kind: 'restored',
      appliedVersion: state.currentVersion,
      previousLift: current.lift,
      nextLift: current.lift,
      detail: `复测确认第 ${state.currentVersion} 版 ${current.lift} mm 无误（量单 ${signedSlip.trim()}），解除争议挂起，恢复参与演算。`,
    }
    return { ok: true, event, ledger: pushEvent(setDisputed(ledger, recordId, false), event) }
  }

  const nextVersion: ReadingVersion = {
    version: current.version + 1,
    lift,
    note: `复测后由 ${station} 依据量单 ${signedSlip.trim()} 确认`,
    station,
    signedSlip: signedSlip.trim(),
    at,
  }
  const event: CorrectionEvent = {
    ...base,
    kind: 'restored',
    appliedVersion: nextVersion.version,
    previousLift: current.lift,
    nextLift: nextVersion.lift,
    detail: `复测得出新值：第 ${current.version} 版 ${current.lift} mm → 第 ${nextVersion.version} 版 ${nextVersion.lift} mm（量单 ${nextVersion.signedSlip}），解除挂起并恢复演算。`,
  }
  return { ok: true, event, ledger: pushEvent(appendVersion(ledger, recordId, nextVersion, false), event) }
}
