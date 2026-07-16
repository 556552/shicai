import { createMaterialsRepository } from './materials.repository.mjs'

export function createMaterialsService(ctx) {
  const repository = createMaterialsRepository(ctx)

  return {
    async load_recycle_bin(payload, req) {
      return repository.load_recycle_bin(payload, req)
    },

    async restore_recycle_entry(payload, req) {
      return repository.restore_recycle_entry(payload, req)
    },

    async load_operation_journal(payload, req) {
      return repository.load_operation_journal(payload, req)
    },

    async load_data_diagnostics(payload, req) {
      return repository.load_data_diagnostics(payload, req)
    },

    async export_diagnostic_bundle(payload, req) {
      return repository.export_diagnostic_bundle(payload, req)
    },

    async undo_operation(payload, req) {
      return repository.undo_operation(payload, req)
    },

    async load_material_versions(payload, req) {
      return repository.load_material_versions(payload, req)
    },

    async restore_material_version(payload, req) {
      return repository.restore_material_version(payload, req)
    },

    async run_media_consistency_check(payload, req) {
      return repository.run_media_consistency_check(payload, req)
    },

    async create_group(payload, req) {
      return repository.create_group(payload, req)
    },

    async create_material_category(payload, req) {
      return repository.create_material_category(payload, req)
    },

    async rename_material_category(payload, req) {
      return repository.rename_material_category(payload, req)
    },

    async delete_material_category(payload, req) {
      return repository.delete_material_category(payload, req)
    },

    async assign_groups_to_category(payload, req) {
      return repository.assign_groups_to_category(payload, req)
    },

    async copy_group(payload, req) {
      return repository.copy_group(payload, req)
    },

    async archive_group(payload, req) {
      return repository.archive_group(payload, req)
    },

    async merge_groups(payload, req) {
      return repository.merge_groups(payload, req)
    },

    async rename_group(payload, req) {
      return repository.rename_group(payload, req)
    },

    async save_group_display_config(payload, req) {
      return repository.save_group_display_config(payload, req)
    },

    async record_display_observation(payload, req) {
      return repository.record_display_observation(payload, req)
    },

    async delete_group(payload, req) {
      return repository.delete_group(payload, req)
    },

    async add_items(payload, req) {
      return repository.add_items(payload, req)
    },

    async add_complex_items(payload, req) {
      return repository.add_complex_items(payload, req)
    },

    async get_material_detail(payload, req) {
      return repository.get_material_detail(payload, req)
    },

    async update_complex_item(payload, req) {
      return repository.update_complex_item(payload, req)
    },

    async load_items_for_groups(payload, req) {
      return repository.load_items_for_groups(payload, req)
    },

    async load_material_page(payload, req) {
      return repository.load_material_page(payload, req)
    },

    async update_item(payload, req) {
      return repository.update_item(payload, req)
    },

    async delete_item(payload, req) {
      return repository.delete_item(payload, req)
    },

    async batch_update_items(payload, req) {
      return repository.batch_update_items(payload, req)
    },

    async batch_replace_items(payload, req) {
      return repository.batch_replace_items(payload, req)
    },

    async batch_update_item_weights(payload, req) {
      return repository.batch_update_item_weights(payload, req)
    },

    async batch_delete_items(payload, req) {
      return repository.batch_delete_items(payload, req)
    },

    async move_items(payload, req) {
      return repository.move_items(payload, req)
    },

    async move_items_to_new_group(payload, req) {
      return repository.move_items_to_new_group(payload, req)
    },

    async update_item_meta(payload, req) {
      return repository.update_item_meta(payload, req)
    },

    async clear_group_items(payload, req) {
      return repository.clear_group_items(payload, req)
    },
  }
}
