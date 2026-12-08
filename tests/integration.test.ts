import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Item, Ledger } from '../src/core/types.ts'
import {
  currentVersionOf, emptyLedger, ensureReading, isUsable, resolveDispute,
  submitCorrection, usableRecordIds,
} from '../src/core/corrections.ts'

// 模拟 6 条刻线的一个班次，覆盖「甲乙并发更正 → 争议挂起 → 其他刻线开课 → 复测恢复」全流程
function seedShift(): { ledger: Ledger; items: Item[] } {
  const items: Item[] = [
    { id: 'CM01', name: '零位刻线', group: '低位', values: { angle: 0, lift: 0 }, note: '' },
    { id: 'CM02', name: '升程中点', group: '升程', values: { angle: 60, lift: 10.04 }, note: '60°' },
    { id: 'CM03', name: '升程末端', group: '停歇', values: { angle: 120, lift: 20 }, note: '' },
    { id: 'CM04', name: '高位停歇末', group: '停歇', values: { angle: 180, lift: 19.96 }, note: '' },
    { id: 'CM05', name: '回程中点', group: '回程', values: { angle: 240, lift: 10.01 }, note: '' },
    { id: 'CM06', name: '回程末端', group: '低位', values: { angle: 300, lift: 0.02 }, note: '' },
  ]
  let ledger = emptyLedger()
  for (const item of items) ledger = ensureReading(ledger, item, 't0')
  return { ledger, items }
}

test('集成：并发更正被拒 → 争议挂起不影响其他刻线演算 → 复测恢复，全程留痕可回溯', () => {
  const { ledger: boot, items } = seedShift()
  let ledger = boot
  const target = 'CM02'

  // 1) 甲乙基于同一 v0 并发提交
  const v0 = ledger.readings[target].currentVersion
  const jia = submitCorrection(ledger, {
    recordId: target, recordName: '升程中点', station: '甲工位', signedSlip: 'S-JIA',
    expectedVersion: v0, lift: 13, note: '', at: 't1',
  })
  assert.ok(jia.ok)
  ledger = jia.ledger

  const yi = submitCorrection(ledger, {
    recordId: target, recordName: '升程中点', station: '乙工位', signedSlip: 'S-YI',
    expectedVersion: v0, lift: 11, note: '', at: 't2',
  })
  assert.equal(yi.ok, false)
  ledger = yi.ledger
  assert.equal(currentVersionOf(ledger.readings[target]).lift, 13) // 11 未覆盖

  // 2) 乙对 13 有异议，挂起等待下课复测
  const dispute = submitCorrection(ledger, {
    recordId: target, recordName: '升程中点', station: '乙工位', signedSlip: 'S-DIS',
    expectedVersion: ledger.readings[target].currentVersion, lift: 13, dispute: true, note: '', at: 't3',
  })
  assert.ok(dispute.ok)
  ledger = dispute.ledger
  assert.equal(isUsable(ledger, target), false)

  // 3) 演算可用集合：除 CM02 外其余 5 条刻线照常开课
  const usable = usableRecordIds(ledger)
  assert.equal(usable.size, items.length - 1)
  assert.equal(usable.has(target), false)
  assert.equal(usable.has('CM03'), true)

  // 4) 下课复测得出 11，恢复并追加新版本
  const resolved = resolveDispute(ledger, target, '复测工位', 'S-RE', 't4', 11)
  assert.ok(resolved.ok)
  ledger = resolved.ledger
  assert.equal(isUsable(ledger, target), true)
  assert.equal(currentVersionOf(ledger.readings[target]).lift, 11)

  // 5) 全程留痕：确认、冲突、争议、恢复各一条，版本链完整保留 10.04 → 13 → 11
  const kinds = ledger.events.map(e => e.kind)
  assert.deepEqual(kinds, ['confirmed', 'conflict', 'disputed', 'restored'])
  assert.deepEqual(ledger.readings[target].versions.map(v => v.lift), [10.04, 13, 11])
  // 每条留痕都带签名量单，可追溯到提交工位
  assert.ok(ledger.events.every(e => e.signedSlip.startsWith('S-')))
})
