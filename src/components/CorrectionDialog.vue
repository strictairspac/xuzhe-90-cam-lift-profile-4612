<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { CorrectionOutcome, Item, ReadingState } from '../core/types'
import { currentVersionOf } from '../core/corrections'
import { rowTime } from '../core/workspace'

const props = defineProps<{
  source: Item
  reading: ReadingState
  stationName: string
  onCorrect: (input: {
    recordId: string; recordName: string; station: string; signedSlip: string
    expectedVersion: number; lift: number; note: string; dispute?: boolean
  }) => CorrectionOutcome
  onResolve: (recordId: string, station: string, signedSlip: string, lift?: number) => CorrectionOutcome
}>()
const emit = defineEmits<{ close: [] }>()

const current = computed(() => currentVersionOf(props.reading))
const lift = ref<number | ''>(Number(props.source.values.lift))
const slip = ref('')
const station = ref(props.stationName)
const note = ref('')
const dispute = ref(false)
const resolveMode = ref(false)
const error = ref('')
const dialog = ref<HTMLElement>()
let previous: HTMLElement | null

onMounted(() => {
  previous = document.activeElement as HTMLElement | null
  dialog.value?.querySelector('input')?.focus()
})
onBeforeUnmount(() => { previous?.focus() })

function submit() {
  error.value = ''
  if (!slip.value.trim()) {
    error.value = '更正必须附上带签名的量单编号。'
    return
  }
  if (typeof lift.value !== 'number' || !Number.isFinite(lift.value)) {
    error.value = '请填写有效的更正读数。'
    return
  }
  const outcome = props.onCorrect({
    recordId: props.source.id,
    recordName: props.source.name,
    station: station.value.trim() || '未命名工位',
    signedSlip: slip.value,
    expectedVersion: props.reading.currentVersion,
    lift: lift.value,
    note: note.value,
    dispute: dispute.value,
  })
  if (outcome.ok) emit('close')
  else error.value = outcome.reason
}

function resolve() {
  error.value = ''
  if (!slip.value.trim()) {
    error.value = '复测恢复必须附上带签名的量单编号。'
    return
  }
  const outcome = props.onResolve(
    props.source.id,
    station.value.trim() || '复测工位',
    slip.value,
    resolveMode.value && typeof lift.value === 'number' ? lift.value : undefined,
  )
  if (outcome.ok) emit('close')
  else error.value = outcome.reason
}
</script>

<template>
  <div class="edit-layer" @keydown.esc="$emit('close')">
    <section ref="dialog" class="edit-sheet" role="dialog" aria-modal="true" aria-labelledby="correction-heading">
      <div class="editor-title">
        <h2 id="correction-heading">更正读数 · {{ source.name }}</h2>
        <AppButton @click="$emit('close')">关闭</AppButton>
      </div>

      <div class="version-card" :class="{ disputed: reading.disputed }">
        <div class="version-head">
          <StatusPill :tone="reading.disputed ? 'warn' : 'good'">
            {{ reading.disputed ? '争议挂起·待复测' : '当前有效' }} · 第 {{ reading.currentVersion }} 版
          </StatusPill>
          <small>{{ rowTime(current.at) }}</small>
        </div>
        <p class="version-value">{{ current.lift }} mm <small>（{{ current.station }} · 量单 {{ current.signedSlip }}）</small></p>
        <ol class="version-chain">
          <li v-for="version in reading.versions" :key="version.version"
            :class="{ current: version.version === reading.currentVersion }">
            <span>v{{ version.version }}</span>
            <strong>{{ version.lift }} mm</strong>
            <small>{{ version.station }} · {{ rowTime(version.at) }}</small>
          </li>
        </ol>
      </div>

      <form class="form-grid" novalidate @submit.prevent="reading.disputed ? resolve() : submit()">
        <label class="field"><span>工位名称</span><input v-model="station" placeholder="如：甲工位 / 乙工位" /></label>
        <label class="field"><span>签名量单编号 <small>必填，留痕可追溯</small></span>
          <input v-model="slip" placeholder="如：SLIP-60-014" /></label>
        <label class="field"><span>{{ reading.disputed ? '复测读数' : '更正后读数' }} <small>mm</small></span>
          <input v-model.number="lift" type="number" step="0.01" min="0" max="150" /></label>
        <label class="field"><span>更正说明</span><textarea v-model="note" rows="2" placeholder="更正依据、复测情况等" /></label>

        <label v-if="!reading.disputed" class="check-inline">
          <input type="checkbox" v-model="dispute" />
          与现值有争议且暂无法判定：挂起该读数等待下课复测（不覆盖，其他刻线照常使用）
        </label>
        <label v-else class="check-inline">
          <input type="checkbox" v-model="resolveMode" />
          复测得出新值（勾选并填写读数）；不勾选则确认现值无误、仅解除挂起
        </label>

        <p v-if="error" class="feedback" role="alert">{{ error }}</p>
        <div class="actions action-row">
          <AppButton v-if="!reading.disputed" primary type="submit">
            {{ dispute ? '提交争议挂起' : '提交更正（基于第 ' + reading.currentVersion + ' 版）' }}
          </AppButton>
          <AppButton v-else primary type="submit">完成复测并恢复</AppButton>
        </div>
        <p class="muted" style="font-size:12px">
          若另一工位已先确认更新，本提交会因版本号不一致被拒绝并保留全部留痕，不会静默覆盖对方读数。
        </p>
      </form>
    </section>
  </div>
</template>
