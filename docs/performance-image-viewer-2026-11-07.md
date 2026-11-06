# 全屏图片预览性能复查（2026-11-07）

本轮仅优化 Web 图片查看器的平移渲染热路径。基线为 `bf99e129` 的查看器实现；不修改图片资源协议、加载/失败回退、缩放平移或素材跳转算法。

## 已确认的重复工作

- `imageResultJumpIndex` 在查看器顶层按两个方向执行。平移只更新 `offset`，仍会扫描素材段并查找目标素材的第一张图。
- 缩略图索引窗口原已有限额，但平移会重新创建窗口内的按钮/图片。浏览器计数确认每次平移仍读取全部窗口缩略图，窗口有界不能避免重复渲染。
- 本轮没有证据证明图片完整解码、网络预加载或失败缓存是主要瓶颈，保留原资源策略，不增加队列、整图预索引或全局缓存。

## 实现

- 使用 `useMemo([viewer.images, viewer.index])` 复用前后素材跳转索引。扫描函数本身保持原样，缓存仅保留当前两个结果，不随图集规模增长。
- 将有界缩略图条移入 `memo` 组件。现有 `moveTo` 回调在本地平移期间保持稳定；图集/索引/回调改变时仍更新按钮、选中态和缩略图。
- 保留原有缩略图窗口、素材边界间隔及选中项滚动逻辑；图片主体继续逐次响应平移，不合并或丢弃输入。

## 同环境 A/B

环境：Apple M4、macOS arm64、Node 22.20.0、Chromium 149.0.7827.55，Vite 开发服务与 React 开发 Profiler。样本为 20,000 张图片，同一素材，当前位于索引 10,000；每次平移跨一个动画帧，共 24 次。

| 指标 | 改造前 | 改造后 |
| --- | ---: | ---: |
| 平移期间数组数字索引读取 | 482,064 | 24 |
| 平移期间缩略图源读取 | 360 | 0 |
| React 提交次数 | 24 | 24 |
| 普通数组累计 React 渲染耗时，3次中位数 | 25.70 ms | 9.70 ms |

普通数组的三次样本为改造前 `25.80 / 25.70 / 23.80 ms`、改造后 `9.70 / 9.70 / 8.50 ms`，中位数下降约 62.3%。读取计数使用数组 Proxy 与缩略图属性 getter；耗时使用无代理、无 getter 的普通数组，避免把检测开销算作产品收益。

这是本机开发环境的组件累计渲染测量；生产 FPS、网络耗时、图片解码和低端手机收益需要各自测量。没有放宽性能预算，也未进行完整生产构建或部署。

## 验证与复现

```sh
node scripts/run-playwright.mjs E2E_DEV_SERVER=1 -- --project=chromium tests/e2e/image-viewer-performance.spec.ts
node scripts/run-playwright.mjs E2E_DEV_SERVER=1 -- --project=chromium --project=webkit-mobile tests/e2e/material-detail.spec.ts -g 'image viewer keeps single-image|image viewer retries failed|image viewer fits|image viewer keeps navigation visible'
npx tsc -b --noEmit
```

性能回归先在旧实现上运行并失败于读取量预算，优化后通过。fixture原样保留旧素材跳转函数作参照，对40个确定性起始索引、正负两个方向的80项实际按钮操作逐项比较目标与禁用状态；用例另验证平移累计位移、图片索引变化与集合替换后素材导航更新，防止缓存漏依赖；桌面与移动 WebKit 定向回归继续覆盖比例适配、缩放拖动、原图回退、失败重试与基础导航。另执行修改文件 ESLint、结构门禁、性能守护及 MySQL SQL 方言检查。
