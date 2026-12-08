import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  {"key": "angle", "label": "手摇盘角度", "type": "number", "unit": "°", "min": 0, "max": 360, "step": 0.1},
  {"key": "lift", "label": "实测升程", "type": "number", "unit": "mm", "min": 0, "max": 150, "step": 0.01},
]

export const seedRecords: Item[] = [
  {"id": "CM01", "name": "零位刻线", "group": "低位", "values": {"angle": 0, "lift": 0}, "note": "从针尖接触基准圆处读起。"},
  {"id": "CM02", "name": "升程中点", "group": "升程", "values": {"angle": 60, "lift": 10.04}, "note": "轻摇到刻线后记录最大读盘误差。"},
  {"id": "CM03", "name": "升程末端", "group": "停歇", "values": {"angle": 120, "lift": 20.0}, "note": "顶段整数位置。"},
  {"id": "CM04", "name": "高位停歇末", "group": "停歇", "values": {"angle": 180, "lift": 19.96}, "note": "回程开始前的量点。"},
  {"id": "CM05", "name": "回程中点", "group": "回程", "values": {"angle": 240, "lift": 10.01}, "note": "升程量以原零位为基准。"},
  {"id": "CM06", "name": "回程末端", "group": "低位", "values": {"angle": 300, "lift": 0.02}, "note": "低程段连续检查。"},
]
