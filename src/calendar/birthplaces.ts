export type BirthplaceRecord = {
  id: string
  name: string
  adminArea: string
  country: string
  latitude: number
  longitude: number
  zoneId: string
  aliases?: string[]
}

type BirthplaceTuple = [
  id: string,
  name: string,
  adminArea: string,
  country: string,
  latitude: number,
  longitude: number,
  zoneId: string,
  aliases?: string[],
]

// 默认目录只提供离线搜索数据；部署方可向 createBirthplaceSearcher 传入自己的完整地点目录。
const DEFAULT_BIRTHPLACE_TUPLES: BirthplaceTuple[] = [
  ['beijing', '北京', '北京市', '中国', 39.9042, 116.4074, 'Asia/Shanghai', ['beijing', 'peking']],
  ['shanghai', '上海', '上海市', '中国', 31.2304, 121.4737, 'Asia/Shanghai', ['shanghai']],
  ['guangzhou', '广州', '广东省', '中国', 23.1291, 113.2644, 'Asia/Shanghai', ['guangzhou', 'canton']],
  ['shenzhen', '深圳', '广东省', '中国', 22.5431, 114.0579, 'Asia/Shanghai', ['shenzhen']],
  ['chengdu', '成都', '四川省', '中国', 30.5728, 104.0668, 'Asia/Shanghai', ['chengdu']],
  ['chongqing', '重庆', '重庆市', '中国', 29.563, 106.5516, 'Asia/Shanghai', ['chongqing']],
  ['hangzhou', '杭州', '浙江省', '中国', 30.2741, 120.1551, 'Asia/Shanghai', ['hangzhou']],
  ['nanjing', '南京', '江苏省', '中国', 32.0603, 118.7969, 'Asia/Shanghai', ['nanjing']],
  ['wuhan', '武汉', '湖北省', '中国', 30.5928, 114.3055, 'Asia/Shanghai', ['wuhan']],
  ['xian', '西安', '陕西省', '中国', 34.3416, 108.9398, 'Asia/Shanghai', ['xian', "xi'an"]],
  ['tianjin', '天津', '天津市', '中国', 39.3434, 117.3616, 'Asia/Shanghai', ['tianjin']],
  ['suzhou', '苏州', '江苏省', '中国', 31.2989, 120.5853, 'Asia/Shanghai', ['suzhou']],
  ['zhengzhou', '郑州', '河南省', '中国', 34.7466, 113.6254, 'Asia/Shanghai', ['zhengzhou']],
  ['changsha', '长沙', '湖南省', '中国', 28.2282, 112.9388, 'Asia/Shanghai', ['changsha']],
  ['qingdao', '青岛', '山东省', '中国', 36.0671, 120.3826, 'Asia/Shanghai', ['qingdao', 'tsingtao']],
  ['jinan', '济南', '山东省', '中国', 36.6512, 117.1201, 'Asia/Shanghai', ['jinan']],
  ['shenyang', '沈阳', '辽宁省', '中国', 41.8057, 123.4315, 'Asia/Shanghai', ['shenyang']],
  ['dalian', '大连', '辽宁省', '中国', 38.914, 121.6147, 'Asia/Shanghai', ['dalian']],
  ['harbin', '哈尔滨', '黑龙江省', '中国', 45.8038, 126.5349, 'Asia/Shanghai', ['harbin']],
  ['changchun', '长春', '吉林省', '中国', 43.8171, 125.3235, 'Asia/Shanghai', ['changchun']],
  ['fuzhou', '福州', '福建省', '中国', 26.0745, 119.2965, 'Asia/Shanghai', ['fuzhou']],
  ['xiamen', '厦门', '福建省', '中国', 24.4798, 118.0894, 'Asia/Shanghai', ['xiamen', 'amoy']],
  ['kunming', '昆明', '云南省', '中国', 25.0389, 102.7183, 'Asia/Shanghai', ['kunming']],
  ['guiyang', '贵阳', '贵州省', '中国', 26.647, 106.6302, 'Asia/Shanghai', ['guiyang']],
  ['nanning', '南宁', '广西壮族自治区', '中国', 22.817, 108.3665, 'Asia/Shanghai', ['nanning']],
  ['haikou', '海口', '海南省', '中国', 20.044, 110.1983, 'Asia/Shanghai', ['haikou']],
  ['lhasa', '拉萨', '西藏自治区', '中国', 29.652, 91.1721, 'Asia/Shanghai', ['lhasa', 'lasa']],
  ['urumqi', '乌鲁木齐', '新疆维吾尔自治区', '中国', 43.8256, 87.6168, 'Asia/Shanghai', ['urumqi']],
  ['hong-kong', '香港', '香港特别行政区', '中国', 22.3193, 114.1694, 'Asia/Hong_Kong', ['hong kong', 'hongkong']],
  ['macau', '澳门', '澳门特别行政区', '中国', 22.1987, 113.5439, 'Asia/Macau', ['macau', 'macao']],
  ['taipei', '台北', '台湾地区', '中国', 25.033, 121.5654, 'Asia/Taipei', ['taipei']],
  ['tokyo', '东京', '东京都', '日本', 35.6762, 139.6503, 'Asia/Tokyo', ['tokyo']],
  ['singapore', '新加坡', '新加坡', '新加坡', 1.3521, 103.8198, 'Asia/Singapore', ['singapore']],
  ['london', '伦敦', '英格兰', '英国', 51.5072, -0.1276, 'Europe/London', ['london']],
  ['paris', '巴黎', '法兰西岛', '法国', 48.8566, 2.3522, 'Europe/Paris', ['paris']],
  ['new-york', '纽约', '纽约州', '美国', 40.7128, -74.006, 'America/New_York', ['new york', 'nyc']],
  ['los-angeles', '洛杉矶', '加利福尼亚州', '美国', 34.0522, -118.2437, 'America/Los_Angeles', ['los angeles', 'la']],
  ['sydney', '悉尼', '新南威尔士州', '澳大利亚', -33.8688, 151.2093, 'Australia/Sydney', ['sydney']],
]

