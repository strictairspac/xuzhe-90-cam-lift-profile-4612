import type { Finding, Item, Parameters, PlotBlock, PlotPath, Result } from '../core/types'

const epsilon = 1e-8
const round = (value: number) => Number(value.toFixed(3))

type Segment = { start: number; end: number; height: number; direction: number }
type Motion = { displacement: number; velocity: number; acceleration: number }

function motion(angle: number, h: number, rise: number, dwell: number, fall: number, rpm: number): Motion {
  const top = rise + dwell
  const bottom = top + fall
  const velocity = rpm * 6
  if (angle >= bottom) return { displacement: 0, velocity: 0, acceleration: 0 }
  if (angle >= rise && angle < top) return { displacement: h, velocity: 0, acceleration: 0 }
  const rising = angle < rise
  const duration = (rising ? rise : fall) / velocity
  const u = rising ? angle / rise : (angle - top) / fall
  const direction = rising ? 1 : -1
  const start = rising ? 0 : h
  const phase = 2 * Math.PI * u
  return {
    displacement: start + direction * h * (u - Math.sin(phase) / (2 * Math.PI)),
    velocity: direction * h * (1 - Math.cos(phase)) / duration,
    acceleration: direction * h * Math.sin(phase) * 2 * Math.PI / duration ** 2,
  }
}

function angleDistance(a: number, b: number): number {
  const difference = Math.abs(a - b)
  return Math.min(difference, 360 - difference)
}

export function evaluate(items: Item[], p: Parameters): Result {
  const h = Number(p.lift)
  const rise = Number(p.rise)
  const dwell = Number(p.dwell)
  const fall = Number(p.fall)
  const rpm = Number(p.rpm)
  const step = Number(p.step)
  const angleTolerance = Number(p.angleTolerance)
  const liftTolerance = Number(p.liftTolerance)
  const plot: Result['plot'] = { title: '一圈运动曲线与实测采样', unit: 'mm', variant: 'line', marks: [] }
  if (!(Number.isFinite(h + rise + dwell + fall + rpm + step + angleTolerance + liftTolerance)
     && h > 0 && rise > 0 && fall > 0 && dwell >= 0 && rise + dwell + fall <= 360
     && rpm > 0 && step >= 1 && angleTolerance >= 0 && angleTolerance <= 180 && liftTolerance >= 0)) {
    return { headline: '请核对运动段参数', summary: '升程和回程角必须大于零，三段总角度不能超出一圈。转速为正，抽样步长至少 1°，两项容差须非负。', metrics: [], findings: [], plot }
  }

  const profiles: Segment[] = [
    { start: 0, end: rise, height: h, direction: 1 },
    { start: rise + dwell, end: rise + dwell + fall, height: h, direction: -1 },
  ]
  const plannedAngles = [0, rise, rise + dwell, rise + dwell + fall]
  for (let angle = 0; angle < 360; angle += step) plannedAngles.push(angle)
  const uniqueAngles = [...new Set(plannedAngles.map(angle => angle % 360))].sort((a,b)=>a-b)
  const accepted = items.filter(item => {
    const angle = Number(item.values.angle)
    const lift = Number(item.values.lift)
    return Number.isFinite(angle + lift) && angle >= 0 && angle <= 360 && lift >= 0
  })
  const findings: Finding[] = []
  const missing = uniqueAngles.filter(angle => !accepted.some(item => angleDistance(angle, Number(item.values.angle)) <= angleTolerance + epsilon))
  for (const angle of missing) findings.push({
    id: 'sample-' + angle, title: `补采 ${round(angle)}°`, value: `预期 ${round(motion(angle,h,rise,dwell,fall,rpm).displacement)} mm`,
    detail: `没有量盘角落入 ±${angleTolerance}° 的范围；建议按教案角度补采。`, tone: 'warn',
  })
  let inaccurate = 0
  let maxDeviation = 0
  for (const item of accepted) {
    const angle = Number(item.values.angle)
    const reading = Number(item.values.lift)
    const expected = motion(angle, h, rise, dwell, fall, rpm)
    const deviation = reading - expected.displacement
    maxDeviation = Math.max(maxDeviation, Math.abs(deviation))
    const ok = Math.abs(deviation) <= liftTolerance + epsilon
    if (!ok) inaccurate++
    findings.push({
      id: item.id, title: item.name, value: `差值 ${round(deviation)} mm`,
      detail: `${angle}° 理论升程 ${round(expected.displacement)} mm。速度 ${round(expected.velocity)} mm/s，加速度 ${round(expected.acceleration)} mm/s²。`, tone: ok ? 'good' : 'warn',
    })
    plot.marks.push({ label: item.name, value: reading, limit: expected.displacement })
  }
  const validIds = new Set(accepted.map(item => item.id))
  for (const item of items.filter(item => !validIds.has(item.id))) findings.push({
    id: item.id, title: item.name, value: '量点待复核', detail: '观测角度须在 0 至 360°、升程读数须为非负数。', tone: 'warn',
  })
  const duration = Math.min(...profiles.map(profile => (profile.end - profile.start) / (rpm * 6)))
  const vmax = 2 * h / duration
  const amax = 2 * Math.PI * h / duration ** 2

  const scale = Math.max(1,h,...accepted.map(item=>Number(item.values.lift)))
  const x = (angle: number) => 9 + angle
  const y = (reading: number) => 110 - 100 * reading / scale
  const paths: PlotPath[] = [{ points: Array.from({ length: 361 }, (_, angle) => [x(angle), y(motion(angle,h,rise,dwell,fall,rpm).displacement)]), tone: 'good' }]
  const blocks: PlotBlock[] = [
    ...accepted.map(item => ({
      x: x(Number(item.values.angle)) - 1.5, y: y(Number(item.values.lift)) - 1.5, height: 3, width: 3,
      tone: Math.abs(Number(item.values.lift)-motion(Number(item.values.angle),h,rise,dwell,fall,rpm).displacement) > liftTolerance + epsilon ? 'warn' : 'neutral',
    } as PlotBlock)),
    ...missing.map(angle => ({ x: x(angle) - 1, y: 112, width: 2, height: 8, tone: 'warn' } as PlotBlock)),
  ]

  return {
    headline: !accepted.length ? '等待有效读盘采样' : missing.length ? `需要补采 ${missing.length} 个角度` : inaccurate || accepted.length < items.length ? '采样角齐备，读数需复核' : '整圈采样与教案吻合',
    summary: `一圈按 ${rpm} rpm 匀速演示。连续曲线显示理论升程，方点显示实测升程，底部警示刻线显示待补角度。`,
    metrics: [
      { label: '计划采样覆盖', value: `${uniqueAngles.length - missing.length} / ${uniqueAngles.length}`, detail: '含升、回程和停歇边界，0° 与 360° 同位' },
      { label: '最大速度绝对值', value: `${round(vmax)} mm/s`, detail: '短运动段的摆线半程速度峰值' },
      { label: '峰值加速度绝对值', value: `${round(amax)} mm/s²`, detail: '短运动段的四分一程与四分三程' },
      { label: '最大升程绝对差', value: accepted.length ? `${round(maxDeviation)} mm` : '—', detail: `${inaccurate} 笔超出 ±${liftTolerance} mm` },
    ],
    findings,
    plot: { ...plot, layout: { width: 378,height: 124, paths, blocks } },
  }
}
