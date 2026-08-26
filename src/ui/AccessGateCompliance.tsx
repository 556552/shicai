function cleanEnv(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function policeRecordUrl(recordCode: string) {
  return recordCode ? `https://beian.mps.gov.cn/#/query/webSearch?code=${encodeURIComponent(recordCode)}` : ''
}

const icpRecordNumber = cleanEnv(import.meta.env.VITE_ICP_RECORD_NUMBER)
const icpRecordUrl = cleanEnv(import.meta.env.VITE_ICP_RECORD_URL) || 'https://beian.miit.gov.cn/'
const policeRecordNumber = cleanEnv(import.meta.env.VITE_POLICE_RECORD_NUMBER)
const policeRecordCode = cleanEnv(import.meta.env.VITE_POLICE_RECORD_CODE) || policeRecordNumber.replace(/\D/g, '')
const configuredPoliceRecordUrl = cleanEnv(import.meta.env.VITE_POLICE_RECORD_URL)
const policeRecordIconUrl = cleanEnv(import.meta.env.VITE_POLICE_RECORD_ICON_URL) || `${import.meta.env.BASE_URL}beian-police.png`

// 中文注释：只给登录壳用。已登录壳走 modules/siteCompliance，两边不能共用模块，
// 否则 Rolldown 会把备案栏并进 app-shared，整包变成登录壳静态依赖。
export function AccessGateCompliance({ className }: { className?: string } = {}) {
  const hasIcpRecord = Boolean(icpRecordNumber)
  const hasPoliceRecord = Boolean(policeRecordNumber)
  if (!hasIcpRecord && !hasPoliceRecord) return null

  return (
    <footer className={['site-compliance-footer', className].filter(Boolean).join(' ')} aria-label="备案信息">
      {hasIcpRecord ? (
        <a className="site-compliance-link" href={icpRecordUrl} rel="noreferrer" target="_blank">
          {icpRecordNumber}
        </a>
      ) : null}
      {hasPoliceRecord ? (
        <a
          className="site-compliance-link site-compliance-police"
          href={configuredPoliceRecordUrl || policeRecordUrl(policeRecordCode)}
          rel="noreferrer"
          target="_blank"
        >
          <img className="site-compliance-icon" src={policeRecordIconUrl} alt="" aria-hidden="true" />
          <span>{policeRecordNumber}</span>
        </a>
      ) : null}
    </footer>
  )
}