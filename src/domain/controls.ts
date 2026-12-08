import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  {"key": "lift", "label": "教案全升程", "type": "number", "unit": "mm", "min": 0.1, "max": 150, "step": 0.1},
  {"key": "rise", "label": "摆线升程角", "type": "number", "unit": "°", "min": 10, "max": 330, "step": 1},
  {"key": "dwell", "label": "高位停歇角", "type": "number", "unit": "°", "min": 0, "max": 330, "step": 1},
  {"key": "fall", "label": "摆线回程角", "type": "number", "unit": "°", "min": 10, "max": 330, "step": 1},
  {"key": "rpm", "label": "演示匀速", "type": "number", "unit": "rpm", "min": 1, "max": 60, "step": 0.1},
  {"key": "step", "label": "计划采样步长", "type": "number", "unit": "°", "min": 5, "max": 180, "step": 1},
  {"key": "angleTolerance", "label": "采样允许角差", "type": "number", "unit": "°", "min": 0, "max": 10, "step": 0.1},
  {"key": "liftTolerance", "label": "读盘升程误差限", "type": "number", "unit": "mm", "min": 0, "max": 10, "step": 0.01},
]

export const scenarios: Scenario[] = [
  {"name": "60° 教案刻线", "description": "用低速教学 6 rpm 和 60° 取样网格核对读数。", "values": {"lift": 20, "rise": 120, "dwell": 60, "fall": 120, "rpm": 6, "step": 60, "angleTolerance": 1, "liftTolerance": 0.1}},
  {"name": "30° 加密采样", "description": "转为 30° 网格，保持教案运动规律与读盘容差。", "values": {"lift": 20, "rise": 120, "dwell": 60, "fall": 120, "rpm": 6, "step": 30, "angleTolerance": 1, "liftTolerance": 0.1}},
  {"name": "改升程教案", "description": "换 24 mm 全升程及 12 rpm 演示，复核旧量点是否偏离。", "values": {"lift": 24, "rise": 120, "dwell": 60, "fall": 120, "rpm": 12, "step": 60, "angleTolerance": 1, "liftTolerance": 0.1}},
]
