import { describe, expect, it } from 'vitest'
import { artworkFieldFromPixels, measureArtworkField, sampleArtworkLab, type ArtworkField } from './backgroundArtworkField'
import { BACKGROUND_MESH_COLUMNS, BACKGROUND_MESH_ROWS, backgroundArtworkGains, backgroundArtworkProfile, backgroundMotionPhases, createBackgroundMesh, mirrorBackgroundCoordinate, sampleBackgroundMotion } from './backgroundMotion'

function pattern(color: (x: number, y: number) => number[]) {
  const data = new Uint8Array(64 * 64 * 4)
  for (let y = 0; y < 64; y += 1) for (let x = 0; x < 64; x += 1) data.set([...color(x, y), 255], (y * 64 + x) * 4)
  return artworkFieldFromPixels(data, 64, 64)!
}

// 从映射的空间、时间导数独立恢复屏幕输运，检查方向而不是只检查像素是否变化。
function verticalVelocity(u: number, v: number, phase: number, aspect: number) {
  const h = 1e-5
  const sample = (x: number, y: number, t: number) => sampleBackgroundMotion(x, 1 - y, t, aspect)
  const p = sample(u, v, phase), x = sample(u + h, v, phase), y = sample(u, v + h, phase), t = sample(u, v, phase + h)
  const a = (x[0] - p[0]) / h, b = (y[0] - p[0]) / h
  const c = (x[1] - p[1]) / h, d = (y[1] - p[1]) / h
  return -(-c * (t[0] - p[0]) / h + a * (t[1] - p[1]) / h) / (a * d - b * c)
}

describe('background material transport', () => {
  it('covers the viewport once with consistent triangle winding and no holes', () => {
    const vertices = createBackgroundMesh()
    let area = 0, triangles = 0
    for (let i = 2; i < vertices.length / 2; i += 1) {
      const a = (i - 2) * 2, b = (i - 1) * 2, c = i * 2
      const signed = ((vertices[b] - vertices[a]) * (vertices[c + 1] - vertices[a + 1])
        - (vertices[b + 1] - vertices[a + 1]) * (vertices[c] - vertices[a])) * (i % 2 ? -1 : 1)
      if (Math.abs(signed) < 1e-8) continue
      expect(signed).toBeLessThan(0)
      area += Math.abs(signed) / 2; triangles += 1
    }
    expect(area).toBeCloseTo(4, 6)
    expect(triangles).toBe(BACKGROUND_MESH_COLUMNS * BACKGROUND_MESH_ROWS * 2)
    expect(vertices.byteLength).toBeLessThanOrEqual(200_000)
    expect(createBackgroundMesh(10_000, 10_000).byteLength).toBe(vertices.byteLength)
    for (const input of [Number.NaN, Infinity, -2]) expect(createBackgroundMesh(input, input).length).toBeGreaterThan(0)
  })

  it.each([0.2, 0.4, 1, 1.633, 4, 5])('keeps the geometric area and orientation at aspect %s throughout a long timeline', (aspect) => {
    const h = 1e-5
    for (const phase of [0, 10, 90, 240, 800, 86_400]) for (const u of [0.02, 0.2, 0.5, 0.8, 0.98]) for (const v of [0.02, 0.25, 0.7, 0.98]) {
      // 中央差分消去单边差分的一阶曲率误差，面积约束仍保持原精度。
      const left = sampleBackgroundMotion(u - h, 1 - v, phase, aspect)
      const right = sampleBackgroundMotion(u + h, 1 - v, phase, aspect)
      const bottom = sampleBackgroundMotion(u, 1 - v + h, phase, aspect)
      const top = sampleBackgroundMotion(u, 1 - v - h, phase, aspect)
      const determinant = ((right[0] - left[0]) * (top[1] - bottom[1]) - (right[1] - left[1]) * (top[0] - bottom[0])) / (4 * h * h)
      expect(determinant).toBeCloseTo(0.78 ** 2 * aspect, 5)
    }
  })

  it('keeps opposite longitudinal transport while the local velocity gradient evolves', () => {
    const gradients: number[] = []
    for (let phase = 0; phase <= 720; phase += 20) {
      const left = verticalVelocity(0.25, 0.5, phase, 1.633)
      const right = verticalVelocity(0.75, 0.5, phase, 1.633)
      expect(left).toBeGreaterThan(0)
      expect(right).toBeLessThan(0)
      gradients.push((right - left) / (0.5 * 1.633))
    }
    // 旧单向剪切的纵向速度梯度恒为 −.019；新形变必须随时间变化，而不是只旋转固定场。
    expect(Math.max(...gradients) - Math.min(...gradients)).toBeGreaterThan(0.004)
  })

  it('inverts both unmirrored shears without a fold or accumulated integration error', () => {
    for (const aspect of [0.2, 0.65, 1.65, 3, 5]) for (const phase of [0, 17, 90, 720, 30 * 86_400]) {
      const angle = (phase * 0.019 + Math.PI / 4) % (Math.PI * 2), clock = (phase * 0.028 + 1.3) % (Math.PI * 2)
      for (const u of [0.02, 0.3, 0.78, 0.98]) for (const v of [0.02, 0.4, 0.98]) {
        const projected = sampleBackgroundMotion(u, v, phase, aspect)
        const first = (projected[0] - 0.5) / 0.78, second = (projected[1] - 0.5) / 0.78
        let x = Math.cos(angle) * first + Math.sin(angle) * second
        // 旋转、纵剪切、横剪切按相反次序逐项撤销；不把镜像延拓误称为全域可逆。
        const y = -Math.sin(angle) * first + Math.cos(angle) * second - 0.55 * Math.sin(4.6 * x - clock) / 4.6
        x -= 0.55 * Math.sin(4.6 * y + clock) / 4.6
        expect(x / aspect + 0.5).toBeCloseTo(u, 10)
        expect(0.5 - y).toBeCloseTo(v, 10)
      }
    }
  })

  it('retains frame-sized angular increments after a month and keeps wrap boundaries continuous', () => {
    const phase = 30 * 24 * 3600
    const first = backgroundMotionPhases(phase), next = backgroundMotionPhases(phase + 1 / 30)
    const delta = Math.atan2(Math.sin(next[0] - first[0]), Math.cos(next[0] - first[0]))
    expect(delta).toBeGreaterThan(0.0005)
    expect(delta).toBeLessThan(0.0008)
    const wrap = (2 * Math.PI - Math.PI / 4) / 0.019
    const left = backgroundMotionPhases(wrap - 1e-4), right = backgroundMotionPhases(wrap + 1e-4)
    expect(Math.abs(Math.sin(left[0]) - Math.sin(right[0]))).toBeLessThan(1e-5)
    expect(Math.abs(Math.cos(left[0]) - Math.cos(right[0]))).toBeLessThan(1e-5)
  })
})

