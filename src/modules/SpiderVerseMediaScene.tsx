import { type CSSProperties, type ReactNode, useState } from 'react'
import type { SpiderVerseSceneMedia } from './spiderVerseRenderConfig'

type SpiderVerseMediaSceneProps = {
  /** 素材缺失或加载失败时顶上的矢量分镜，保证任何配置下画面都不会开天窗。 */
  fallback: ReactNode
  media: SpiderVerseSceneMedia
  sceneId: string
  /** 展台等长停留场合关掉淡出，避免成片刚出来就透明。 */
  sustained?: boolean
}

/**
 * 外部素材场景。产品本身不内置任何影视资源，使用方可以按场景挂接自有的实拍
 * 或预渲染片段；地址在配置层已做过协议白名单校验。
 */
export function SpiderVerseMediaScene({ fallback, media, sceneId, sustained = false }: SpiderVerseMediaSceneProps) {
  const [failed, setFailed] = useState(false)
  if (failed) return <>{fallback}</>

  const style = { '--spider-media-opacity': `${media.opacity}` } as CSSProperties
  return (
    <span className={sustained ? 'spider-verse-media-scene is-sustained' : 'spider-verse-media-scene'} data-media-scene={sceneId} style={style}>
      {media.video
        ? (
          <video
            autoPlay
            className="spider-verse-media-frame"
            data-object-fit={media.fit}
            disablePictureInPicture
            loop
            muted
            onError={() => setFailed(true)}
            playsInline
            poster={media.poster || undefined}
            preload="auto"
            src={media.video}
          />
        )
        : (
          <img
            alt=""
            className="spider-verse-media-frame"
            data-object-fit={media.fit}
            decoding="async"
            onError={() => setFailed(true)}
            src={media.image}
          />
        )}
    </span>
  )
}
