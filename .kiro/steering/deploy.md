---
inclusion: always
---

# 生产部署前编译

- 执行 `npm run deploy:cloud` 前，先读 `DEPLOYMENT.md`，并保证工作区干净、`HEAD` 已推到 `origin/main`。
- 发布脚本默认先跑 `npm run deploy:preflight`（`npm run build`）。样式预算、Worker 外壳、产物体积、`tsc`、Vite 任一失败都必须先修好再部署。
- 禁止为了赶进度设置 `DEPLOY_PREFLIGHT=0`。上次发布曾在镜像构建阶段才失败，白打了多轮 linux/amd64 镜像。
- 预检失败时：修代码、提交并推送 `main`，再重新发布。不要用跳过开关绕过门禁。