// 独立密集积分；不调用待测运动/分析函数，也不使用短时间采样近似联合相位。
function referenceProfile(field: ArtworkField, aspect: number) {
  const first = new Float64Array(3), second = new Float64Array(3)
  const mean = [0, 0, 0]
  let lightnessStd = 0, chromaStd = 0
  const angleCount = 48, shearCount = 16, count = angleCount * shearCount
  for (let row = 0; row < shearCount; row += 1) for (let angleIndex = 0; angleIndex < angleCount; angleIndex += 1) {
    const angle = (angleIndex + 0.5) * Math.PI * 2 / angleCount
    const cosine = Math.cos(angle), sine = Math.sin(angle)
    const shear = 1.3 + (row + 0.5) * Math.PI * 2 / shearCount
    const sums = [0, 0, 0], squares = [0, 0, 0]
    for (let y = 0; y < 12; y += 1) for (let x = 0; x < 16; x += 1) {
      let py = 0.5 - (y + 0.5) / 12
      const px = ((x + 0.5) / 16 - 0.5) * aspect + 0.55 * Math.sin(py * 4.6 + shear) / 4.6
      py += 0.55 * Math.sin(px * 4.6 - shear) / 4.6
      const u = (cosine * px - sine * py) * 0.78, v = (sine * px + cosine * py) * 0.78
      sampleArtworkLab(field, mirrorBackgroundCoordinate(u + 0.5), mirrorBackgroundCoordinate(v + 0.5), first)
      sampleArtworkLab(field, mirrorBackgroundCoordinate(-v * 0.88 + 0.62), mirrorBackgroundCoordinate(u * 0.88 + 0.38), second)
      for (let channel = 0; channel < 3; channel += 1) {
        const value = first[channel] * 0.76 + second[channel] * 0.24
        sums[channel] += value; squares[channel] += value * value
      }
    }
    for (let channel = 0; channel < 3; channel += 1) mean[channel] += sums[channel] / (192 * count)
    const variance = squares.map((square, channel) => Math.max(0, square / 192 - (sums[channel] / 192) ** 2))
    lightnessStd += Math.sqrt(variance[0]) / count
    chromaStd += Math.sqrt(variance[1] + variance[2]) / count
  }
  return { mean, lightnessStd, chromaStd }
}

