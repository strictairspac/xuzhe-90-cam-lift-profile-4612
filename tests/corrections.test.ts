import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Item, Ledger } from '../src/core/types.ts'
import {
  currentVersionOf, emptyLedger, ensureReading, isUsable, readingOf, resolveDispute,
  submitCorrection, usableRecordIds,
} from '../src/core/corrections.ts'

const item: Item = {
  id: 'CM02', name: '升程中点', group: '升程',
  values: { angle: 60, lift: 10.04 }, note: '60° 刻线读盘',
}

function boot(): Ledger {
  return ensureReading(emptyLedger(), item, '2026-12-08T00:00:00.000Z')
}

test('引导：初始读数为不可变的 v0，且重复引导幂等', () => {
  const ledger = boot()
  const state = readingOf(ledger, 'CM02')!
  assert.equal(state.currentVersion, 0)
  assert.equal(state.disputed, false)
  assert.equal(currentVersionOf(state).lift, 10.04)
  assert.deepEqual(ensureReading(ledger, item, 'later'), ledger)
})

test('题干场景：甲 13mm 先确认、乙 11mm 基于同版本后到 → 乙被拒绝，11mm 不覆盖 13mm', () => {
  const ledger = boot()
  const baseVersion = ledger.readings.CM02.currentVersion

  const jia = submitCorrection(ledger, {
    recordId: 'CM02', recordName: '升程中点', station: '甲工位', signedSlip: 'SLIP-JIA',
    expectedVersion: baseVersion, lift: 13, note: '', at: '2026-12-08T01:00:00.000Z',
  })
  assert.equal(jia.ok, true)
  if (!jia.ok) throw new Error('甲应当确认成功')
  assert.equal(currentVersionOf(jia.ledger.readings.CM02).lift, 13)
  assert.equal(jia.event.kind, 'confirmed')

  const yi = submitCorrection(jia.ledger, {
    recordId: 'CM02', recordName: '升程中点', station: '乙工位', signedSlip: 'SLIP-YI',
    expectedVersion: baseVersion, lift: 11, note: '', at: '2026-12-08T01:00:01.000Z',
  })
  assert.equal(yi.ok, false)
  if (yi.ok) throw new Error('乙基于过期版本必须被拒绝')
  assert.equal(yi.event?.kind, 'conflict')

  // 关键不变式：重开（用最新 ledger）后仍是 13，11 没有悄悄覆盖
  const reopened = yi.ledger
  assert.equal(currentVersionOf(reopened.readings.CM02).lift, 13)
  assert.equal(reopened.readings.CM02.currentVersion, 1)
  // 乙的尝试被留痕，且数值保留可恢复
  assert.equal(reopened.events.some(e => e.kind === 'conflict' && e.station === '乙工位'), true)
})

test('乙刷新后基于最新版本重新提交 11mm → 成功并成为当前有效读数，旧值保留', () => {
  let ledger = boot()
  const v0 = ledger.readings.CM02.currentVersion
  const first = submitCorrection(ledger, {
    recordId: 'CM02', recordName: '升程中点', station: '甲工位', signedSlip: 'SLIP-JIA',
    expectedVersion: v0, lift: 13, note: '', at: 't1',
  })
  assert.ok(first.ok)
  ledger = first.ledger

  const retry = submitCorrection(ledger, {
    recordId: 'CM02', recordName: '升程中点', station: '乙工位', signedSlip: 'SLIP-YI-2',
    expectedVersion: ledger.readings.CM02.currentVersion, lift: 11, note: '', at: 't2',
  })
  assert.equal(retry.ok, true)
  if (!retry.ok) throw new Error('基于最新版本应成功')
  assert.equal(currentVersionOf(retry.ledger.readings.CM02).lift, 11)
  // 完整版本链保留：10.04 -> 13 -> 11
  assert.deepEqual(retry.ledger.readings.CM02.versions.map(v => v.lift), [10.04, 13, 11])
})

