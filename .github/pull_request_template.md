## UI Governance

- 影响页面：
- 使用的 Native primitives：
- 视觉验收：
- 移动端：
- 深色模式：
- 弹层 a11y：

## Checklist

- [ ] 未新增裸 `button` / `input` / `select` / `textarea`
- [ ] 未新增业务硬编码颜色、圆角、高度、阴影
- [ ] 未新增非 `apple-*` 的系统 UI 样式来源
- [ ] 未让 `App.tsx` / 后端大文件继续承接可抽离的新业务逻辑
- [ ] 已运行 `npm run check:structure`
- [ ] 已运行 `npm run check:backend-parity`
- [ ] 已运行 `npm run check:ui-system`
- [ ] 已运行 `npm run check:visual-acceptance`
- [ ] 涉及 UI 时已运行 `npm run test:native-visual`
