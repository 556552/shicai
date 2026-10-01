import { expect } from '/Volumes/SANDISK ELE/UserData/Projects/未命名文件夹/random-token-studio/node_modules/@playwright/test/index.mjs';
const FIXTURE_DATE = '2026-06-25 00:00:00';
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';
const NESTED_MERMAID = [
    '流程说明',
    '',
    '    ```mermaid',
    '    flowchart TD',
    '      A["用户发起更换"] --> B["读取当前数据"]',
    '      B --> C["校验并写入历史"]',
    '      C --> D["更新当前器材"]',
    '    ```',
    '',
    '## 后续内容',
    '流程图之后的正文仍应正常显示。',
].join('\n');
const LARGE_FLOWCHART = `flowchart LR\n  ${Array.from({ length: 24 }, (_, index) => `N${index + 1}["阶段 ${String(index + 1).padStart(2, '0')} 处理"]`).join(' --> ')}`;
const MERMAID_GALLERY = [
    '# Mermaid 图型样式验收',
    '',
    '## 流程图',
    '```mermaid',
    LARGE_FLOWCHART,
    '```',
    '',
    '## 时序图',
    '```mermaid',
    'sequenceDiagram',
    '  participant U as 用户',
    '  participant C as 重新分配协调器',
    '  participant L as 消防资源列表接口',
    '  participant S as 资源扩展服务',
    '  U->>C: 提交重新分配请求',
    '  C->>L: 查询可用资源列表',
    '  L->>S: 同步资源',
    '  S-->>U: 返回处理结果',
    '```',
    '',
    '## 类图',
    '```mermaid',
    'classDiagram',
    '  class User {',
    '    +String name',
    '    +submit()',
    '  }',
    '  User --> Order',
    '```',
    '',
    '## 状态图',
    '```mermaid',
    'stateDiagram-v2',
    '  [*] --> Draft',
    '  Draft --> Review: 提交',
    '  Review --> Done: 通过',
    '```',
    '',
    '## 甘特图',
    '```mermaid',
    'gantt',
    '  title 发布计划',
    '  dateFormat YYYY-MM-DD',
    '  section 设计',
    '  原型 :done, a1, 2026-07-01, 2d',
    '  section 开发',
    '  实现 :active, a2, after a1, 3d',
    '```',
    '',
    '## 普通代码误判保护',
    '```text',
    'info.getDept()',
    '```',
].join('\n');
const SECTIONED_DETAIL = [
    '一、总体要求',
    '这是用于验证正文大标题切分的总体说明。'.repeat(6),
    '（一）执行原则',
    '这一层属于总体要求下的子标题，不应在大标题模式中单独拆出。'.repeat(4),
    '二、保障措施',
    '这里提前引用“三、验收要求”，但它只是正文，不是标题。',
    '这是用于验证随机候选展示的保障措施说明。'.repeat(7),
    '三、验收要求',
    '这是用于验证多条不重复随机生成的验收要求说明。'.repeat(7),
].join('\n');
const LONG_OUTLINE_COUNT = 40;
const LONG_OUTLINE_DETAIL = Array.from({ length: LONG_OUTLINE_COUNT }, (_, index) => [
    `## 长目录第 ${String(index + 1).padStart(2, '0')} 节`,
    '这一段用来把正文撑高，让当前目录项会滚出左侧列表。'.repeat(12),
].join('\n')).join('\n\n');
async function expectOverlayOnTop(page, selector) {
    const overlay = page.locator(selector);
    await expect(overlay).toBeVisible();
    const receivesPointerEvents = await overlay.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return Boolean(hit && element.contains(hit));
    });
    expect(receivesPointerEvents).toBe(true);
}
async function openFixtureLibrary(page) {
    const serviceAlert = page.getByRole('alert').filter({ hasText: '服务请求失败' });
    if (await serviceAlert.isVisible())
        await serviceAlert.getByRole('button', { name: '关闭' }).click();
    await page.locator('.material-library-card-main').filter({ hasText: '详情样例库' }).click();
    await expect(page.locator('.material-library-dialog')).toBeVisible();
}
function appData(itemCount = 4, showOutline = false, outlineMode) {
    const seedItems = [
        {
            id: 1,
            groupId: 1,
            itemType: 'text',
            title: null,
            value: SECTIONED_DETAIL,
            tags: ['详情'],
            enabled: true,
            weight: 1,
            contentHash: 'text-detail',
            assetCount: 0,
            createdAt: FIXTURE_DATE,
            updatedAt: FIXTURE_DATE,
        },
        {
            id: 2,
            groupId: 1,
            itemType: 'mixed',
            title: '图文素材',
            value: '图文素材详情需要按需读取附件，并且重复打开应命中缓存。',
            tags: ['图片'],
            enabled: true,
            weight: 1,
            contentHash: 'mixed-detail',
            assetCount: 2,
            createdAt: FIXTURE_DATE,
            updatedAt: FIXTURE_DATE,
        },
        {
            id: 3,
            groupId: 1,
            itemType: 'text',
            title: '用于验证很长标题不会挤压详情正文的素材标题'.repeat(8),
            value: NESTED_MERMAID,
            tags: ['Markdown'],
            enabled: true,
            weight: 1,
            contentHash: 'markdown-detail',
            assetCount: 0,
            importSessionId: 7,
            sourceMeta: { sourceFileName: '文本导入.md', pageNumber: 1 },
            createdAt: FIXTURE_DATE,
            updatedAt: FIXTURE_DATE,
        },
        {
            id: 4,
            groupId: 1,
            itemType: 'text',
            title: 'Mermaid 图型样式验收',
            value: MERMAID_GALLERY,
            tags: ['Markdown', 'Mermaid'],
            enabled: true,
            weight: 1,
            contentHash: 'mermaid-gallery',
            assetCount: 0,
            createdAt: FIXTURE_DATE,
            updatedAt: FIXTURE_DATE,
        },
        {
            id: 5,
            groupId: 1,
            itemType: 'text',
            title: '空正文素材',
            value: '',
            tags: [],
            enabled: true,
            weight: 1,
            contentHash: 'empty-detail',
            assetCount: 0,
            createdAt: FIXTURE_DATE,
            updatedAt: FIXTURE_DATE,
        },
        {
            id: 6,
            groupId: 1,
            itemType: 'text',
            title: '超长目录素材',
            value: LONG_OUTLINE_DETAIL,
            tags: ['详情'],
            enabled: true,
            weight: 1,
            contentHash: 'long-outline-detail',
            assetCount: 0,
            createdAt: FIXTURE_DATE,
            updatedAt: FIXTURE_DATE,
        },
    ];
    const items = [
        ...seedItems.slice(0, itemCount),
        ...Array.from({ length: Math.max(0, itemCount - seedItems.length) }, (_, index) => ({
            ...seedItems[0],
            id: seedItems.length + index + 1,
            contentHash: `virtual-text-${index + 1}`,
        })),
    ];
    return {
        dbConfig: { host: '127.0.0.1', port: 3306, user: 'root', password: '', database: 'test' },
        status: { ok: true, message: 'fixture' },
        settings: {
            defaultGroupId: 1,
            defaultAllowRepeat: true,
            defaultOutputFormat: 'lines',
            autoDeduplicate: true,
            includeIndex: true,
            resultDisplayMode: 'auto',
            resultDensity: 'standard',
            theme: 'system',
            language: 'zh-CN',
            memoryEnabled: true,
            memoryAutoAddHistory: false,
            memoryNotifyTime: '19:00',
            memoryMaxDailyReviews: 50,
            memoryDesiredRetention: 0.9,
        },
        groups: [{
                id: 1,
                name: '详情样例库',
                displayConfig: {
                    version: 2,
                    presetId: 'workflow',
                    defaultMode: 'auto',
                    preferReaderForLongText: true,
                    forceRawWhenLowConfidence: false,
                    actionWords: [],
                    resultWords: [],
                    fieldLabels: [],
                    fieldMappings: [],
                    templates: {},
                    reader: {
                        fontScale: 'standard',
                        lineHeight: 'standard',
                        highlightKeywords: ['详情'],
                        ...(outlineMode ? { outlineMode } : { showOutline }),
                    },
                    featureFlags: { diagnostics: false, visualScoring: false, worker: false, safeRenderer: true },
                },
                createdAt: FIXTURE_DATE,
                updatedAt: FIXTURE_DATE,
                itemCount: items.length,
                enabledCount: items.length,
            }],
        activeGroupId: 1,
        items,
        materialPage: { total: items.length, limit: 120, offset: 0, hasMore: false },
        history: [],
        historyPage: { total: 0, limit: 100, offset: 0, hasMore: false },
        presets: [],
        quoteGroups: [{ id: 1, name: '默认语录库', createdAt: FIXTURE_DATE, updatedAt: FIXTURE_DATE, itemCount: 0 }],
        quoteItems: [],
        tagStats: [],
        memory: {
            summary: {
                totalPlans: 0,
                totalReviews: 0,
                reviewedCount: 0,
                pendingCount: 0,
                dueCount: 0,
                overdueCount: 0,
                todayDueCount: 0,
                leechCount: 0,
                recallRate: 0,
                completionRate: 0,
                shouldNotify: false,
                notificationDate: '',
                notificationText: '',
            },
            dueReviews: [],
            upcomingReviews: [],
            dayCounts: [],
        },
    };
}
async function mockApp(page, options = {}) {
    const data = appData(options.itemCount, options.showOutline, options.outlineMode);
    if (options.theme)
        data.settings.theme = options.theme;
    let detailRequests = 0;
    let versionRequests = 0;
    let delayedFirstDetail = false;
    let delayedFirstVersions = false;
    const historyRequests = [];
    const serverRandomRequests = [];
    const backgroundPage = {
        items: [],
        total: 0,
        limit: 80,
        offset: 0,
        hasMore: false,
        summary: { total: 0, enabledCount: 0, disabledCount: 0, totalWeight: 0 },
    };
    await page.route('**/api/access_status', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ required: false, authenticated: true }) }));
    await page.route('**/api/load_app_data', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
    await page.route('**/api/load_app_resources', (route) => route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
            resources: {
                history: { history: data.history, historyPage: data.historyPage },
                materials: { activeGroupId: data.activeGroupId, categories: [], groups: data.groups, items: data.items, materialPage: data.materialPage },
                memory: { memory: data.memory },
                quotes: { quoteGroups: data.quoteGroups, quoteItems: data.quoteItems, quoteItemsTotal: 0, quoteItemsTruncated: false },
                settings: { presets: data.presets, settings: data.settings },
                tags: { tagStats: data.tagStats },
            },
            versions: { history: 1, materials: 1, memory: 1, quotes: 1, settings: 1, tags: 1 },
        }),
    }));
    await page.route('**/api/load_material_page', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: data.items, total: data.items.length, limit: 120, offset: 0, hasMore: false }) }));
    await page.route('**/api/load_items_for_groups', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data.items) }));
    await page.route('**/api/load_history_page', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: [], total: 0, limit: 100, offset: 0, hasMore: false }) }));
    await page.route('**/api/list_import_sessions', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }));
    await page.route('**/api/load_recycle_bin', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }));
    await page.route('**/api/load_operation_journal', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }));
    await page.route('**/api/ops_status', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, service: 'fixture', startedAt: FIXTURE_DATE, time: FIXTURE_DATE, uptimeSeconds: 1, database: { ok: true }, disk: { ok: true }, backup: null }) }));
    await page.route('**/api/list_background_assets', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(backgroundPage) }));
    await page.route('**/api/pick_background_asset', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(null) }));
    await page.route('**/api/save_app_settings', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }));
    await page.route('**/api/save_generation_history', (route) => {
        historyRequests.push(route.request().postDataJSON());
        route.fulfill({
            contentType: 'application/json',
            body: JSON.stringify({ historyId: historyRequests.length, data }),
        });
    });
    await page.route('**/api/generate_random_selection', (route) => {
        const payload = route.request().postDataJSON();
        serverRandomRequests.push(payload);
        const candidates = payload.candidates ?? [];
        const count = Math.max(1, Number(payload.rule?.count) || 1);
        route.fulfill({
            contentType: 'application/json',
            body: JSON.stringify({
                itemIds: Array.from({ length: count }, (_, index) => candidates[index % candidates.length]?.id),
                meta: {
                    algorithm: 'weighted-v4',
                    generatedAt: new Date().toISOString(),
                    engine: 'server',
                    rng: payload.rule?.seed ? 'seeded' : 'crypto',
                    allowRepeat: true,
                    weightMode: 'equal',
                    fairnessMode: 'off',
                    excludeScope: 'itemId',
                    mixedMode: false,
                    candidateCount: candidates.length,
                    uniqueCandidateCount: candidates.length,
                    sourceGroupCount: 1,
                    diagnostics: {},
                },
                diagnostics: {},
            }),
        });
    });
    await page.route('**/api/load_history_detail', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ text: '', payload: null, assets: [] }) }));
    await page.route('**/api/record_display_observation', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true }) }));
    await page.route('**/api/get_material_detail', (route) => {
        detailRequests += 1;
        // get_material_detail 是幂等读请求；首次操作的三次自动尝试均失败后才展示手动重试入口。
        if (options.failFirstDetail && detailRequests <= 3) {
            route.fulfill({
                status: 500,
                contentType: 'application/json',
                body: JSON.stringify({ error: '附件读取失败' }),
            });
            return;
        }
        const fulfillDetail = () => {
            const payload = route.request().postDataJSON();
            const item = data.items.find((entry) => entry.id === payload.id) ?? data.items[1];
            return route.fulfill({
                contentType: 'application/json',
                body: JSON.stringify({
                    item,
                    assets: item.assetCount
                        ? [{
                                id: 1,
                                itemId: item.id,
                                fileName: 'detail.png',
                                mimeType: 'image/png',
                                fileSize: 68,
                                sortOrder: 0,
                                dataUrl: options.imageDataUrl ?? TINY_PNG,
                            }, {
                                id: 2,
                                itemId: item.id,
                                fileName: 'detail-2.png',
                                mimeType: 'image/png',
                                fileSize: 68,
                                sortOrder: 1,
                                dataUrl: options.imageDataUrl ?? TINY_PNG,
                            }]
                        : [],
                    sourceArtifact: options.invalidSourceArtifact ? {
                        schemaVersion: 1,
                        sourceKind: 'manual-edit',
                        captureMode: 'manual-edit',
                        capturedAt: FIXTURE_DATE,
                        primaryMimeType: 'text/plain',
                        parts: [],
                        files: [],
                        revision: 1,
                        manifestSha256: 'invalid-fixture',
                        byteLength: 0,
                        createdAt: FIXTURE_DATE,
                        integrityVerified: false,
                    } : undefined,
                }),
            });
        };
        const payload = route.request().postDataJSON();
        if (options.delayFirstDetail && payload.id === 1 && !delayedFirstDetail) {
            delayedFirstDetail = true;
            setTimeout(() => { void fulfillDetail().catch(() => undefined); }, 500);
            return;
        }
        void fulfillDetail();
    });
    await page.route('**/api/load_material_versions', (route) => {
        versionRequests += 1;
        const payload = route.request().postDataJSON();
        const targetId = Number(payload.targetId) || 0;
        const fulfillVersions = () => route.fulfill({
            contentType: 'application/json',
            body: JSON.stringify([{
                    id: targetId * 100,
                    targetType: 'material_item',
                    targetId,
                    action: 'update',
                    operationKey: null,
                    actorLabel: `素材 ${targetId} 的版本`,
                    before: null,
                    after: null,
                    createdAt: FIXTURE_DATE,
                }]),
        });
        if (options.delayFirstVersions && targetId === 1 && !delayedFirstVersions) {
            delayedFirstVersions = true;
            setTimeout(() => { void fulfillVersions().catch(() => undefined); }, 800);
            return;
        }
        void fulfillVersions();
    });
    return {
        detailRequestCount: () => detailRequests,
        historyRequestCount: () => historyRequests.length,
        lastHistoryRequest: () => historyRequests.at(-1),
        serverRandomRequestCount: () => serverRandomRequests.length,
        versionRequestCount: () => versionRequests,
    };
}
export { mockApp, appData, openFixtureLibrary, SECTIONED_DETAIL };
