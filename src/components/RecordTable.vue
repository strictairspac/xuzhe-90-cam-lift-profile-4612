<script setup lang="ts">
import type { Field, Item, Ledger } from '../core/types'
import { currentVersionOf } from '../core/corrections'
defineProps<{ items: Item[]; fields: Field[]; editable: boolean; ledger: Ledger }>()
defineEmits<{ edit: [item: Item]; correct: [item: Item] }>()
</script>

<template>
  <div v-if="!items.length" class="empty">没有符合条件的记录。请调整搜索或分组。</div>
  <div v-else class="table-scroll"><table aria-label="业务记录">
    <thead><tr><th scope="col">记录名称</th><th scope="col">分组</th>
      <th v-for="field in fields" :key="field.key" scope="col">{{ field.label }} <small v-if="field.unit">{{ field.unit }}</small></th>
      <th scope="col">读数状态</th><th scope="col">备注</th><th v-if="editable" scope="col">操作</th>
    </tr></thead>
    <tbody><tr v-for="item in items" :key="item.id"
      :class="{ 'row-disputed': ledger.readings[item.id]?.disputed }">
      <th scope="row">{{ item.name }}</th><td>{{ item.group }}</td>
      <td v-for="field in fields" :key="field.key">{{ item.values[field.key] }}</td>
      <td>
        <template v-if="ledger.readings[item.id]">
          <StatusPill :tone="ledger.readings[item.id].disputed ? 'warn' : 'good'">
            {{ ledger.readings[item.id].disputed ? '争议挂起' : '有效' }}
            · v{{ currentVersionOf(ledger.readings[item.id]).version }}
          </StatusPill>
        </template>
        <StatusPill v-else tone="neutral">未登记</StatusPill>
      </td>
      <td>{{ item.note || '—' }}</td>
      <td v-if="editable" class="row-actions">
        <AppButton class="small-button" :aria-label="'更正 ' + item.name" @click="$emit('correct', item)">更正读数</AppButton>
        <AppButton class="small-button" :aria-label="'编辑 ' + item.name" @click="$emit('edit', item)">编辑</AppButton>
      </td>
    </tr></tbody>
  </table></div>
</template>
