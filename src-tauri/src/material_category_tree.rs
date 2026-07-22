use crate::AppResult;
use mysql::{params, prelude::Queryable, PooledConn};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MaterialCategory {
    pub(crate) id: u64,
    pub(crate) name: String,
    pub(crate) parent_id: Option<u64>,
    pub(crate) sort_order: u64,
    pub(crate) direct_group_count: u64,
    pub(crate) direct_item_count: u64,
    pub(crate) group_count: u64,
    pub(crate) item_count: u64,
    pub(crate) child_count: u64,
    pub(crate) depth: u64,
    pub(crate) created_at: String,
    pub(crate) updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BackupMaterialCategory {
    backup_id: Option<String>,
    name: String,
    #[serde(default)]
    parent_backup_id: Option<String>,
    #[serde(default)]
    sort_order: u64,
}

pub(crate) fn project_material_category_hierarchy(
    mut categories: Vec<MaterialCategory>,
) -> Vec<MaterialCategory> {
    let by_id = categories
        .iter()
        .enumerate()
        .map(|(index, category)| (category.id, index))
        .collect::<HashMap<_, _>>();
    // 中文注释：异常父级或历史循环降级为根节点，确保所有客户端都能重新整理目录。
    for index in 0..categories.len() {
        let category_id = categories[index].id;
        let mut current = categories[index].parent_id;
        let mut seen = HashSet::from([category_id]);
        while let Some(parent_id) = current {
            let Some(parent_index) = by_id.get(&parent_id).copied() else {
                categories[index].parent_id = None;
                break;
            };
            if !seen.insert(parent_id) {
                categories[index].parent_id = None;
                break;
            }
            current = categories[parent_index].parent_id;
        }
    }

    let mut children = HashMap::<Option<u64>, Vec<usize>>::new();
    for (index, category) in categories.iter().enumerate() {
        children.entry(category.parent_id).or_default().push(index);
    }
    for siblings in children.values_mut() {
        siblings.sort_by_key(|index| (categories[*index].sort_order, categories[*index].id));
    }
    let mut ordered_indices = Vec::with_capacity(categories.len());
    let mut stack = children
        .get(&None)
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .rev()
        .map(|index| (index, 0_u64))
        .collect::<Vec<_>>();
    while let Some((index, depth)) = stack.pop() {
        categories[index].depth = depth;
        categories[index].child_count = children
            .get(&Some(categories[index].id))
            .map(|values| values.len() as u64)
            .unwrap_or_default();
        ordered_indices.push(index);
        if let Some(descendants) = children.get(&Some(categories[index].id)) {
            for child_index in descendants.iter().rev() {
                stack.push((*child_index, depth + 1));
            }
        }
    }
    for index in ordered_indices.iter().rev().copied() {
        let Some(parent_id) = categories[index].parent_id else {
            continue;
        };
        let Some(parent_index) = by_id.get(&parent_id).copied() else {
            continue;
        };
        categories[parent_index].group_count += categories[index].group_count;
        categories[parent_index].item_count += categories[index].item_count;
    }
    ordered_indices
        .into_iter()
        .map(|index| categories[index].clone())
        .collect()
}

pub(crate) fn backup_material_categories(
    rows: &[(u64, String, Option<u64>, u64)],
) -> (HashMap<u64, String>, Vec<BackupMaterialCategory>) {
    let backup_ids = rows
        .iter()
        .map(|(id, _, _, _)| (*id, format!("category-{id}")))
        .collect::<HashMap<_, _>>();
    let categories = rows
        .iter()
        .map(|(id, name, parent_id, sort_order)| BackupMaterialCategory {
            backup_id: backup_ids.get(id).cloned(),
            name: name.clone(),
            parent_backup_id: parent_id.and_then(|value| backup_ids.get(&value).cloned()),
            sort_order: *sort_order,
        })
        .collect();
    (backup_ids, categories)
}

pub(crate) fn restore_material_categories(
    conn: &mut PooledConn,
    categories: Vec<BackupMaterialCategory>,
) -> AppResult<HashMap<String, u64>> {
    let mut category_ids = HashMap::new();
    let mut restored = Vec::new();
    for category in categories {
        let original_name = category.name.clone();
        let category_name = if original_name.trim().is_empty() {
            "未命名分类".to_string()
        } else {
            original_name.trim().to_string()
        };
        conn.exec_drop(
            "INSERT INTO material_categories (name, parent_id, sort_order) VALUES (:name, NULL, :sort_order)",
            params! { "name" => &category_name, "sort_order" => category.sort_order },
        )
        .map_err(|err| format!("无法恢复素材库大类：{err}"))?;
        let category_id = conn.last_insert_id();
        category_ids.entry(original_name).or_insert(category_id);
        category_ids.entry(category_name).or_insert(category_id);
        if let Some(backup_id) = category
            .backup_id
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            category_ids.insert(backup_id.to_string(), category_id);
        }
        restored.push((category, category_id));
    }
    let requested_parents = restored
        .iter()
        .map(|(category, category_id)| {
            let parent_id = category
                .parent_backup_id
                .as_deref()
                .and_then(|backup_id| category_ids.get(backup_id.trim()))
                .copied();
            (*category_id, parent_id)
        })
        .collect::<HashMap<_, _>>();
    // 损坏备份不能把分类树恢复成循环结构。
    for category_id in requested_parents.keys() {
        let mut seen = HashSet::new();
        let mut current_id = Some(*category_id);
        while let Some(id) = current_id {
            if !seen.insert(id) {
                return Err("备份中的素材分类层级存在循环".to_string());
            }
            current_id = requested_parents.get(&id).copied().flatten();
        }
    }
    for (category_id, parent_id) in requested_parents {
        if let Some(parent_id) = parent_id {
            conn.exec_drop(
                "UPDATE material_categories SET parent_id = :parent_id WHERE id = :id",
                params! { "parent_id" => parent_id, "id" => category_id },
            )
            .map_err(|err| format!("无法恢复分类层级：{err}"))?;
        }
    }
    Ok(category_ids)
}
