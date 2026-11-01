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
 * 共用的图片、视频和等分图集场景。加载完成才启动镜头动画，避免慢网首帧空白；
 * 加载状态绑定素材地址，切换素材后可从上一张的失败状态恢复。
 */
export function SpiderVerseMediaScene({ fallback, media, sceneId, sustained = false }: SpiderVerseMediaSceneProps) {
  const source = media.video || media.image
  const [loaded, setLoaded] = useState({ source: '', ready: false, failed: false, ratio: 1 })
  const ready = loaded.source === source && loaded.ready
  if (loaded.source === source && loaded.failed) return <>{fallback}</>

  const atlas = media.video ? undefined : media.atlas
  const style = {
    '--spider-media-opacity': `${media.opacity}`,
    '--spider-media-ratio': loaded.ratio * (atlas ? atlas.rows / atlas.columns : 1),
  } as CSSProperties
  const atlasStyle: CSSProperties | undefined = atlas ? {
    width: `${atlas.columns * 100}%`, height: `${atlas.rows * 100}%`,
    left: `${-(atlas.index % atlas.columns) * 100}%`, top: `${-Math.floor(atlas.index / atlas.columns) * 100}%`,
  } : undefined
  const fail = () => setLoaded({ source, ready: false, failed: true, ratio: 1 })
  return (
    <>
      {ready ? null : fallback}
      <span className={sustained ? 'spider-verse-media-scene is-sustained' : 'spider-verse-media-scene'} data-media-scene={sceneId} data-ready={ready} data-atlas={Boolean(atlas)} data-object-fit={media.fit} style={style}>
        <span className="spider-verse-media-camera">
          <span className={atlas ? 'spider-verse-media-crop' : 'spider-verse-media-content'}>
            {media.video
              ? (
                <video
                  autoPlay
                  className="spider-verse-media-frame"
                  data-object-fit={media.fit}
                  disablePictureInPicture
                  loop
                  muted
                  onError={fail}
                  onLoadedData={() => setLoaded({ source, ready: true, failed: false, ratio: 1 })}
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
                  onError={fail}
                  onLoad={(event) => {
                    const { naturalWidth, naturalHeight } = event.currentTarget
                    setLoaded({ source, ready: true, failed: false, ratio: naturalWidth / naturalHeight })
                  }}
                  src={media.image}
                  style={atlasStyle}
                />
              )}
          </span>
        </span>
      </span>
    </>
  )
}
