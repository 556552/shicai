import { optionalString } from './commandSchemaUtils.mjs'

// 缺省说明不覆盖旧值；显式空文本由写入端清空为 NULL。
export function normalizeMaterialGroupDescription(value) {
  return optionalString(value, '素材库说明', 2000)
}