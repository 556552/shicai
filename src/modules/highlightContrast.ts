type Rgb = [number, number, number]

/** 自定义内容颜色与应用主题分离：按合成后的相对亮度选择黑/白字，不改变用户保存的底色。 */
export function highlightTextTone(color: string, backdrop = 'rgb(255, 255, 255)'): 'dark' | 'light' | null {
  if (!/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color)) return null
  const hex = color.slice(1)
  const expanded = hex.length <= 4 ? [...hex].map((digit) => digit + digit).join('') : hex
  const channels = expanded.match(/.{2}/g)!.map((channel) => Number.parseInt(channel, 16))
  const alpha = (channels[3] ?? 255) / 255
  // 浏览器把已解析的 sRGB token 序列化为 rgb()/rgba()；阅读面本身为不透明 surface。
  const backdropChannels = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(backdrop)
  const base: Rgb = backdropChannels
    ? [Number(backdropChannels[1]), Number(backdropChannels[2]), Number(backdropChannels[3])]
    : [255, 255, 255]
  const linear = base.map((channel, index) => {
    const value = (channels[index] * alpha + channel * (1 - alpha)) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? 'dark' : 'light'
}