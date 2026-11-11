// 安装、备份与恢复共用字段顺序，避免撤销判定随素材库结构演进而漂移。
export function groupInstallFingerprint(sha256, row) {
  return sha256(JSON.stringify({
    name: row.name,
    categoryId: row.category_id === null ? null : Number(row.category_id),
    sortOrder: Number(row.sort_order ?? 0),
    displayConfigJson: row.display_config_json ?? null,
    fieldSchemaJson: row.field_schema_json ?? null,
    archived: Number(row.archived ?? 0),
    parentGroupId: row.parent_group_id == null ? null : Number(row.parent_group_id),
    contentMode: row.content_mode === 'modules' ? 'modules' : 'direct',
    // 空说明沿用旧指纹；新增说明也属于用户修改，撤销时必须保留素材库。
    ...(row.description ? { description: row.description } : {}),
  }))
}