export const DEFAULT_BIRTHPLACE_CATALOG: ReadonlyArray<BirthplaceRecord> = Object.freeze(
  DEFAULT_BIRTHPLACE_TUPLES.map(([id, name, adminArea, country, latitude, longitude, zoneId, aliases]) =>
    Object.freeze({ id, name, adminArea, country, latitude, longitude, zoneId, aliases })),
)

function normalizeSearchText(value: string) {
  return value.trim().toLocaleLowerCase().replaceAll(/\s+/g, ' ')
}

export function birthplaceLabel(place: BirthplaceRecord) {
  return `${place.name} · ${place.adminArea}`
}

export function createBirthplaceSearcher(catalog: ReadonlyArray<BirthplaceRecord>) {
  return (query: string, limit = 8) => {
    const keyword = normalizeSearchText(query)
    if (!keyword) return []
    return catalog
      .map((place) => {
        const fields = [place.name, place.adminArea, place.country, place.zoneId, ...(place.aliases ?? [])]
          .map(normalizeSearchText)
        const exact = fields.some((field) => field === keyword)
        const prefix = fields.some((field) => field.startsWith(keyword))
        const included = fields.some((field) => field.includes(keyword))
        return { place, score: exact ? 3 : prefix ? 2 : included ? 1 : 0 }
      })
      .filter((match) => match.score > 0)
      .sort((left, right) => right.score - left.score || left.place.name.localeCompare(right.place.name, 'zh-CN'))
      .slice(0, Math.max(1, limit))
      .map((match) => match.place)
  }
}

export const searchBirthplaces = createBirthplaceSearcher(DEFAULT_BIRTHPLACE_CATALOG)
