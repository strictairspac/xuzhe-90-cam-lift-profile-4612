<script setup lang="ts">
import { computed, ref } from 'vue'
import { meta } from '../core/workspace'
import { groupNames, matchingRecords } from '../core/records'
import { emptyRecord } from '../core/validation'
import type { Item } from '../core/types'
import { fields } from '../domain/records'
import { useWorkspace, workspace } from '../store'
import SectionHead from '../components/SectionHead.vue'
import RecordTable from '../components/RecordTable.vue'
import RecordEditor from '../components/RecordEditor.vue'
import CorrectionDialog from '../components/CorrectionDialog.vue'

const app = useWorkspace()
const query = ref('')
const group = ref('')
const edited = ref<Item>()
const corrected = ref<Item>()
const drillMessage = ref('')
const editable = computed(() => app.state.role === 'operator')
const visible = computed(() => matchingRecords(app.state.items, query.value, group.value))
const correctionReading = computed(() =>
  corrected.value ? app.state.ledger.readings[corrected.value.id] : undefined)

function openCorrection(item: Item) {
  corrected.value = item
  drillMessage.value = ''
}

/**
 * 并发演练：两个工位基于同一版本各自提交更正。
 * 第一个提交确认成功；第二个提交因版本号已推进而被拒绝并留痕，绝不静默覆盖。
 */
function runConcurrencyDrill() {
  const target = app.state.items.find(item => Number(item.values.angle) === 60) ?? app.state.items[1]
  if (!target) { drillMessage.value = '没有可用于演练的读数。'; return }
  const reading = app.state.ledger.readings[target.id]
  if (!reading) { drillMessage.value = '该读数尚未登记版本。'; return }
  const baseVersion = reading.currentVersion
  const first = workspace.correct({
    recordId: target.id, recordName: target.name, station: '甲工位', signedSlip: 'DRILL-JIA-13',
    expectedVersion: baseVersion, lift: 13, note: '演练：甲工位先确认',
  })
  const second = workspace.correct({
    recordId: target.id, recordName: target.name, station: '乙工位', signedSlip: 'DRILL-YI-11',
    expectedVersion: baseVersion, lift: 11, note: '演练：乙工位基于旧版本后到',
  })
  const latest = app.state.ledger.readings[target.id]
  drillMessage.value =
    `甲工位（13 mm）：${first.ok ? '已确认 v' + first.event.appliedVersion : '被拒绝'}；` +
    `乙工位（11 mm）：${second.ok ? '已确认' : '版本冲突被拒绝并留痕'}。` +
    `当前有效读数仍为 ${latest ? latest.versions[latest.versions.length - 1].lift : '—'} mm，` +
    `乙工位可在「补采交班」查看留痕后刷新重提。`
  corrected.value = app.state.items.find(item => item.id === target.id)
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[1]" hint="筛选本批资料。更正读数走版本校验，并发冲突不覆盖、可回溯。">
      <AppButton v-if="editable" @click="runConcurrencyDrill">并发更正演练</AppButton>
      <AppButton v-if="editable" primary @click="edited = emptyRecord(fields)">新增记录</AppButton>
    </SectionHead>
    <section class="panel">
      <div class="filters">
        <label class="field"><span>搜索记录</span><input v-model="query" type="search" placeholder="名称、分组、备注或字段值" /></label>
        <label class="field"><span>分组</span><select v-model="group"><option value="">全部分组</option>
          <option v-for="name in groupNames(app.state.items)" :key="name">{{ name }}</option></select>
        </label>
        <small>{{ visible.length }} / {{ app.state.items.length }} 条</small>
      </div>
      <p v-if="drillMessage" class="feedback drill-note" role="status">{{ drillMessage }}</p>
      <RecordTable :items="visible" :fields="fields" :editable="editable" :ledger="app.state.ledger"
        @edit="edited = $event" @correct="openCorrection" />
    </section>
    <RecordEditor v-if="edited && editable" :source="edited" :on-save="workspace.save" :on-remove="workspace.remove" @close="edited = undefined" />
    <CorrectionDialog v-if="corrected && correctionReading && editable" :source="corrected"
      :reading="correctionReading" station-name="本工位" :on-correct="workspace.correct"
      :on-resolve="workspace.resolve" @close="corrected = undefined" />
  </main>
</template>
