# 随机文本抽取器

一个基于 Tauri + React + MySQL 的本地桌面工具。用户可以保存任意字符串，例如 `1`、`1.2`、`1.3.1`、`第一`、`第三点一`、`first`、`second`，再按指定数量随机生成结果。

## 已实现功能

- MySQL 连接配置、测试、初始化
- 素材库分组新增、重命名、删除
- 批量保存素材，一行一条
- 自动忽略空行和首尾空格
- 自动去重开关
- 素材搜索、编辑、删除、启用/停用
- 当前素材库一键清空
- 随机生成指定数量结果
- 支持允许重复 / 不允许重复
- 支持逐行、逗号、空格、制表符、表格输出
- 支持复制结果
- 支持 TXT / CSV 文本导入
- 支持 TXT 导出
- 生成历史保存、复制、导出、删除、清空
- 局域网手机浏览器访问，适合个人 iPhone 测试使用
- 手机访问密码保护
- 生成规则预设保存、应用、删除
- 完整数据备份 / 恢复

## 默认 MySQL 配置

```text
host: 127.0.0.1
port: 3306
user: root
password:
database: random_token_studio
```

应用会自动创建这些表：

```text
material_groups
material_items
generation_history
generation_presets
app_settings
```

## 开发运行

```bash
npm install
npm run tauri dev
```

## 手机浏览器运行

电脑和手机连接同一个 Wi-Fi，然后在电脑上运行：

```bash
npm run mobile
```

终端会显示可访问地址，例如：

```text
http://192.168.x.x:4174
```

在 iPhone Safari 打开这个地址即可使用。此模式会使用 `server-data/mysql-config.json` 保存手机服务的 MySQL 配置，默认仍连接 `random_token_studio` 数据库。

首次启动手机服务时，会在终端显示一个手机访问密码，并保存到 `server-data/access.json`。手机打开地址后需要输入该密码。忘记密码时，可以删除 `server-data/access.json` 后重新启动服务生成新密码。

也可以用环境变量指定固定密码：

```bash
MOBILE_ACCESS_PASSWORD=你的密码 npm run mobile
```

如果已经执行过 `npm run build`，也可以只启动手机服务：

```bash
npm run mobile:server
```

## 构建桌面应用

```bash
npm run tauri build
```

构建后的 macOS 应用位置：

```text
src-tauri/target/release/bundle/macos/Random Token Studio.app
```

## 常用检查

```bash
npm run lint
npm run build
cd src-tauri && cargo check
```
