// 中文注释：真实成绩与分差保留计分支持的千分位；摘要单独收敛精度，计算和导出仍使用原值。
function competitionNumberFormatter(maximumFractionDigits: number) {
  const formatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits })
  // 只修正显示舍入产生的负零，不提前舍入原值，避免边界数字二次舍入。
  return (value: number) => formatter.format(value).replace(/^-0$/, '0')
}

export const formatCompetitionNumber = competitionNumberFormatter(3)
export const formatCompetitionDetail = competitionNumberFormatter(2)
export const formatCompetitionSummary = competitionNumberFormatter(1)