import type { RgbUnit } from './backgroundScene'

export type Lab = RgbUnit
export type SourceSpace = 'srgb' | 'p3'
// D65 OKLab 与 sRGB / Display P3 转换；P3 的负线性通道在感知转换前不裁切。
// https://www.w3.org/TR/css-color-4/#color-conversion-code
const P3_TO_SRGB = [[1.2249401762805598,-0.2249401762805598,0],[-0.0420569547096882,1.0420569547096883,0],[-0.0196375545903344,-0.0786360455506319,1.0982736001409663]]
const SRGB_TO_P3 = [[0.8224619687143623,0.1775380312856377,0],[0.0331941988509618,0.9668058011490382,0],[0.0170826307211201,0.0723974406639634,0.9105199286149165]]
const clamp = (v: number, lo=0, hi=1) => Math.min(hi,Math.max(lo,v))
const decode = (v: number) => v<=.04045?v/12.92:((v+.055)/1.055)**2.4
const encode = (v: number) => v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055
const multiply = (m: number[][], c: Lab): Lab => m.map(row=>row[0]*c[0]+row[1]*c[1]+row[2]*c[2]) as Lab
export function rgbToLab(encoded: Lab, space: SourceSpace='srgb'): Lab {
  let linear=encoded.map(decode) as Lab
  // Wide-gamut coordinates remain signed until after perceptual conversion.
  if(space==='p3') linear=multiply(P3_TO_SRGB,linear)
  const [r,g,b]=linear
  const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b)
  const m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b)
  const s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b)
  return [.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s]
}
export function labToLinear([L,a,b]: Lab, space: SourceSpace='srgb'): Lab {
  const l=(L+.3963377774*a+.2158037573*b)**3,m=(L-.1055613458*a-.0638541728*b)**3,s=(L-.0894841775*a-1.291485548*b)**3
  const color: Lab=[4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s]
  return space==='p3'?multiply(SRGB_TO_P3,color):color
}
/** 固定明度与色相压缩色度，供静态回退使用；不进入逐帧绘制。 */
export function fitGamut(color: Lab, target: SourceSpace='srgb'): Lab {
  const inside=(scale: number)=>labToLinear([color[0],color[1]*scale,color[2]*scale],target).every(v=>v>=-1e-6&&v<=1+1e-6)
  if(inside(1))return color
  let low=0,high=1
  for(let i=0;i<10;i++){const mid=(low+high)/2;if(inside(mid))low=mid;else high=mid}
  return [color[0],color[1]*low,color[2]*low]
}
export function labToRgb(color: Lab, target: SourceSpace='srgb'): Lab {return labToLinear(fitGamut(color,target),target).map(v=>encode(clamp(v))) as Lab}
export function packLab(color: Lab): Lab {return [clamp(color[0]),clamp(color[1]/.8+128/255),clamp(color[2]/.8+128/255)]}
export function unpackLab(color: Lab): Lab {return [color[0],(color[1]-128/255)*.8,(color[2]-128/255)*.8]}