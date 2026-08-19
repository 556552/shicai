import '../styles/apple-print.css'

/**
 * 打印样式的懒加载载体。
 *
 * 打印是低频动作，但 @media print 规则不小（隐藏导航、展开截断、分页规则、外链地址），常驻首屏样式表
 * 是纯浪费。做成独立 chunk 后由展示区域在空闲时预热：应用自己的打印入口会先 await 这次加载，浏览器原生
 * ⌘P 则依赖预热已经完成——展示内容出现到用户按下打印键之间，通常有充足的空闲时间。
 */
export function printStylesLoaded() {
  return true
}
