import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { State } from '../src/core/types.ts'
import { hydrateState } from '../src/core/storage.ts'
import { currentVersionOf } from '../src/core/corrections.ts'

const legacyState = {
  items: [
    { id: 'CM01', name: '零位刻线', group: '低位', values: { angle: 0, lift: 0 }, note: '' },
    { id: 'CM02', name: '升程中点', group: '升程', values: { angle: 60, lift: 10.04 }, note: '' },
  ],
  runs: [],
  handoffs: [],
  role: 'operator',
  // 旧版本没有 ledger 字段
}

test('迁移：旧状态（无 ledger）自动引导 v0 读数，不丢失原记录', () => {
  const hydrated = hydrateState(legacyState) as State
  assert.ok(hydrated)
  assert.equal(hydrated.items.length, 2)
  const state = hydrated.ledger.readings.CM02
  assert.equal(state.currentVersion, 0)
  assert.equal(currentVersionOf(state).lift, 10.04)
  assert.equal(state.disputed, false)
})

test('迁移：已带 ledger 的状态原样保留，含争议标志与版本链', () => {
  const withLedger: unknown = {
    ...legacyState,
    ledger: {
      readings: {
        CM02: {
          recordId: 'CM02', angle: 60, currentVersion: 2, disputed: true,
          versions: [
            { version: 0, lift: 10.04, note: '', station: '原班次', signedSlip: 'seed-0', at: 't0' },
            { version: 1, lift: 13, note: '', station: '甲工位', signedSlip: 's1', at: 't1' },
            { version: 2, lift: 11, note: '', station: '乙工位', signedSlip: 's2', at: 't2' },
          ],
        },
      },
      events: [{ id: 'e1' }],
    },
  }
  const hydrated = hydrateState(withLedger) as State
  assert.equal(hydrated.ledger.readings.CM02.disputed, true)
  assert.equal(hydrated.ledger.readings.CM02.currentVersion, 2)
  assert.equal(currentVersionOf(hydrated.ledger.readings.CM02).lift, 11)
  // 未在 ledger 中的旧 item 也会被补登记
  assert.ok(hydrated.ledger.readings.CM01)
})

test('迁移：非法状态返回 undefined', () => {
  assert.equal(hydrateState(null), undefined)
  assert.equal(hydrateState({ items: 'nope', runs: [], handoffs: [] }), undefined)
  assert.equal(hydrateState({ items: [], runs: [], handoffs: [], role: 'hacker' }), undefined)
})
