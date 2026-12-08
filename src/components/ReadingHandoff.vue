<script setup lang="ts">
import { computed } from 'vue'
import { currentVersionOf } from '../core/corrections'
import { rowTime } from '../core/workspace'
import type { Item, Ledger } from '../core/types'

const props = defineProps<{ items: Item[]; ledger: Ledger }>()

const rows = computed(() => props.items
  .map(item => ({ item, reading: props.ledger.readings[item.id] }))
  .filter(row => !!row.reading))

const disputed = computed(() => rows.value.filter(row => row.reading!.disputed))
const usableCount = computed(() => rows.value.length - disputed.value.length)

const recentEvents = computed(() => [...props.ledger.events].reverse().slice(0, 12))

function toneOf(kind: string) {
  return kind === 'conflict' || kind === 'disputed' ? 'warn' : 'good'
}
const kindLabel: Record<string, string> = {
  confirmed: '确认更正', conflict: '并发冲突', disputed: '争议挂起', restored: '复测恢复',
}
</script>

<template>
  <section class="panel reading-handoff">
    <div class="actions">
      <h2>读数交班</h2>
      <StatusPill tone="good">{{ usableCount }} 条可照常使用</StatusPill>
      <StatusPill v-if="disputed.length" tone="warn">{{ disputed.length }} 条争议挂起</StatusPill>
    </div>

    <div class="table-scroll">
      <table aria-label="读数交班明细">
        <thead><tr>
          <th scope="col">刻线记录</th><th scope="col">角度</th>
          <th scope="col">当前有效读数</th><th scope="col">有效版本 / 工位</th>
          <th scope="col">签名量单</th><th scope="col">状态</th><th scope="col">其他刻线</th>
        </tr></thead>
        <tbody>
          <tr v-for="row in rows" :key="row.item.id" :class="{ 'row-disputed': row.reading!.disputed }">
            <th scope="row">{{ row.item.name }}</th>
            <td>{{ row.reading!.angle }}°</td>
            <td><strong>{{ currentVersionOf(row.reading!).lift }} mm</strong></td>
            <td>v{{ row.reading!.currentVersion }} · {{ currentVersionOf(row.reading!).station }}
              <br /><small>{{ rowTime(currentVersionOf(row.reading!).at) }}</small></td>
            <td><code>{{ currentVersionOf(row.reading!).signedSlip }}</code></td>
            <td>
              <StatusPill :tone="row.reading!.disputed ? 'warn' : 'good'">
                {{ row.reading!.disputed ? '争议挂起·待复测' : '有效可演算' }}
              </StatusPill>
            </td>
            <td><small v-if="row.reading!.disputed">本刻线暂停，其余 {{ usableCount }} 条照常</small>
              <small v-else>正常开课</small></td>
          </tr>
        </tbody>
      </table>
    </div>

    <h3>更正与争议留痕（只追加，不可覆盖）</h3>
    <p v-if="!recentEvents.length" class="muted">尚无更正记录。</p>
    <ol v-else class="event-list">
      <li v-for="event in recentEvents" :key="event.id">
        <StatusPill :tone="toneOf(event.kind)">{{ kindLabel[event.kind] }}</StatusPill>
        <div class="event-body">
          <strong>{{ event.recordName }}</strong>
          <small>{{ rowTime(event.at) }} · {{ event.station }} · 量单 {{ event.signedSlip }}</small>
          <p>{{ event.detail }}</p>
        </div>
      </li>
    </ol>
  </section>
</template>
