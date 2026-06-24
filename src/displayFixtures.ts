import type { DisplayInput, DisplayKind } from './displayEngine'

export type DisplayFixture = {
  name: string
  input: DisplayInput
  expectedKind: DisplayKind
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
  },
  {
    name: 'json code',
    input: {
      id: 'json-code',
      index: 10,
      text: '{"name":"demo","items":[1,2,3]}',
      itemType: 'text',
    },
    expectedKind: 'code',
  },
  {
    name: 'sql code',
    input: {
      id: 'sql-code',
      index: 11,
      text: 'SELECT id, name FROM material_items WHERE enabled = 1;',
      itemType: 'text',
    },
    expectedKind: 'code',
  },
  {
    name: 'mixed material',
    input: {
      id: 'mixed-material',
      index: 12,
      title: '图文素材',
      text: '带图片的说明文本',
      itemType: 'mixed',
      assetCount: 2,
    },
    expectedKind: 'mixed',
  },
  {
    name: 'missing material',
    input: {
      id: 'missing-material',
      index: 13,
      missing: true,
    },
    expectedKind: 'missing',
  },
]
