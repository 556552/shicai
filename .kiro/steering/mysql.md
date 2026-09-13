---
inclusion: always
---

# 生产 SQL 只采用 MySQL 8

- 云端与生产只采用 MySQL 8。新查询、迁移、仓库层 SQL 按 MySQL 写。
- 不要为了迁就 SQLite 内存单测使用「对方能过、MySQL 会炸」的写法。`AS cursor` 就是这样漏到生产的。
- SQLite 内存库单测不能当生产 SQL 依据。改完生产 SQL 后跑 `npm run check:mysql-sql`。
- 桌面既有 SQLite 兼容层只维护、不扩新方言。新云端功能不要再加一份 SQLite 专用 SQL。
