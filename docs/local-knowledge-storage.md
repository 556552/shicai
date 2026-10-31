# 个人知识的本机保存与验证

AI 知识库和应试知识库中的个人扩展保存在当前浏览器或客户端的 IndexedDB，不会自动跨设备同步，也不在服务端完整备份中。两个工作区均提供 JSON 导入导出入口；文件类型、版本、条目内容、容量与冲突在写入前校验。导入合并新条目、跳过相同内容，遇到冲突整批拒绝，不覆盖已有知识。

首次读取时会在 IndexedDB 事务内迁入原 localStorage 集合；原值保留为升级前副本，迁移后不再作为写入或导出的数据源。升级后请刷新其他已打开的旧版本页面再编辑。回退到旧版本前应先导出 JSON，旧版本不会自动读取 IndexedDB 中的新内容。

写入、同条编辑冲突检测与集合合并使用同一读写事务；只有事务完成才反馈成功。标签页通知只携带短版本号，接收方重新读取 IndexedDB，回到前台也会刷新。正文过长、条目数超限或存储失败时保留编辑内容并显示原因。JSON 导入和导出使用同一 `LocalKnowledgeTransfer.maxBytes` 字节预算，默认 24 MiB，导出按实际 UTF-8 字节校验。

轻量回归（项目根目录，需要已安装 Playwright 浏览器）：

```bash
npx vitest run src/modules/localKnowledgePersistence.test.ts src/modules/knowledgeWorkspacePersistence.test.ts --maxWorkers=2
node scripts/check-local-knowledge-browser.mjs
```

浏览器脚本默认检查 Chromium 和 WebKit，也可在命令末尾传 `chromium` 或 `webkit` 单独运行。它仅在内存中打包知识存储模块，启动临时回环 HTTP 入口和全新浏览器上下文；不会启动应用服务、访问生产或修改真实用户数据。覆盖迁移/刷新、跨页面并发新增与编辑冲突、通知刷新、最新内容导出、配额失败与迁移重试。