describe('source-adaptive spatial color', () => {
  it('retains coherent regions while rejecting high-frequency artwork with the same histogram', () => {
    const broad = pattern((x) => x < 32 ? [0, 0, 0] : [255, 255, 255])
    const fine = pattern((x, y) => (x + y) % 2 ? [0, 0, 0] : [255, 255, 255])
    expect(broad.statistics!.rawLStd).toBeCloseTo(fine.statistics!.rawLStd, 6)
    expect(broad.targetLStd!).toBeGreaterThan(fine.targetLStd! * 10)
    expect(broad.targetLStd!).toBeGreaterThan(0.08)
    expect(fine.targetLStd!).toBeLessThan(0.01)
  })

  it('keeps every grayscale source neutral without injecting a chromatic spatial profile', () => {
    const field = pattern((x) => [x * 4, x * 4, x * 4])
    expect(field.targetABStd).toBe(0)
    const result = new Float64Array(3)
    for (const u of [0, 0.1, 0.5, 0.9, 1]) {
      expect(sampleArtworkLab(field, u, 0.25, result)).toBe(result)
      expect(result[1]).toBe(0); expect(result[2]).toBe(0)
    }
    expect(backgroundArtworkGains(field, 1.6).every(Number.isFinite)).toBe(true)
  })

  it('measures source variance in space rather than mistaking a drifting mean for spatial contrast', () => {
    const pixels = new Uint8Array(16 * 16 * 4)
    for (let y = 0; y < 16; y += 1) for (let x = 0; x < 16; x += 1) pixels.set([x * 17, 128, 128, 255], (y * 16 + x) * 4)
    const field: ArtworkField = { pixels, size: 16, colorSpace: 'srgb' }
    const measured = measureArtworkField(field, undefined, 16, 16)
    expect(measured.meanL).toBeCloseTo(0.5, 7)
    expect(measured.varianceL).toBeCloseTo(17 / 180, 7)
    expect(measureArtworkField(field, () => 0.3).lStd).toBeCloseTo(0, 7)
    expect(measureArtworkField(field, () => 0.8).lStd).toBeCloseTo(0, 7)
  })

  it.each([0.65, 1.65, 3])('integrates the long-term source mean and spatial contrast at aspect %s', (aspect) => {
    const field = pattern((x, y) => x < 23 && y < 39 ? [230, 180, 140] : [20, 65, 110])
    const reference = referenceProfile(field, aspect)
    const profile = backgroundArtworkProfile(field, aspect)
    profile.offset.forEach((value, channel) => {
      expect(Math.abs(value + field.palette!.average[channel] - reference.mean[channel])).toBeLessThan(0.0015)
    })
    expect(Math.abs(field.targetLStd! / profile.gain[0] / reference.lightnessStd - 1)).toBeLessThan(0.02)
    expect(Math.abs(field.targetABStd! / (profile.gain[1] * 0.9) / reference.chromaStd - 1)).toBeLessThan(0.02)
  })

  it('interpolates neighboring cached profiles without a color jump at aspect boundaries', () => {
    const field = pattern((x, y) => x < 23 && y < 39 ? [230, 180, 140] : [20, 65, 110])
    const left = backgroundArtworkProfile(field, 1.6)
    const right = backgroundArtworkProfile(field, 1.65)
    const middle = backgroundArtworkProfile(field, 1.625)
    middle.gain.forEach((value, channel) => expect(value).toBeCloseTo((left.gain[channel] + right.gain[channel]) / 2, 12))
    middle.offset.forEach((value, channel) => expect(value).toBeCloseTo((left.offset[channel] + right.offset[channel]) / 2, 12))
    // 包含旧取整边界与新节点边界，微小 resize 不应触发整个统计档位的跳变。
    for (const aspect of [0.65, 0.675, 0.825, 1.625, 2.075, 4.975]) {
      const before = backgroundArtworkProfile(field, aspect - 1e-6)
      const after = backgroundArtworkProfile(field, aspect + 1e-6)
      after.gain.forEach((value, channel) => expect(Math.abs(value / before.gain[channel] - 1)).toBeLessThan(0.0001))
      after.offset.forEach((value, channel) => expect(Math.abs(value - before.offset[channel])).toBeLessThan(1e-6))
    }
  })

  it('reuses the bounded profile cache without coloring neutral sources', () => {
    const field = pattern((x) => [x * 4, x * 4, x * 4])
    const profile = backgroundArtworkProfile(field, 1.6)
    expect(profile.offset[1]).toBeCloseTo(0, 6); expect(profile.offset[2]).toBeCloseTo(0, 6)
    expect(profile.offset.every(Number.isFinite)).toBe(true)
    expect(backgroundArtworkProfile(field, 1.6)).toBe(profile)
    expect(backgroundArtworkGains(field, 1.6)).toBe(profile.gain)
    for (const aspect of [1.7, 1.8, 1.9, 2]) backgroundArtworkProfile(field, aspect)
    expect(backgroundArtworkProfile(field, 1.6)).not.toBe(profile)
    expect(backgroundArtworkProfile(undefined, 1.6).offset).toEqual([0, 0, 0])
  })

  it('extends arbitrary edge colors continuously through mirror seams', () => {
    const field = pattern((x, y) => [x * 4, y * 4, (x + y) * 2])
    const first = new Float64Array(3), second = new Float64Array(3)
    for (const seam of [-2, -1, 0, 1, 2, 3]) {
      sampleArtworkLab(field, mirrorBackgroundCoordinate(seam - 1e-6), 0.37, first)
      sampleArtworkLab(field, mirrorBackgroundCoordinate(seam + 1e-6), 0.37, second)
      first.forEach((value, channel) => expect(value).toBeCloseTo(second[channel], 7))
    }
  })
})