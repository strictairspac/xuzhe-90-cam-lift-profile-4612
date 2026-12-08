export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone; color?: string; filled?: boolean }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = { id: string; at: string; scenario: string; parameters: Parameters; inputs: string[]; result: Result }
export type Handoff = { runId: string; at: string; note: string }

/** 读数的可用状态：有效可演算 / 争议挂起待复测。历史版本一律保留，不就地改写。 */
export type ReadingStatus = 'active' | 'disputed'

/** 一次不可变的读盘读数版本。更正从不改写旧版本，而是追加新版本。 */
export type ReadingVersion = {
  version: number
  lift: number
  note: string
  station: string
  /** 带签名的量单标识，确认该读数来源可追溯 */
  signedSlip: string
  at: string
}

/** 同一条刻线记录的读数版本链（按 version 升序，全部不可变） */
export type ReadingState = {
  recordId: string
  angle: number
  /** 指向当前有效版本号；争议时仍指向最新版本，但 disputed 为 true */
  currentVersion: number
  /** 当前读数是否因争议挂起，挂起期间不参与演算 */
  disputed: boolean
  versions: ReadingVersion[]
}

/** 只追加的留痕事件：成功更正、并发冲突、争议挂起、复测恢复都记录在案 */
export type CorrectionEvent = {
  id: string
  at: string
  recordId: string
  recordName: string
  station: string
  signedSlip: string
  kind: 'confirmed' | 'conflict' | 'disputed' | 'restored'
  expectedVersion: number
  appliedVersion: number
  previousLift: number | null
  nextLift: number | null
  detail: string
}

/** 读数台账：recordId -> 版本链，查询当前有效版本为 O(1) 直达 */
export type Ledger = {
  readings: Record<string, ReadingState>
  events: CorrectionEvent[]
}

export type CorrectionRequest = {
  recordId: string
  recordName: string
  station: string
  signedSlip: string
  expectedVersion: number
  lift: number
  note: string
  at: string
  /** true 表示提交方对当前有效读数有异议，要求挂起等待复测，而非直接覆盖 */
  dispute?: boolean
}

export type CorrectionOutcome =
  | { ok: true; event: CorrectionEvent; ledger: Ledger }
  | { ok: false; reason: string; event?: CorrectionEvent; ledger: Ledger }

export type State = { items: Item[]; runs: Snapshot[]; handoffs: Handoff[]; role: Role; ledger: Ledger }
