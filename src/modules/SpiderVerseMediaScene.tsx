import { type CSSProperties, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import type { SpiderVerseSceneMedia } from './spiderVerseRenderConfig'

type SpiderVerseMediaSceneProps = {
  /** 素材缺失或加载失败时顶上的矢量分镜，保证任何配置下画面都不会开天窗。 */
  fallback: ReactNode
  media: SpiderVerseSceneMedia
  sceneId: string
  /** 展台等长停留场合关掉淡出，避免成片刚出来就透明。 */
  sustained?: boolean
  /** 展台暂停或页面隐藏时同时暂停视频，而不仅仅暂停 CSS 镜头。 */
  playing?: boolean
  /** 减弱动态时仅请求静帧，避免 GIF/视频继续在背景播放。 */
  motion?: boolean
}

/**
 * 共用的图片、视频和等分图集场景。加载完成才启动镜头动画，避免慢网首帧空白；
 * 加载状态绑定素材地址，切换素材后可从上一张的失败状态恢复。
 */
export function SpiderVerseMediaScene({ fallback, media, sceneId, sustained = false, playing = true, motion = true }: SpiderVerseMediaSceneProps) {
  const videoSource = motion ? media.video : ''
  const imageSource = !motion && media.video ? media.poster || media.image : media.image
  const source = videoSource || imageSource
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [loaded, setLoaded] = useState({ source: '', ready: false, failed: false, ratio: 1 })
  const ready = loaded.source === source && loaded.ready
  const attachVideo = useCallback((video: HTMLVideoElement | null) => {
    videoRef.current = video
    // 缓存中的视频可能在 React 挂载监听前就已解码，不能只依赖一次 loadeddata。
    if (video && video.readyState >= 2 && video.currentSrc === video.src) {
      setLoaded({ source, ready: true, failed: false, ratio: 1 })
    }
  }, [source])
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    if (playing) void video.play().catch(() => { /* 自动播放被浏览器阻止时保留可读静帧。 */ })
    else video.pause()
    return () => video.pause()
  }, [playing, source])
  if (!source || (loaded.source === source && loaded.failed)) return <>{fallback}</>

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
      <span className={sustained ? 'spider-verse-media-scene is-sustained' : 'spider-verse-media-scene'} data-media-scene={sceneId} data-ready={ready} data-atlas={Boolean(atlas)} data-video={Boolean(videoSource)} data-object-fit={media.fit} style={style}>
        <span className="spider-verse-media-camera">
          <span className={atlas ? 'spider-verse-media-crop' : 'spider-verse-media-content'}>
            {videoSource
              ? (
                <video
                  autoPlay={playing}
                  className="spider-verse-media-frame"
                  data-object-fit={media.fit}
                  disablePictureInPicture
                  loop
                  muted
                  onCanPlay={() => setLoaded({ source, ready: true, failed: false, ratio: 1 })}
                  onError={fail}
                  onLoadedData={() => setLoaded({ source, ready: true, failed: false, ratio: 1 })}
                  playsInline
                  poster={media.poster || undefined}
                  preload="auto"
                  ref={attachVideo}
                  src={videoSource}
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
                    setLoaded({ source, ready: true, failed: false, ratio: naturalWidth > 0 && naturalHeight > 0 ? naturalWidth / naturalHeight : 1 })
                  }}
                  src={imageSource}
                  style={atlasStyle}
                />
              )}
          </span>
        </span>
      </span>
    </>
  )
}
