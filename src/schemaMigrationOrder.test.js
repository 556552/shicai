import { describe, expect, it } from 'vitest'
import { SCHEMA_MIGRATIONS } from '../server/runtime/schema.mjs'

describe('schema migration order', () => {
  it('keeps the published migration manifest and fingerprints frozen', () => {
    const versions = SCHEMA_MIGRATIONS.map((migration) => migration.version)
    expect(versions).toEqual([...versions].sort((left, right) => left - right))
    expect(SCHEMA_MIGRATIONS.map(({ version, name, fingerprint }) => ({ version, name, fingerprint }))).toEqual([
      { version: 1, name: 'baseline_schema', fingerprint: 'schema-v01-20260721-r1' },
      { version: 2, name: 'backup_metadata_fields', fingerprint: 'schema-v02-20260721-r1' },
      { version: 3, name: 'formal_tag_index', fingerprint: 'schema-v03-20260721-r1' },
      { version: 4, name: 'material_group_display_config', fingerprint: 'schema-v04-20260721-r1' },
      { version: 5, name: 'complex_material_request_keys', fingerprint: 'schema-v05-20260721-r1' },
      { version: 6, name: 'display_observations', fingerprint: 'schema-v06-20260721-r1' },
      { version: 7, name: 'import_task_schema', fingerprint: 'schema-v07-20260721-r1' },
      { version: 8, name: 'import_staging_assets', fingerprint: 'schema-v08-20260721-r1' },
      { version: 9, name: 'import_queue_controls', fingerprint: 'schema-v09-20260721-r1' },
      { version: 10, name: 'data_governance', fingerprint: 'schema-v10-20260721-r1' },
      { version: 11, name: 'scale_performance_indexes', fingerprint: 'schema-v11-20260721-r1' },
      { version: 12, name: 'random_item_stats', fingerprint: 'schema-v12-20260721-r1' },
      { version: 13, name: 'thumbnail_cache_assets', fingerprint: 'schema-v13-20260721-r1' },
      { version: 14, name: 'background_asset_library', fingerprint: 'schema-v14-20260721-r1' },
      { version: 15, name: 'material_source_meta_columns', fingerprint: 'schema-v15-20260721-r1' },
      { version: 16, name: 'long_material_text_content', fingerprint: 'schema-v16-20260721-r1' },
      { version: 17, name: 'quote_click_stats', fingerprint: 'schema-v17-20260721-r1' },
      { version: 18, name: 'active_group_name_indexes', fingerprint: 'schema-v18-20260721-r1' },
      { version: 19, name: 'material_library_management', fingerprint: 'schema-v19-20260721-r1' },
      { version: 20, name: 'tag_management', fingerprint: 'schema-v20-20260721-r1' },
      { version: 21, name: 'memory_review_management', fingerprint: 'schema-v21-20260721-r1' },
      { version: 22, name: 'config_template_center', fingerprint: 'schema-v22-20260721-r1' },
      { version: 23, name: 'search_fulltext_indexes', fingerprint: 'schema-v23-20260721-r1' },
      { version: 24, name: 'analytics_reporting_indexes', fingerprint: 'schema-v24-20260721-r1' },
      { version: 25, name: 'background_asset_soft_delete', fingerprint: 'schema-v25-20260721-r1' },
      { version: 26, name: 'mutation_request_idempotency', fingerprint: 'schema-v26-20260721-r1' },
      { version: 27, name: 'material_library_categories', fingerprint: 'schema-v27-20260721-r1' },
      { version: 28, name: 'generation_source_scope', fingerprint: 'schema-v28-20260721-r1' },
      { version: 29, name: 'repair_duplicate_memory_reviews', fingerprint: 'schema-v29-20260721-r1' },
      { version: 30, name: 'material_rich_content_display', fingerprint: 'schema-v30-20260722-r1' },
      { version: 31, name: 'material_category_hierarchy', fingerprint: 'schema-v31-20260722-r1' },
      { version: 32, name: 'restore_sqlite_inline_indexes', fingerprint: 'schema-v32-20260726-r1' },
      { version: 33, name: 'persistent_automation_scheduler', fingerprint: 'schema-v33-20260730-r1' },
      { version: 34, name: 'memory_push_subscriptions', fingerprint: 'schema-v34-20260730-r1' },
      { version: 35, name: 'memory_push_subscription_time_zone', fingerprint: 'schema-v35-20260730-r1' },
      { version: 36, name: 'reliable_webhook_delivery', fingerprint: 'schema-v36-20260730-r1' },
      { version: 37, name: 'offline_entity_revisions', fingerprint: 'schema-v37-20260730-r1' },
      { version: 38, name: 'smart_views', fingerprint: 'schema-v38-20260730-r1' },
      { version: 39, name: 'material_custom_fields', fingerprint: 'schema-v39-20260730-r1' },
      { version: 40, name: 'full_object_version_metadata', fingerprint: 'schema-v40-20260730-r1' },
      { version: 41, name: 'atomic_memory_cards', fingerprint: 'schema-v41-20260730-r1' },
      { version: 42, name: 'material_reading_workspace', fingerprint: 'schema-v42-20260730-r1' },
      { version: 43, name: 'learning_workspace', fingerprint: 'schema-v43-20260730-r1' },
      { version: 44, name: 'adaptive_learning_review_schedule', fingerprint: 'schema-v44-20260730-r1' },
      { version: 45, name: 'feedback_persistence', fingerprint: 'schema-v45-20260730-r1' },
      { version: 46, name: 'material_relation_graph', fingerprint: 'schema-v46-20260730-r1' },
      { version: 47, name: 'governance_retention_indexes', fingerprint: 'schema-v47-20260801-r1' },
      { version: 48, name: 'sqlite_full_text_search', fingerprint: 'schema-v48-20260801-r1' },
      { version: 49, name: 'feedback_training_intelligence', fingerprint: 'schema-v49-20260802-r1' },
      { version: 50, name: 'material_custom_field_query_index', fingerprint: 'schema-v50-20260806-r1' },
      { version: 51, name: 'feedback_watch_device_sessions', fingerprint: 'schema-v51-20260809-r1' },
      { version: 52, name: 'feedback_archive_atomic_import', fingerprint: 'schema-v52-20260809-r1' },
      { version: 53, name: 'feedback_notification_delivery_ledger', fingerprint: 'schema-v53-20260809-r1' },
      { version: 54, name: 'cursor_pagination_indexes', fingerprint: 'schema-v54-20260809-r1' },
      { version: 55, name: 'feedback_adaptive_policy', fingerprint: 'schema-v55-20260809-r1' },
      { version: 56, name: 'feedback_research_governance', fingerprint: 'schema-v56-20260809-r1' },
      { version: 57, name: 'shared_resource_change_events', fingerprint: 'schema-v57-20260809-r1' },
      { version: 58, name: 'lossless_material_source_artifacts', fingerprint: 'schema-v58-20260810-r1' },
      { version: 59, name: 'backfill_material_source_artifacts', fingerprint: 'schema-v59-20260810-r1' },
      { version: 60, name: 'workflow_launcher_instances', fingerprint: 'schema-v60-20260810-r1' },
      { version: 61, name: 'hot_path_performance_indexes', fingerprint: 'schema-v61-20260811-r1' },
      { version: 62, name: 'hybrid_model_search', fingerprint: 'schema-v62-20260811-r1' },
      { version: 63, name: 'random_stats_group_rounds', fingerprint: 'schema-v63-20260813-r1' },
      { version: 64, name: 'material_page_full_text_search', fingerprint: 'schema-v64-20260813-r1' },
      { version: 65, name: 'named_timer_sessions', fingerprint: 'schema-v65-20260814-r1' },
      { version: 66, name: 'scoped_action_counters', fingerprint: 'schema-v66-20260814-r1' },
      { version: 67, name: 'explicit_timer_modes', fingerprint: 'schema-v67-20260815-r1' },
      { version: 68, name: 'timer_completion_and_feedback', fingerprint: 'schema-v68-20260815-r1' },
      { version: 69, name: 'local_automation_agents', fingerprint: 'schema-v69-20260818-r1' },
      { version: 70, name: 'background_effect_bindings', fingerprint: 'schema-v70-20260819-r1' },
      { version: 71, name: 'material_relation_learning_backfill', fingerprint: 'schema-v71-20260820-r1' },
      { version: 72, name: 'feedback_prompt_after_generation_opt_in', fingerprint: 'schema-v72-20260828-r1' },
      { version: 73, name: 'repair_material_relation_learning_backfill', fingerprint: 'schema-v73-20260830-r1' },
      { version: 74, name: 'category_sibling_unique_and_graph_lease', fingerprint: 'schema-v74-20260908-r1' },
      { version: 75, name: 'original_library_files_and_preview_resources', fingerprint: 'schema-v75-20261007-r1' },
      { version: 76, name: 'renewable_library_file_read_sessions', fingerprint: 'schema-v76-20261007-r1' },
      { version: 77, name: 'shared_clipboard_state_and_batch_receipts', fingerprint: 'schema-v77-20261010-r1' },
      { version: 78, name: 'persistent_clipboard_collector_devices_and_receipts', fingerprint: 'schema-v78-20261011-r1' },
      { version: 79, name: 'immutable_simulated_competition_runs', fingerprint: 'schema-v79-20261024-r1' },
      { version: 80, name: 'continuous_competition_cohorts', fingerprint: 'schema-v80-20261024-r1' },
      { version: 81, name: 'indexed_competition_trend_projections', fingerprint: 'schema-v81-20261024-r1' },
      { version: 82, name: 'named_action_counters', fingerprint: 'schema-v82-20261026-r1' },
      { version: 83, name: 'material_group_descriptions', fingerprint: 'schema-v83-20261026-r1' },
      { version: 84, name: 'history_sequence_projection', fingerprint: 'schema-v84-20261028-r1' },
      { version: 85, name: 'custom_field_full_text_and_schema_revision', fingerprint: 'schema-v85-20261101-r1' },
      { version: 86, name: 'personal_knowledge_collections', fingerprint: 'schema-v86-20261101-r1' },
      { version: 87, name: 'optional_material_module_libraries', fingerprint: 'schema-v87-20261104-r1' },
      { version: 88, name: 'complete_generation_preset_rule_snapshot', fingerprint: 'schema-v88-20261107-r1' },
      { version: 89, name: 'transactional_reliable_random_sessions', fingerprint: 'schema-v89-20261110-r1' },
      { version: 90, name: 'repair_category_sibling_unique', fingerprint: 'schema-v90-20261114-r1' },
      { version: 91, name: 'material_group_category_name_scope', fingerprint: 'schema-v91-20261115-r1' },
      { version: 92, name: 'transactional_material_catalog_totals', fingerprint: 'schema-v92-20270101-r1' },
      { version: 93, name: 'repair_material_fulltext_writes', fingerprint: 'schema-v93-20270102-r1' },
    ])
    expect(SCHEMA_MIGRATIONS.map((migration) => migration.implementationHash)).toEqual([
      '32545fd010964b7c240260f0d955896c74386decc1b3cb20fc65dd0c1ffced83',
      'f6fa8114e02c9e3756842424aad6b06cbe8893e9d77b2e3b997b1b7b2f344723',
      '00ff15f2a24ef883ee7596b4332cb108628d6d5b9a02d315bece233a0737eb33',
      'a7fe7bbb49dfced14e7b90a1bb6963212de7b6c220d6849993a2c67b343c978a',
      'd65505580199eb8aef182bfdd203aa55cb323f0065fe18971c02c0bc5949d910',
      '496ff003f87ccbcc4249b8d7ba69048828a397928ab403d13d8c7a67581bad54',
      '56abd449461077b00b98c3868000410422a9ec6f2adbe10e87136407e4601a11',
      '663f6bd38f5d0a1c22fa0f2365ca3d0d0f2012d7fdfb5c3457a5859749be5c59',
      'dd05c2c49be1b01750a48b85f2cd62c880f92bdaacae74e1d83dfec6e0f4c7b5',
      'c50f4eb3da4a21001025077ef1817f9c65ea2123ad89e1313cb4e1ed148f6d24',
      'af15967f911c9c35a7ff8eb39e5213c1716ad9839b0e5c20a30f67fea2f224a7',
      '979cb5947fbbc3b0620b70e6d2c80e41f51a17a4be7b4698244f60b17522c5e0',
      '64618c1ae2c9fd6d6caf8a468b657e906aeab112ce13a714f7355453e2caf431',
      '161cbb4bedf2a7ed0f503527a76fc2ea0e517fbb3c3681a89609f84ac6a21fc7',
      '2a9694473d62e373f221feea3574bcb3446fd7019bcd8f2144ee8c0d01105f49',
      'e6c0353be402d051d721a264bd32cf42ee140ecaa590b4e138d534f6f0dded01',
      '42379bed1fce4a4bb4fc14f34a442ee724756d90d2e503e8d4339533d5d6bc16',
      'abf6084d8719e56f5e865ae482ad69f08318380b90922bbe011d8af3e6d0b460',
      '363d39f37551bc7b9650faf2c03d80d71c208f6d6c96778a039288bc638f9b65',
      '3da3f8765cfad43591a2c25d30e264ac86352c785a0a95762ee944984d3177ff',
      'b64d4a633d384126d0aad71567ed6195fe2a40f182ecb1fb74010bdfb96e4a37',
      '4d166fbc053d199c0e4251b5d873c43904630158c4b8189ad982223e62f8a922',
      'd2542972db0081f1ff63109fdba5d3449c5a159e423b0236f6341a6fe91ce18c',
      '3ded3c0365fc3cf6d45b432008401fca0e0c8a352aabf0a9f1e0775221afc62d',
      '3b669a7534bf32fc17f70ea5c1eb5f4e2b270033e9fd5f5706de4ff88847775e',
      '314d95d6997f480dd089be1859a3c62cd25f27175c62cb24a47cd4cf45232e8e',
      'b31417475b245702fa2dfb7368df516fd61d6a5c6e684d1d4cd9cefa4cc644b3',
      'eb3d0389e048c80ddd12153b356c14ad4c98d25e238a4a6edd277762e5cb3d58',
      '6d9adfd9cece46955e1c5c7616107341b92aa665ea8796668ff89c70543e32bd',
      '9b96b0db981bc805a6c026f06283faeb6614599a1724489f49487ec4b645af2b',
      '6e30ecf42723b7c2a3a3ad78534ab68eaa27b45e5da339ebc7803115fa63a6ca',
      '5332342e49a1127fc9da0c3bc7cfe11612c638b2f082f4e907e4f6ad454d10cb',
      'd0bb8bc397cfbbf854549faade56c29bcbe6b5313f9b164b678ce70f01fcceab',
      '6999993f9e15f78ba88e2583d520993fd7b2df10c9193ffcb0c1d8fe2ec91110',
      '259fc0896f93f83679818a9dc8676a191366b323082fd893a9385b9ce22ee432',
      '9c1560f8c443c5680de4897a9e0eec48eade7fc28c461d2ddf73ced1c8554358',
      '0a0704993057e2704b5f9df25fd4c5afb9ae227a4804dbe5b789b46bb610bfa9',
      '58a8ab91c00dcadc85d4e816dd04dde9407ff0d02a427710a2be7cfb52067c2e',
      'dace2be37075709576f3def5065a52df124279fdceefc0b816203de395ffd79f',
      '478912acf91825fec728c90cb3c27b07c67f44508564504aa7e0b4d1f97b3711',
      '22451a64cd580ca5c9eb4621bdbfc60349807efb538eb26b16f03c8b300bf6ed',
      '55cb8c31933efa5cd2e2e8edaca6977c1552f4cae17579779af23bd8f3920ef6',
      'ae11bb119b2a06e45ed73b8e3e8f2c5a0b51d6ede0fa692b2cc9635c8237858e',
      '22c351abbc60e278a3f6311804b3b2b2a4a177ee0b6145a0bb6356f4104e110d',
      '3644c89045c02961fe161ab0fcd716f7727634932e5555b666b6cb42ecad9aa4',
      '2ed95dc1eea4842bb68f459a7af3d47cd4104a4f88510c402e0865de912f01f0',
      'cca95c8a6a27106bd0d63d2d084a0bad76da6d6dc188cf42d647a097a99a8d81',
      'b843c9d3cbae58e5971062f0f1db81543b15e0938ae4dbe7d287ed480d9606a9',
      '5bc306b6d191958a6bf10c011c345ee4bdb28e9a7cc7048be2847b94cf58aa7c',
      '53e7032c8aff40f3226f786848db9ade241b462cedb8760974b7299e76c6fd18',
      'dff63bd161bab969ff66cb5f50c588de813b9032a514c0d81500589ed4d52feb',
      '0718a736c8e2fd21394e1d7afb4d6523808a6d054bf6300509fda689b2d3072c',
      '12922900bc214975e184bbc19d5831f3ed672b46b72db9ef5b3910695f37b6bb',
      '8170b1ebc73775850a1b700e84642a5c93dda8fc7db95988cc373c4800c6e695',
      'c6b792bc417c6ab602169ba8d0a8c34d3c847f63916f91de18f5915faf489cf0',
      '098acac3ae298f573bb3e25784bc84537c028a881bc20f141c39da399ce64d85',
      'e7670efc9c0e3fce96f5868b5a8cc783f152612eb2944174c9d981fda0480cd4',
      '9d491b70f21b56a117fdc1faccb6fb8b3e5759c483fa8da9173ee5cd9487ab4b',
      '380ca0b045652a977ceea9270b0cee41417ceb1f7acd2d2745a77169e9eda4a3',
      '73e6d6059df5e7b40678532ab4de1ef5da1a1cac45c2101975be7c2ac73145d2',
      '2e094dd268fb1bedeac27a7f071476d7a7530e686d85a850fd9f595bf9820427',
      '56ef4adf92d78fce22805069bad4045726044d3485c2dfe7302195f9a1c6f1b2',
      '27cb7fa6b0966505272f15307726b33f4afb9f4efb6be1b1895f59dbefb04d38',
      '04f874399dae248b273549b78858c9bf0f55e468d847f8c418acaab571417bac',
      '4ad3e8b6fd974ea420f2c836db5d7a8866c37bf07f072fd9101d24852714e2f9',
      '70a5554d0ed8d36db9345e8b09d4f1f53a82b364430b7127cdf337a78a5f1d4a',
      '77b45d434c188b1cb564dff16ebde2a2eeb9e9e003f66a5a4f86af112a426985',
      '9c567fe09f4b2ee78c6a3c624531447b1cff7806a264ac5c940af28937d5fc3d',
      'd802130d910987e19968bbf69b504995a366fc2eabb56041c6fd962af156fd7f',
      'be227799b932429fa3bc47a13c00d6db73806f9e0c233c75082d87c996862e1d',
      '65b110a84219f2c3f723d129db6f3e36b8e0dad99dd820b4b5c9b82383f5ce80',
      '910eeb837354c85dc70b8a3921931cb95ca8a0f4c1dc68d8e29b21e205a9f668',
      'c99901870715caa0d445d255e7045afb0ffa2c5854acf2b8a8cf01f193606949',
      '4eec3e35408fc5e3f840baad54cc562b533e8b5f0433cd92e9391b92fa136ba6',
      'cf0d5848639d208d2cf0f343bca6a976a1aef4492da65b6d1c185f3543052020',
      'ae6940187c54cb0b07cf0fa879589a7ab355d27a4d9183f29b4333b403074fbe',
      '9b127e4141af32540dcf202fd58fa1447547744ddd6c9aca0f01ec6c47ecd739',
      '2d1351a1a4ed660a03374c76eddae318684a17385327b06eab9a5ad9aa5998e5',
      '5d878a82684eb09bb408c62469d3cd75fd8abf9415987f71938bbe6e33f2b445',
      '989a90d7b5aa1331029f566fc0ff12a7abecfe527f9e782dfe4f3858ef015d0e',
      'e10f68a3855e25f4ef645880504f895dd096a3a8ace4cf6a6f15a0248bec60d7',
      'fd7313ed6ca96d45f3f6879ab6cc44e8ef4dd51925577e41d28dbb2e0f969541',
      'dba408a955f4f8800a1786c0e4686b8c4d573ff97236e164573e4448284cf32b',
      '610b022f81ff762892c4e37eada237ed41b2f56dc66a23f62830be13ced32511',
      '3ac0c7c77735cb33c17d4c982d3a98244e2f4906fa5ad3f2b999cf9c1d8371ff',
      '5f9f9a0985b81a74adeabd9d70fe77aebc68b5921e8375d79051d52d5b938472',
      '9c50db69a4c134e12fe3890cad08705e51012fa7dc45e6ed256bdf7fd782b212',
      '642b5785feac51ce4e9afa72ac2c27fca4de6a86096c8594ee31941746732115',
      'c64d2dea7852f2632cfc59e70cd154848dab5d5d358559d22a3bcdf321f43eac',
      'a5ef12764aee406bf700bb1577c78b345c298137989c60fcd59c05e5fee43834',
      '2267bdbf61ce8b37ff9c3fb2aa6176c2c336edaec5897a505707af278182d275',
      '21918b58a92323771bcbe8f61af7982419573b7fbc07ca8732d9272e4138eec5',
      '78d7125c4200997e2955e5be23b6470dada39f194ddf8c3016801fdc729d2918',
    ])
    expect(Object.isFrozen(SCHEMA_MIGRATIONS)).toBe(true)
    expect(SCHEMA_MIGRATIONS.every(Object.isFrozen)).toBe(true)
    expect(SCHEMA_MIGRATIONS.every((migration) => Object.isFrozen(migration.implementationDependencies))).toBe(true)
    expect(SCHEMA_MIGRATIONS.find(({ version }) => version === 29)?.compatibilityHash)
      .toBe('24e4827e54d4b02508d14a12c0a84383b88136346a22e940828f2b7ca973e14b')
    expect(SCHEMA_MIGRATIONS.find(({ version }) => version === 37)?.compatibilityHash)
      .toBe('7d632353257b15ac1b8554393bd17c922f372f6262f63fdd5d94f899b5a92fca')
    expect(SCHEMA_MIGRATIONS.find(({ version }) => version === 39)?.compatibilityHash)
      .toBe('2dd8e4c1a0692b593877c7d1ee8438f94f912608c1b75070b66b3973b8333ec0')
    expect(SCHEMA_MIGRATIONS.find(({ version }) => version === 40)?.compatibilityHash)
      .toBe('de6e82f8dd76c9ea3e2d83076e0ca1b79498fc16e4c74d2987ef466c714f4af5')
  })

  it('repairs soft-delete columns for existing background asset libraries', async () => {
    const migration = SCHEMA_MIGRATIONS.find((item) => item.name === 'background_asset_soft_delete')
    const queries = []
    await migration.up({ query: async (sql) => queries.push(sql) })

    expect(queries).toEqual([
      'ALTER TABLE background_assets ADD COLUMN deleted_at TIMESTAMP NULL',
      'ALTER TABLE background_assets ADD COLUMN deleted_by VARCHAR(120) NULL',
      'ALTER TABLE background_assets ADD KEY idx_background_assets_deleted (deleted_at, updated_at)',
    ])
  })

  it('adds the click-effect binding columns to existing background libraries', async () => {
    const migration = SCHEMA_MIGRATIONS.find((item) => item.name === 'background_effect_bindings')
    const queries = []
    await migration.up({ query: async (sql) => queries.push(sql) })

    expect(queries).toEqual([
      'ALTER TABLE background_assets ADD COLUMN effect_beat INT UNSIGNED NULL',
      'ALTER TABLE background_assets ADD COLUMN effect_scene VARCHAR(32) NULL',
      'ALTER TABLE background_assets ADD KEY idx_background_assets_effect_beat (effect_beat, deleted_at, weight, id)',
    ])
  })

  it('creates resumable learning sessions and analyzable attempts', async () => {
    const migration = SCHEMA_MIGRATIONS.find((item) => item.name === 'learning_workspace')
    const queries = []
    await migration.up({ query: async (sql) => queries.push(sql) })

    expect(queries.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS learning_sessions'))).toBe(true)
    expect(queries.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS learning_attempts'))).toBe(true)
    expect(queries.some((sql) => sql.includes('FOREIGN KEY (session_id)'))).toBe(true)
  })

  it('adds adaptive review scheduling without copying learning content', async () => {
    const migration = SCHEMA_MIGRATIONS.find((item) => item.name === 'adaptive_learning_review_schedule')
    const queries = []
    await migration.up({ query: async (sql) => queries.push(sql) })

    expect(queries).toContain('ALTER TABLE learning_sessions ADD COLUMN next_review_at DATETIME NULL')
    expect(queries).toContain('ALTER TABLE learning_sessions ADD COLUMN review_interval_days INT UNSIGNED NULL')
    expect(queries.some((sql) => sql.includes('idx_learning_sessions_review'))).toBe(true)
  })

  it('creates privacy-safe feedback persistence tables', async () => {
    const migration = SCHEMA_MIGRATIONS.find((item) => item.name === 'feedback_persistence')
    const queries = []
    await migration.up({ query: async (sql) => queries.push(sql) })

    expect(queries.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS feedback_preferences'))).toBe(true)
    expect(queries.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS feedback_events'))).toBe(true)
    expect(queries.some((sql) => sql.includes('events_cleared_at DATETIME(3)'))).toBe(true)
    expect(queries.some((sql) => sql.includes('UNIQUE KEY uk_feedback_events_uid'))).toBe(true)
  })

  it('creates a content-free and idempotent feedback notification ledger', async () => {
    const migration = SCHEMA_MIGRATIONS.find((item) => item.name === 'feedback_notification_delivery_ledger')
    const queries = []
    await migration.up({ query: async (sql) => queries.push(sql) })

    expect(queries.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS feedback_notification_deliveries'))).toBe(true)
    expect(queries.some((sql) => sql.includes('UNIQUE KEY uk_feedback_notification_delivery'))).toBe(true)
    expect(queries.every((sql) => !sql.includes('note LONGTEXT'))).toBe(true)
  })

  it('adds explicit research design and intervention consent controls', async () => {
    const migration = SCHEMA_MIGRATIONS.find((item) => item.name === 'feedback_research_governance')
    const queries = []
    await migration.up({ query: async (sql) => queries.push(sql) })

    expect(queries).toContain('ALTER TABLE feedback_preferences ADD COLUMN allow_experimental_interventions TINYINT(1) NOT NULL DEFAULT 0')
    expect(queries).toContain("ALTER TABLE feedback_preferences ADD COLUMN research_design VARCHAR(30) NOT NULL DEFAULT 'off'")
  })

  it('opts existing installs out of the post-generation feedback prompt', async () => {
    const migration = SCHEMA_MIGRATIONS.find((item) => item.name === 'feedback_prompt_after_generation_opt_in')
    const queries = []
    await migration.up({ query: async (sql) => queries.push(sql) })

    expect(queries).toEqual([
      'UPDATE feedback_preferences SET prompt_after_generation = 0 WHERE prompt_after_generation <> 0',
    ])
  })

  it('creates normalized material relations and a rebuildable graph outbox', async () => {
    const migration = SCHEMA_MIGRATIONS.find((item) => item.name === 'material_relation_graph')
    const queries = []
    const connection = {
      query: async (sql) => {
        queries.push(sql)
        return [[]]
      },
      execute: async (sql) => {
        queries.push(sql)
        return [{ affectedRows: 1 }]
      },
    }
    await migration.up(connection)

    expect(queries.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS material_relation_types'))).toBe(true)
    expect(queries.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS material_relations'))).toBe(true)
    expect(queries.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS graph_projection_outbox'))).toBe(true)
    expect(queries.some((sql) => sql.includes("'rebuild', 'material-graph'"))).toBe(true)
  })

  it('creates independently scoped action counters', async () => {
    const migration = SCHEMA_MIGRATIONS.find((item) => item.name === 'scoped_action_counters')
    const queries = []
    await migration.up({ query: async (sql) => queries.push(sql) })

    expect(queries.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS action_counters'))).toBe(true)
    expect(queries.some((sql) => sql.includes('UNIQUE KEY uniq_action_counter_scope'))).toBe(true)
    expect(queries.some((sql) => sql.includes('config_revision'))).toBe(true)
    expect(queries.some((sql) => sql.includes('counter_epoch'))).toBe(true)
  })

  it('preserves existing timer semantics while adding explicit modes', async () => {
    const migration = SCHEMA_MIGRATIONS.find((item) => item.name === 'explicit_timer_modes')
    const queries = []
    await migration.up({ query: async (sql) => queries.push(sql) })

    expect(queries).toEqual([
      "ALTER TABLE timer_sessions ADD COLUMN timer_mode VARCHAR(16) NOT NULL DEFAULT 'countup'",
      "UPDATE timer_sessions SET timer_mode = 'open_ended' WHERE target_duration_ms IS NULL",
    ])
  })

  it('adds countdown completion and local feedback settings', async () => {
    const migration = SCHEMA_MIGRATIONS.find((item) => item.name === 'timer_completion_and_feedback')
    const queries = []
    await migration.up({ query: async (sql) => queries.push(sql) })

    expect(queries).toEqual([
      "ALTER TABLE timer_sessions ADD COLUMN completion_policy VARCHAR(16) NOT NULL DEFAULT 'manual'",
      'ALTER TABLE timer_runtime ADD COLUMN sound_enabled TINYINT(1) NOT NULL DEFAULT 0',
      'ALTER TABLE timer_runtime ADD COLUMN haptics_enabled TINYINT(1) NOT NULL DEFAULT 0',
    ])
  })

  it('adds material categories without moving existing libraries', async () => {
    const migration = SCHEMA_MIGRATIONS.find((item) => item.name === 'material_library_categories')
    const queries = []
    await migration.up({ query: async (sql) => queries.push(sql) })

    expect(queries.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS material_categories'))).toBe(true)
    expect(queries).toContain('ALTER TABLE material_groups ADD COLUMN category_id BIGINT UNSIGNED NULL')
    expect(queries).toContain('ALTER TABLE material_groups ADD COLUMN sort_order INT NOT NULL DEFAULT 0')
    expect(queries).toContain('ALTER TABLE material_groups ADD KEY idx_material_groups_category (category_id, sort_order, id)')
  })

  it('upgrades legacy display configs without rewriting stored material values', async () => {
    const migration = SCHEMA_MIGRATIONS.find((item) => item.name === 'material_rich_content_display')
    const updates = []
    await migration.up({
      query: async () => [[
        { id: 1, display_config_json: null },
        { id: 2, display_config_json: JSON.stringify({ version: 4, presetId: 'exam', markdown: { enabled: false, maxRenderChars: 30000 } }) },
        { id: 3, display_config_json: JSON.stringify({ version: 4, markdown: { maxRenderChars: 12345 } }) },
        { id: 4, display_config_json: JSON.stringify({ version: 5, markdown: { maxRenderChars: 30000 } }) },
      ]],
      execute: async (sql, params) => updates.push({ sql, params }),
    })

    expect(updates).toHaveLength(3)
    expect(updates.every(({ sql }) => sql.startsWith('UPDATE material_groups '))).toBe(true)
    const defaults = JSON.parse(updates[0].params[0])
    const legacyDefault = JSON.parse(updates[1].params[0])
    const customLimit = JSON.parse(updates[2].params[0])
    expect(defaults).toMatchObject({ version: 5, markdown: { maxRenderChars: 500000 } })
    expect(legacyDefault).toMatchObject({ version: 5, presetId: 'exam', markdown: { enabled: false, maxRenderChars: 500000 } })
    expect(customLimit).toMatchObject({ version: 5, markdown: { maxRenderChars: 12345 } })
  })
})
