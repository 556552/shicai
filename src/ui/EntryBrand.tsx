/** 入口品牌保持零业务依赖，登录壳与手机首页可共享，不增加首屏资源请求。 */
export function EntryBrand({ className = '' }: { className?: string }) {
  return (
    <div className={`entry-brand ${className}`.trim()}>
      <span className="entry-brand-stamp" aria-hidden="true">蓍</span>
      <span className="entry-brand-copy"><strong>蓍蔡</strong><small>素材 · 生成 · 学习</small></span>
    </div>
  )
}