import '../styles/apple-material-relations.css'

/**
 * 素材关系样式的懒加载载体。
 *
 * 关系面板、图谱工作台、关系摘要和关联字段都只在打开对应界面时才需要，不能写进
 * apple-system.css：业务首屏 CSS gzip 预算只剩数百字节。多个入口共享同一张表，
 * 所以不像八字工作区那样就近 import，而是收成这一处指定入口——门禁只允许本文件
 * 引入 apple-material-relations.css，避免四个组件各自 import 把样式打进首屏或变成孤儿表。
 */
export function materialRelationsStylesLoaded() {
  return true
}