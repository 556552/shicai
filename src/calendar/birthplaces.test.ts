import { describe, expect, it } from 'vitest'
import { createBirthplaceSearcher, searchBirthplaces } from './birthplaces'

describe('birthplace search', () => {
  it('finds default places by Chinese name and alias', () => {
    expect(searchBirthplaces('成都')[0]).toMatchObject({ name: '成都', zoneId: 'Asia/Shanghai' })
    expect(searchBirthplaces('chengdu')[0]).toMatchObject({ name: '成都', longitude: 104.0668 })
  })

  it('accepts a deployment-provided catalog instead of coupling search to defaults', () => {
    const search = createBirthplaceSearcher([{
      id: 'fixture',
      name: '测试城',
      adminArea: '测试省',
      country: '测试国',
      latitude: 1,
      longitude: 2,
      zoneId: 'UTC',
      aliases: ['fixture city'],
    }])
    expect(search('fixture')).toHaveLength(1)
    expect(searchBirthplaces('测试城')).toHaveLength(0)
  })
})
