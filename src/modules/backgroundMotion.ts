import { sampleArtworkLab, type ArtworkField } from './backgroundArtworkField'

// 物理坐标中的旋转与面积保持剪切。时间由引擎积分强度，改速度不改变当前相位。
const INITIAL_ANGLE = Math.PI / 4
const ANGULAR_SPEED = 0.019
const SHEAR_SPEED = 0.028
const SHEAR_AMPLITUDE = 0.55
const SHEAR_FREQUENCY = 2.3
const SOURCE_SCALE = 0.78
const SECONDARY_SCALE = 0.88
const SECONDARY_WEIGHT = 0.24
export const BACKGROUND_MESH_COLUMNS = 32
export const BACKGROUND_MESH_ROWS = 20

export function createBackgroundMesh(columns = BACKGROUND_MESH_COLUMNS, rows = BACKGROUND_MESH_ROWS) {
  const width = Math.max(1, Math.min(64, Math.floor(Number.isFinite(columns) ? columns : BACKGROUND_MESH_COLUMNS)))
  const height = Math.max(1, Math.min(64, Math.floor(Number.isFinite(rows) ? rows : BACKGROUND_MESH_ROWS)))
  const data = new Float32Array((height * (width + 1) * 2 + (height - 1) * 2) * 2)
  let offset = 0
  const add = (x: number, y: number) => { data[offset++] = x / width * 2 - 1; data[offset++] = y / height * 2 - 1 }
  for (let y = 0; y < height; y += 1) {
    if (y) add(0, y)
    for (let x = 0; x <= width; x += 1) { add(x, y); add(x, y + 1) }
    if (y < height - 1) add(width, y + 1)
  }
  return data
}

/** 先以双精度缩减角度，再上传小数值，避免数小时后 float uniform 丢失逐帧变化。 */
export function backgroundMotionPhases(phase: number, target = new Float32Array(2)) {
  const circle = Math.PI * 2
  target[0] = (phase * ANGULAR_SPEED + INITIAL_ANGLE) % circle
  target[1] = (phase * SHEAR_SPEED + 1.3) % circle
  return target
}

/** 同一个映射供一次换图的空间幅度估计与逐帧 vertex shader 使用。返回前不截断坐标。 */
export function sampleBackgroundMotion(u: number, v: number, phase: number, aspect: number, out = new Float64Array(4)) {
  const angle = (phase * ANGULAR_SPEED + INITIAL_ANGLE) % (Math.PI * 2)
  const cosine = Math.cos(angle), sine = Math.sin(angle)
  const shear = Math.sin(phase * SHEAR_SPEED + 1.3) * SHEAR_AMPLITUDE
  let x = (u - 0.5) * Math.max(0.2, Math.min(5, aspect))
  const y = 0.5 - v
  x += shear * Math.sin(y * SHEAR_FREQUENCY) / SHEAR_FREQUENCY
  const first = (cosine * x - sine * y) * SOURCE_SCALE
  const second = (sine * x + cosine * y) * SOURCE_SCALE
  out[0] = first + 0.5; out[1] = second + 0.5
  out[2] = -second * SECONDARY_SCALE + 0.62; out[3] = first * SECONDARY_SCALE + 0.38
  return out
}

/** 小纹理的镜像延拓允许色块离开画面再进入，避免 CLAMP 造成整条边缘冻结。 */
export function mirrorBackgroundCoordinate(value: number) {
  return 1 - Math.abs(((value % 2) + 2) % 2 - 1)
}

type ArtworkGain = readonly [number, number]
const DEFAULT_ARTWORK_GAIN: ArtworkGain = [0.25, 0.5]
const gainCache = new WeakMap<ArtworkField, Map<number, ArtworkGain>>()
/** 换图/宽高比分档改变时分别校正 L 与 ab；每个相位独立测空间方差，不逐帧归一。 */
export function backgroundArtworkGains(field: ArtworkField | undefined, aspect: number): ArtworkGain {
  if (!field || !Number.isFinite(field.targetLStd)) return DEFAULT_ARTWORK_GAIN
  const bucket = Math.round(Math.max(0.2, Math.min(5, aspect)) * 20)
  let gains = gainCache.get(field)
  if (!gains) { gains = new Map(); gainCache.set(field, gains) }
  const cached = gains.get(bucket)
  if (cached) return cached
  const coordinates = new Float64Array(4)
  const first = new Float64Array(3), second = new Float64Array(3)
  let lightnessStd = 0, colorStd = 0
  for (let phase = 0; phase < 360; phase += 45) {
    const sums = [0, 0, 0], squares = [0, 0, 0]
    for (let y = 0; y < 12; y += 1) for (let x = 0; x < 16; x += 1) {
      sampleBackgroundMotion((x + 0.5) / 16, (y + 0.5) / 12, phase, bucket / 20, coordinates)
      sampleArtworkLab(field, mirrorBackgroundCoordinate(coordinates[0]), mirrorBackgroundCoordinate(coordinates[1]), first)
      sampleArtworkLab(field, mirrorBackgroundCoordinate(coordinates[2]), mirrorBackgroundCoordinate(coordinates[3]), second)
      for (let channel = 0; channel < 3; channel += 1) {
        const value = first[channel] * (1 - SECONDARY_WEIGHT) + second[channel] * SECONDARY_WEIGHT
        sums[channel] += value; squares[channel] += value * value
      }
    }
    const variance = squares.map((sum, channel) => Math.max(0, sum / 192 - (sums[channel] / 192) ** 2))
    lightnessStd += Math.sqrt(variance[0]) / 8
    colorStd += Math.sqrt(variance[1] + variance[2]) / 8
  }
  const luminanceGain = lightnessStd > 1e-5 ? Math.max(0.08, Math.min(1.2, field.targetLStd! / lightnessStd)) : 0.25
  const chromaGain = colorStd > 1e-5 && Number.isFinite(field.targetABStd)
    ? Math.max(0.08, Math.min(1.8, field.targetABStd! / (colorStd * 0.9))) : 0.5
  const result: ArtworkGain = [luminanceGain, chromaGain]
  // 每个来源仅留最近四个宽高比分档，WeakMap 不延长小场景的生命周期。
  if (gains.size >= 4) gains.delete(gains.keys().next().value!)
  gains.set(bucket, result)
  return result
}

export const AMBIENT_VERTEX_SHADER = `
attribute vec2 a_position;
uniform vec2 u_resolution;
uniform vec2 u_motion_phase;
varying vec2 v_uv;
varying vec4 v_artwork_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  float aspect = clamp(u_resolution.x / max(u_resolution.y, 1.0), 0.2, 5.0);
  vec2 point = vec2((v_uv.x - 0.5) * aspect, 0.5 - v_uv.y);
  float angle = u_motion_phase.x;
  float shear = sin(u_motion_phase.y) * ${SHEAR_AMPLITUDE};
  point.x += shear * sin(point.y * ${SHEAR_FREQUENCY}) / ${SHEAR_FREQUENCY};
  float c = cos(angle), s = sin(angle);
  vec2 rotated = vec2(c * point.x - s * point.y, s * point.x + c * point.y) * ${SOURCE_SCALE};
  v_artwork_uv = vec4(rotated + 0.5, vec2(-rotated.y, rotated.x) * ${SECONDARY_SCALE} + vec2(0.62, 0.38));
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`