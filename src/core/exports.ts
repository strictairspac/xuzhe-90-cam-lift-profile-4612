import type { Handoff, Ledger, Snapshot } from './types'
import { meta } from './workspace'

export function exportHandoff(run: Snapshot, handoff?: Handoff, ledger?: Ledger) {
  const payload = {
    workspace: meta.title,
    run,
    handoff: handoff ?? null,
    // 附上读数版本链与只追加留痕，便于接班方核对原班次每次读数与争议处理
    ledger: ledger ?? null,
  }
  const text = JSON.stringify(payload, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), {
    href: url,
    download: meta.slug + '-' + run.id.slice(0, 8) + '.json',
  })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
