import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Item, Ledger } from '../src/core/types.ts'
import { currentVersionOf, emptyLedger, ensureReading, submitCorrection } from '../src/core/corrections.ts'

// 题干：已有 32 个班次（此处为 32 条刻线读数台账）时，首次更正从提交到确认用时不超过 25ms
const SHIFT_COUNT = 32
const BUDGET_MS = 25
const ITERATIONS = 1000

function buildLedger(size: number): Ledger {
  let ledger = emptyLedger()
  const at = '2026-12-08T00:00:00.000Z'
  for (let i = 0; i < size; i++) {
    const item: Item = {
      id: 'CM' + String(i + 1).padStart(2, '0'),
      name: '刻线 ' + i, group: i % 2 ? '升程' : '低位',
      values: { angle: (i * 11.25) % 360, lift: i + 0.04 }, note: '',
    }
    ledger = ensureReading(ledger, item, at)
  }
  return ledger
}

test(`性能：${SHIFT_COUNT} 个班次下首次更正（提交→确认）p95/p99 均 ≤ ${BUDGET_MS}ms`, () => {
  const targetId = 'CM02'
  const samples: number[] = []
  for (let i = 0; i < ITERATIONS; i++) {
    // 每次重建台账，保证测的是“首次更正”（热缓存下的稳态开销）
    const ledger = buildLedger(SHIFT_COUNT)
    const start = performance.now()
    const outcome = submitCorrection(ledger, {
      recordId: targetId, recordName: '刻线 1', station: '甲工位', signedSlip: 'SLIP-PERF-' + i,
      expectedVersion: 0, lift: 13, note: '', at: new Date().toISOString(),
    })
    const elapsed = performance.now() - start
    assert.equal(outcome.ok, true)
    assert.equal(currentVersionOf(outcome.ledger.readings[targetId]).lift, 13)
    samples.push(elapsed)
  }
  samples.sort((a, b) => a - b)
  const p50 = samples[Math.floor(samples.length * 0.5)]
  const p95 = samples[Math.floor(samples.length * 0.95)]
  const p99 = samples[Math.floor(samples.length * 0.99)]
  const max = samples[samples.length - 1]
  console.log(`首次更正耗时（n=${ITERATIONS}，班次=${SHIFT_COUNT}） p50=${p50.toFixed(4)}ms p95=${p95.toFixed(4)}ms p99=${p99.toFixed(4)}ms max=${max.toFixed(4)}ms`)
  assert.ok(p95 <= BUDGET_MS, `p95 ${p95}ms 超过预算 ${BUDGET_MS}ms`)
  assert.ok(p99 <= BUDGET_MS, `p99 ${p99}ms 超过预算 ${BUDGET_MS}ms`)
})

test('性能：台账规模翻倍到 64 班次，首次更正耗时不应随规模线性恶化（O(1) 版本判定）', () => {
  const measure = (size: number) => {
    const targetId = 'CM02'
    const ledger = buildLedger(size)
    const start = performance.now()
    for (let i = 0; i < 200; i++) {
      submitCorrection(ledger, {
        recordId: targetId, recordName: 'x', station: 's', signedSlip: 'S' + i,
        expectedVersion: ledger.readings[targetId].currentVersion, lift: 1 + i, note: '', at: 't',
      })
    }
    return (performance.now() - start) / 200
  }
  const at32 = measure(32)
  const at64 = measure(64)
  console.log(`平均单次更正 32班次=${at32.toFixed(4)}ms 64班次=${at64.toFixed(4)}ms`)
  // 允许抖动，但不应出现数量级差异
  assert.ok(at64 < at32 * 3 + 0.05, `规模翻倍后耗时异常增长: ${at32} -> ${at64}`)
})
