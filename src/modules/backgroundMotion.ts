import { sampleArtworkLab, type ArtworkField } from './backgroundArtworkField'

// 相继执行水平/垂直行波剪切，两个子映射均面积保持；引擎积分时间使调速不改变当前相位。
const INITIAL_ANGLE = Math.PI / 4
const ANGULAR_SPEED = 0.019
const SHEAR_SPEED = 0.028
const SHEAR_AMPLITUDE = 0.55
const SHEAR_FREQUENCY = 4.6
const SOURCE_SCALE = 0.78
const SECONDARY_SCALE = 0.88
const SECONDARY_WEIGHT = 0.24
// 固定网格覆盖 aspect≤5 的行波曲率，保留 UV 编码误差后的 .00045 精度；只初始化上传一次。
export const BACKGROUND_MESH_COLUMNS = 192
export const BACKGROUND_MESH_ROWS = 64

export function createBackgroundMesh(columns = BACKGROUND_MESH_COLUMNS, rows = BACKGROUND_MESH_ROWS) {
  const width = Math.max(1, Math.min(BACKGROUND_MESH_COLUMNS, Math.floor(Number.isFinite(columns) ? columns : BACKGROUND_MESH_COLUMNS)))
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
  const shear = (phase * SHEAR_SPEED + 1.3) % (Math.PI * 2)
  return sampleMotionCoordinates(u, v, cosine, sine, shear, aspect, out)
}

function sampleMotionCoordinates(u: number, v: number, cosine: number, sine: number, shear: number, aspect: number, out: Float64Array) {
  let x = (u - 0.5) * Math.max(0.2, Math.min(5, aspect))
  let y = 0.5 - v
  x += SHEAR_AMPLITUDE * Math.sin(y * SHEAR_FREQUENCY + shear) / SHEAR_FREQUENCY
  y += SHEAR_AMPLITUDE * Math.sin(x * SHEAR_FREQUENCY - shear) / SHEAR_FREQUENCY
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
export type ArtworkProfile = { gain: ArtworkGain; offset: readonly [number, number, number] }
const DEFAULT_ARTWORK_PROFILE: ArtworkProfile = { gain: [0.25, 0.5], offset: [0, 0, 0] }
const profileCache = new WeakMap<ArtworkField, Map<number, ArtworkProfile>>()
/** 相邻比例节点间插值，缩放时连续校正幅度与相位池中心，不按每个像素重复积分。 */
export function backgroundArtworkProfile(field: ArtworkField | undefined, aspect: number): ArtworkProfile {
  if (!field || !Number.isFinite(field.targetLStd)) return DEFAULT_ARTWORK_PROFILE
  const position = Math.max(0.2, Math.min(5, aspect)) * 20
  const lower = Math.floor(position), upper = Math.ceil(position)
  const first = artworkProfileAt(field, lower)
  if (lower === upper) return first
  const second = artworkProfileAt(field, upper), amount = position - lower
  return {
    gain: [first.gain[0] * (1 - amount) + second.gain[0] * amount, first.gain[1] * (1 - amount) + second.gain[1] * amount],
    offset: [0, 1, 2].map((channel) => first.offset[channel] * (1 - amount) + second.offset[channel] * amount) as [number, number, number],
  }
}

function artworkProfileAt(field: ArtworkField, bucket: number): ArtworkProfile {
  let profiles = profileCache.get(field)
  if (!profiles) { profiles = new Map(); profileCache.set(field, profiles) }
  const cached = profiles.get(bucket)
  if (cached) return cached
  const coordinates = new Float64Array(4)
  const first = new Float64Array(3), second = new Float64Array(3)
  let lightnessStd = 0, colorStd = 0
  const pooledMean = [0, 0, 0]
  // 24 点 rank-1 格点覆盖旋转/行波相位，避免只对剪切振幅积分而遗漏平移形变。
  const phaseCount = 24
  for (let phase = 0; phase < phaseCount; phase += 1) {
    const angle = INITIAL_ANGLE + (phase + 0.5) * Math.PI * 2 / phaseCount
    const cosine = Math.cos(angle), sine = Math.sin(angle)
    const shear = 1.3 + ((phase * 7) % phaseCount + 0.5) * Math.PI * 2 / phaseCount
    const sums = [0, 0, 0], squares = [0, 0, 0]
    for (let y = 0; y < 12; y += 1) for (let x = 0; x < 16; x += 1) {
      sampleMotionCoordinates((x + 0.5) / 16, (y + 0.5) / 12, cosine, sine, shear, bucket / 20, coordinates)
      sampleArtworkLab(field, mirrorBackgroundCoordinate(coordinates[0]), mirrorBackgroundCoordinate(coordinates[1]), first)
      sampleArtworkLab(field, mirrorBackgroundCoordinate(coordinates[2]), mirrorBackgroundCoordinate(coordinates[3]), second)
      for (let channel = 0; channel < 3; channel += 1) {
        const value = first[channel] * (1 - SECONDARY_WEIGHT) + second[channel] * SECONDARY_WEIGHT
        sums[channel] += value; squares[channel] += value * value
      }
    }
    // 延拓与视窗不保原图均值；复用已有 sums，避免 gain 再给锚点叠加 DC 偏移。
    for (let channel = 0; channel < 3; channel += 1) pooledMean[channel] += sums[channel] / (192 * phaseCount)
    const variance = squares.map((sum, channel) => Math.max(0, sum / 192 - (sums[channel] / 192) ** 2))
    lightnessStd += Math.sqrt(variance[0]) / phaseCount
    colorStd += Math.sqrt(variance[1] + variance[2]) / phaseCount
  }
  const luminanceGain = lightnessStd > 1e-5 ? Math.max(0.08, Math.min(1.2, field.targetLStd! / lightnessStd)) : 0.25
  const chromaGain = colorStd > 1e-5 && Number.isFinite(field.targetABStd)
    ? Math.max(0.08, Math.min(1.8, field.targetABStd! / (colorStd * 0.9))) : 0.5
  const average = field.palette?.average
  const result: ArtworkProfile = {
    gain: [luminanceGain, chromaGain],
    offset: average ? [pooledMean[0] - average[0], pooledMean[1] - average[1], pooledMean[2] - average[2]] : [0, 0, 0],
  }
  // 每个来源仅留最近四个宽高比分档，WeakMap 不延长小场景的生命周期。
  if (profiles.size >= 4) profiles.delete(profiles.keys().next().value!)
  profiles.set(bucket, result)
  return result
}

/** 兼容只需要幅度的调用方；与完整 profile 共享同一次有界分析和缓存。 */
export function backgroundArtworkGains(field: ArtworkField | undefined, aspect: number): ArtworkGain {
  return backgroundArtworkProfile(field, aspect).gain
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
  float phase = u_motion_phase.y;
  point.x += ${SHEAR_AMPLITUDE} * sin(point.y * ${SHEAR_FREQUENCY} + phase) / ${SHEAR_FREQUENCY};
  point.y += ${SHEAR_AMPLITUDE} * sin(point.x * ${SHEAR_FREQUENCY} - phase) / ${SHEAR_FREQUENCY};
  float c = cos(angle), s = sin(angle);
  vec2 rotated = vec2(c * point.x - s * point.y, s * point.x + c * point.y) * ${SOURCE_SCALE};
  v_artwork_uv = vec4(rotated + 0.5, vec2(-rotated.y, rotated.x) * ${SECONDARY_SCALE} + vec2(0.62, 0.38));
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`