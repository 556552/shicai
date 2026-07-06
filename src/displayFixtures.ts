import type { DisplayInput, DisplayKind, ResultItemDisplayMode } from './displayEngine'

export type DisplayFixture = {
  name: string
  input: DisplayInput
  expectedKind: DisplayKind
  expectedMode?: ResultItemDisplayMode
}

export const DISPLAY_FIXTURES: DisplayFixture[] = [
  {
    name: 'short text',
    input: {
      id: 'short-text',
      index: 0,
      text: '知识库',
      itemType: 'text',
    },
    expectedKind: 'plain',
    expectedMode: 'card',
  },
  {
    name: 'long text',
    input: {
      id: 'long-text',
      index: 1,
      text: '这是一段用于验证长文本展示的内容。'.repeat(30),
      itemType: 'text',
    },
    expectedKind: 'longText',
    expectedMode: 'reader',
  },
  {
    name: 'structured business text',
    input: {
      id: 'structured-business-text',
      index: 2,
      text: '33 知识库 管理事故案例、模板、法规、风险源、MSDS 新增知识、分类、查询、引用 形成知识资料库 支撑业务复用和学习',
      itemType: 'text',
    },
    expectedKind: 'structured',
    expectedMode: 'table',
  },
  {
    name: 'tab table',
    input: {
      id: 'tab-table',
      index: 3,
      text: '编号\t模块\t动作\t结果\n33\t知识库\t查询\t形成知识资料库',
      itemType: 'text',
    },
    expectedKind: 'table',
    expectedMode: 'table',
  },
  {
    name: 'csv table',
    input: {
      id: 'csv-table',
      index: 4,
      text: 'id,name,action,result\n33,knowledge,query,reuse',
      itemType: 'text',
    },
    expectedKind: 'table',
    expectedMode: 'table',
  },
  {
    name: 'markdown table',
    input: {
      id: 'markdown-table',
      index: 5,
      text: '| 编号 | 模块 | 动作 |\n| --- | --- | --- |\n| 33 | 知识库 | 查询 |',
      itemType: 'text',
    },
    expectedKind: 'table',
    expectedMode: 'table',
  },
  {
    name: 'space separated fields',
    input: {
      id: 'space-fields',
      index: 6,
      text: '65 公共入口/页面 登录、注册、首页、主门户、SSO、第三方登录、重定向、错误页 登录、退出、跳转、进入首页',
      itemType: 'text',
    },
    expectedKind: 'structured',
    expectedMode: 'table',
  },
  {
    name: 'mixed language text',
    input: {
      id: 'mixed-language-text',
      index: 7,
      text: 'API 网关 support OAuth login and request tracing',
      itemType: 'text',
    },
    expectedKind: 'plain',
    expectedMode: 'card',
  },
  {
    name: 'english paragraph',
    input: {
      id: 'english-paragraph',
      index: 8,
      text: 'This is a long operational note that explains how the backup workflow should be reviewed before deployment. '.repeat(5),
      itemType: 'text',
    },
    expectedKind: 'longText',
    expectedMode: 'reader',
  },
  {
    name: 'long numbered narrative',
    input: {
      id: 'long-numbered-narrative',
      index: 9,
      text: [
        '一、完整业务总链路',
        '下面是完整整理版：按你指定的结构，把流程、风险、数据和角色串起来。',
        '第一段说明系统入口、登录、权限和业务选择；第二段说明数据流转、记录生成、审核和归档。',
        '第三段继续补充异常处理、统计口径、复盘路径和后续改进建议，整体内容更接近文章而不是表格。',
      ].join('\n').repeat(3),
      itemType: 'text',
    },
    expectedKind: 'longText',
    expectedMode: 'reader',
  },
  {
    name: 'qa style content',
    input: {
      id: 'qa-style-content',
      index: 10,
      text: '问题：如何处理登录失败？\n答案：先检查账号状态，再查看错误日志和请求 ID，最后确认网络和数据库连接。',
      itemType: 'text',
    },
    expectedKind: 'longText',
    expectedMode: 'reader',
  },
  {
    name: 'key value block',
    input: {
      id: 'key-value-block',
      index: 11,
      text: '模块: 备份\n动作: 校验备份\n结果: 生成校验报告\n备注: 失败时阻止恢复',
      itemType: 'text',
    },
    expectedKind: 'structured',
    expectedMode: 'table',
  },
  {
    name: 'log like text',
    input: {
      id: 'log-like-text',
      index: 12,
      text: '[2026-06-24 12:00:01] INFO request completed id=abc status=200 duration=18ms\n[2026-06-24 12:00:02] WARN retry backup status missing',
      itemType: 'text',
    },
    expectedKind: 'code',
    expectedMode: 'raw',
  },
  {
    name: 'json code',
    input: {
      id: 'json-code',
      index: 13,
      text: '{"name":"demo","items":[1,2,3]}',
      itemType: 'text',
    },
    expectedKind: 'code',
    expectedMode: 'raw',
  },
  {
    name: 'sql code',
    input: {
      id: 'sql-code',
      index: 14,
      text: 'SELECT id, name FROM material_items WHERE enabled = 1;',
      itemType: 'text',
    },
    expectedKind: 'code',
    expectedMode: 'raw',
  },
  {
    name: 'mermaid flowchart',
    input: {
      id: 'mermaid-flowchart',
      index: 15,
      text: '```mermaid\nflowchart TD\n  A[开始] --> B[处理]\n  B --> C[结束]\n```',
      itemType: 'text',
    },
    expectedKind: 'code',
    expectedMode: 'reader',
  },
  {
    name: 'nested json config',
    input: {
      id: 'nested-json-config',
      index: 16,
      text: '{"display":{"mode":"table","fields":["title","status"]},"rules":[{"id":"safe","enabled":true}]}',
      itemType: 'text',
    },
    expectedKind: 'code',
    expectedMode: 'raw',
  },
  {
    name: 'markdown checklist',
    input: {
      id: 'markdown-checklist',
      index: 17,
      text: '- [x] 读取导入任务\n- [ ] 重试失败项\n- [ ] 导出恢复报告',
      itemType: 'text',
    },
    expectedKind: 'code',
    expectedMode: 'reader',
  },
  {
    name: 'wide operations table',
    input: {
      id: 'wide-operations-table',
      index: 18,
      text: '阶段\t输入\t处理\t输出\t失败恢复\n导入\tPDF\t拆分并清洗\t预览行\t保留草稿\n保存\t预览行\t批量写入\t素材项\t回滚会话',
      itemType: 'text',
    },
    expectedKind: 'table',
    expectedMode: 'table',
  },
  {
    name: 'mixed material',
    input: {
      id: 'mixed-material',
      index: 19,
      title: '图文素材',
      text: '带图片的说明文本',
      itemType: 'mixed',
      assetCount: 2,
    },
    expectedKind: 'mixed',
    expectedMode: 'card',
  },
  {
    name: 'missing material',
    input: {
      id: 'missing-material',
      index: 20,
      missing: true,
    },
    expectedKind: 'missing',
    expectedMode: 'raw',
  },
]
