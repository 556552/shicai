import type { CSSProperties, HTMLAttributes } from 'react'
import closeAsset from '../assets/common/close.svg'

/** 原样复用设计矢量，以语义前景色着色；size 使用对应资产的逻辑尺寸。 */
export function NativeAssetIcon({ asset, size, className = '', ...props }: { asset: string; size: number } & Omit<HTMLAttributes<HTMLSpanElement>, 'children'>) {
  return <span {...props} aria-hidden="true" className={`native-asset-icon ${className}`} style={{ '--workspace-glyph': `url("${asset}")`, width: size, height: size } as CSSProperties} />
}

export function NativeCloseIcon() { return <NativeAssetIcon asset={closeAsset} size={18} /> }