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
    name: 'json code',
    input: {
      id: 'json-code',
      index: 9,
      text: '{"name":"demo","items":[1,2,3]}',
      itemType: 'text',
    },
    expectedKind: 'code',
  },
  {
    name: 'sql code',
    input: {
      id: 'sql-code',
      index: 10,
      text: 'SELECT id, name FROM material_items WHERE enabled = 1;',
      itemType: 'text',
    },
    expectedKind: 'code',
  },
  {
    name: 'mixed material',
    input: {
      id: 'mixed-material',
      index: 11,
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
      index: 12,
      missing: true,
    },
    expectedKind: 'missing',
  },
]