test('无签名量单的更正被拒绝', () => {
  const ledger = boot()
  const outcome = submitCorrection(ledger, {
    recordId: 'CM02', recordName: '升程中点', station: '甲工位', signedSlip: '   ',
    expectedVersion: 0, lift: 12, note: '', at: 't',
  })
  assert.equal(outcome.ok, false)
})

test('争议挂起：不覆盖现值、读数不可演算，其余刻线照常', () => {
  const other: Item = { id: 'CM03', name: '升程末端', group: '停歇', values: { angle: 120, lift: 20 }, note: '' }
  let ledger = ensureReading(boot(), other, 't0')

  const disputed = submitCorrection(ledger, {
    recordId: 'CM02', recordName: '升程中点', station: '乙工位', signedSlip: 'SLIP-DISPUTE',
    expectedVersion: 0, lift: 99, note: '我认为不对', dispute: true, at: 't1',
  })
  assert.equal(disputed.ok, true)
  ledger = disputed.ledger
  // 现值未被 99 覆盖
  assert.equal(currentVersionOf(ledger.readings.CM02).lift, 10.04)
  assert.equal(ledger.readings.CM02.disputed, true)
  assert.equal(isUsable(ledger, 'CM02'), false)
  // 其他刻线照常可用
  assert.deepEqual([...usableRecordIds(ledger)].sort(), ['CM03'])
  assert.equal(ledger.events.at(-1)?.kind, 'disputed')
})

test('复测恢复：确认现值则仅解除挂起；给新值则追加版本，两种都可恢复演算', () => {
  let ledger = boot()
  const disputed = submitCorrection(ledger, {
    recordId: 'CM02', recordName: '升程中点', station: '乙工位', signedSlip: 'SLIP-D',
    expectedVersion: 0, lift: 0, dispute: true, note: '', at: 't1',
  })
  ledger = disputed.ledger
  assert.equal(isUsable(ledger, 'CM02'), false)

  const keep = resolveDispute(ledger, 'CM02', '复测工位', 'SLIP-R1', 't2')
  assert.equal(keep.ok, true)
  ledger = keep.ledger
  assert.equal(ledger.readings.CM02.disputed, false)
  assert.equal(currentVersionOf(ledger.readings.CM02).lift, 10.04)

  // 再次挂起并以新值恢复
  ledger = submitCorrection(ledger, {
    recordId: 'CM02', recordName: '升程中点', station: '乙工位', signedSlip: 'SLIP-D2',
    expectedVersion: ledger.readings.CM02.currentVersion, lift: 0, dispute: true, note: '', at: 't3',
  }).ledger
  const withValue = resolveDispute(ledger, 'CM02', '复测工位', 'SLIP-R2', 't4', 10.5)
  assert.equal(withValue.ok, true)
  ledger = withValue.ledger
  assert.equal(ledger.readings.CM02.disputed, false)
  assert.equal(currentVersionOf(ledger.readings.CM02).lift, 10.5)
  assert.equal(isUsable(ledger, 'CM02'), true)
})

test('历史版本不可变：更正后旧版本对象保持原值，且所有事件只追加', () => {
  let ledger = boot()
  const v0Snapshot = structuredClone(ledger.readings.CM02.versions[0])
  const eventCount = ledger.events.length
  const outcome = submitCorrection(ledger, {
    recordId: 'CM02', recordName: '升程中点', station: '甲工位', signedSlip: 'S',
    expectedVersion: 0, lift: 13, note: '', at: 't',
  })
  ledger = outcome.ledger
  assert.deepEqual(ledger.readings.CM02.versions[0], v0Snapshot)
  assert.equal(ledger.events.length, eventCount + 1)
})

test('未登记记录的更正被拒绝', () => {
  const outcome = submitCorrection(emptyLedger(), {
    recordId: 'NOPE', recordName: 'X', station: '甲', signedSlip: 'S',
    expectedVersion: 0, lift: 1, note: '', at: 't',
  })
  assert.equal(outcome.ok, false)
})
