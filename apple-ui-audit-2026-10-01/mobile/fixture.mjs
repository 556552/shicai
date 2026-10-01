import { expect } from "/Volumes/SANDISK ELE/UserData/Projects/\u672A\u547D\u540D\u6587\u4EF6\u5939/random-token-studio/node_modules/@playwright/test/index.mjs";
const createdAt = "2026-06-27 09:00:00";
function workspaceModuleButton(page, module) {
  return page.locator(`[data-workspace-module="${module}"]`);
}
async function openWorkspaceModule(page, module) {
  const button = workspaceModuleButton(page, module);
  if (!await button.count()) await page.locator(".module-nav-more-toggle").click();
  await button.click();
}
async function openInspector(page) {
  const inspector = page.locator("#workspace-inspector");
  if (!await inspector.isVisible()) await page.getByRole("button", { name: "\u6253\u5F00\u68C0\u67E5\u5668", exact: true }).click();
  await expect(inspector).toBeVisible();
}
function appData() {
  const items = Array.from({ length: 18 }, (_, index) => ({
    id: index + 1,
    groupId: index % 3 + 1,
    itemType: "text",
    title: `\u539F\u751F\u9A8C\u6536\u7D20\u6750 ${index + 1}`,
    value: `\u8FD9\u662F\u7528\u4E8E\u539F\u751F\u89C6\u89C9\u9A8C\u6536\u7684\u7D20\u6750\u5185\u5BB9 ${index + 1}\uFF0C\u5305\u542B\u957F\u6587\u672C\u3001\u4E2D\u6587\u6807\u70B9\u548C\u53EF\u8BFB\u6027\u68C0\u67E5\u3002`,
    tags: ["native", "visual"],
    enabled: true,
    weight: 1,
    contentHash: `native-${index + 1}`,
    assetCount: 0,
    createdAt,
    updatedAt: createdAt
  }));
  const groups = [
    { id: 1, name: "\u9ED8\u8BA4\u7D20\u6750\u5E93", itemCount: 6 },
    { id: 2, name: "\u9AD8\u9891\u8003\u70B9", itemCount: 6 },
    { id: 3, name: "\u6838\u5FC3\u65B9\u6CD5", itemCount: 6 }
  ].map((group) => ({ ...group, createdAt, updatedAt: createdAt }));
  const history = Array.from({ length: 4 }, (_, index) => ({
    id: index + 1,
    groupId: 1,
    groupName: "\u9ED8\u8BA4\u7D20\u6750\u5E93",
    sourceLabel: "\u9ED8\u8BA4\u7D20\u6750\u5E93",
    countRequested: 100,
    allowRepeat: false,
    outputFormat: "lines",
    includeIndex: true,
    favorite: index === 0,
    ruleSnapshot: null,
    hasMedia: false,
    resultPreview: `\u5386\u53F2\u7ED3\u679C ${index + 1}\uFF1A\u7528\u4E8E\u68C0\u67E5\u5217\u8868\u3001\u5361\u7247\u548C Inspector \u7684\u5E03\u5C40\u3002`.repeat(18),
    resultLength: 756,
    createdAt
  }));
  const memoryReview = {
    id: 1,
    planId: 1,
    historyId: 1,
    stage: 1,
    intervalMinutes: 10,
    intervalLabel: "10 \u5206\u949F",
    dueAt: createdAt,
    status: "pending",
    reviewedAt: null,
    postponedUntil: null,
    effectiveDueAt: createdAt,
    groupId: 1,
    groupName: "\u9ED8\u8BA4\u7D20\u6750\u5E93",
    sourceLabel: "\u9ED8\u8BA4\u7D20\u6750\u5E93",
    countRequested: 100,
    outputFormat: "lines",
    includeIndex: true,
    memoryState: "learning",
    difficulty: 5,
    stabilityDays: 1,
    desiredRetention: 0.9,
    reviewCount: 1,
    lapseCount: 0,
    algorithmVersion: "fixture",
    retrievability: 90,
    rating: null,
    resultPreview: "\u4E3B\u52A8\u56DE\u5FC6\u9A8C\u6536\u5185\u5BB9\uFF1A\u9700\u8981\u4FDD\u6301\u5361\u7247\u3001\u6307\u6807\u3001\u64CD\u4F5C\u6309\u94AE\u548C\u9884\u89C8\u6587\u672C\u7684\u7A33\u5B9A\u5E03\u5C40\u3002".repeat(12),
    resultLength: 480,
    historyCreatedAt: createdAt
  };
  return {
    dbConfig: { host: "127.0.0.1", port: 3306, user: "root", password: "", database: "native_visual" },
    status: { ok: true, message: "fixture" },
    settings: {
      defaultGroupId: 1,
      defaultAllowRepeat: true,
      defaultOutputFormat: "lines",
      autoDeduplicate: true,
      includeIndex: true,
      resultDisplayMode: "auto",
      resultDensity: "standard",
      theme: "system",
      language: "zh-CN",
      memoryEnabled: true,
      memoryAutoAddHistory: true,
      memoryNotifyTime: "19:00",
      memoryMaxDailyReviews: 50,
      memoryDesiredRetention: 0.9
    },
    groups,
    activeGroupId: 1,
    items,
    materialPage: { total: items.length, limit: 60, offset: 0, hasMore: false },
    history,
    historyPage: { total: history.length, limit: 60, offset: 0, hasMore: false },
    presets: [],
    quoteGroups: [{ id: 1, name: "\u9ED8\u8BA4\u8BED\u5F55\u5E93", createdAt, updatedAt: createdAt, itemCount: 1 }],
    quoteItems: [{ id: 1, groupId: 1, value: "\u5148\u6A21\u4EFF\u7CFB\u7EDF\uFF0C\u518D\u62BD\u8C61\u6210\u4EA7\u54C1\u81EA\u5DF1\u7684\u8BED\u8A00\u3002", tags: [], enabled: true, weight: 1, pinned: true, createdAt, updatedAt: createdAt }],
    tagStats: [],
    memory: {
      summary: {
        totalPlans: 2,
        totalReviews: 3,
        reviewedCount: 1,
        pendingCount: 1,
        dueCount: 1,
        overdueCount: 0,
        todayDueCount: 1,
        leechCount: 0,
        recallRate: 0.9,
        completionRate: 0.5,
        shouldNotify: false,
        notificationDate: "",
        notificationText: ""
      },
      dueReviews: [memoryReview],
      upcomingReviews: [{ ...memoryReview, id: 2, effectiveDueAt: "2026-06-28 19:00:00" }],
      dayCounts: [{ date: "2026-06-27", count: 1 }]
    }
  };
}
function paged(items) {
  return { items, total: items.length, limit: 60, offset: 0, hasMore: false };
}
async function mockApp(page, data = appData()) {
  const importSessions = [{
    id: 1,
    sessionKey: "native-import",
    targetGroupId: 1,
    targetGroupName: "\u9ED8\u8BA4\u7D20\u6750\u5E93",
    status: "completed",
    sourceType: "markdown",
    sourceFileName: "native.md",
    sourceFileSize: 2048,
    sourceFileHash: "native-hash",
    config: null,
    targetPolicy: null,
    priority: 0,
    lockedBy: null,
    lockedAt: null,
    heartbeatAt: null,
    nextRetryAt: null,
    retryCount: 0,
    totalCount: 3,
    preparedCount: 3,
    uploadedCount: 3,
    savedCount: 3,
    skippedCount: 0,
    failedCount: 0,
    estimatedBytes: 2048,
    checkpoint: null,
    errorMessage: "",
    startedAt: createdAt,
    completedAt: createdAt,
    deletedAt: null,
    createdAt,
    updatedAt: createdAt,
    items: []
  }];
  const backgroundPage = {
    items: [{
      id: 1,
      title: "\u5B89\u9759\u7EB8\u8272",
      fileName: "quiet-paper.webp",
      mimeType: "image/webp",
      fileSize: 512,
      contentHash: "native-background-1",
      palette: null,
      tags: [],
      weight: 1,
      enabled: true,
      motionPreset: "still",
      url: "/background-assets/1",
      thumbnailUrl: "/background-assets/1/thumbnail",
      createdAt,
      updatedAt: createdAt
    }],
    total: 1,
    limit: 60,
    offset: 0,
    hasMore: false,
    summary: { total: 1, enabledCount: 1, disabledCount: 0, totalWeight: 1 }
  };
  await page.route("**/api/*", (route) => {
    const command = new URL(route.request().url()).pathname.split("/").pop();
    const respond = (body) => route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    if (command === "access_status") return respond({ required: false, authenticated: true });
    if (command === "load_app_data" || command === "save_app_settings") return respond(data);
    if (command === "load_action_counter") {
      return respond({
        actionWords: ["\u70B9\u51FB", "\u51B2\u51FB", "\u7A7F\u8D8A"],
        animationEnabled: true,
        clickCount: 12,
        configRevision: 1,
        counterEpoch: 1,
        createdAtMs: 1,
        effectPreset: "float",
        hapticEnabled: false,
        lastClickedAtMs: null,
        note: "\u70B9\u51FB\u8BA1\u6570",
        scopeKey: "topbar",
        scopeType: "global",
        updatedAtMs: 1
      });
    }
    if (command === "load_material_page") return respond(paged(data.items));
    if (command === "get_material_detail") {
      const payload = route.request().postDataJSON();
      const item = data.items.find((entry) => entry.id === payload.id) ?? data.items[0];
      return respond({ item, assets: [] });
    }
    if (command === "load_history_page") return respond(paged(data.history));
    if (command === "load_config_templates") return respond([]);
    if (command === "load_learning_overview") {
      return respond({
        activeSession: null,
        recentSessions: [],
        stats: { todayMinutes: 0, completedSessions: 0, attemptCount: 0, averageScore: 0, confidenceGap: 0, hintRate: 0, weakErrors: [] }
      });
    }
    if (command === "load_tag_center") return respond({ tags: [], total: 0 });
    if (command === "list_auto_tag_rules") return respond([]);
    if (command === "load_open_capabilities") {
      return respond({ settings: { webhook: { enabled: false, url: "", secret: "", events: [] } } });
    }
    if (command === "load_analytics_report") {
      return respond({
        generatedAt: createdAt,
        rangeDays: 90,
        materialGrowth: [],
        importSuccess: { totals: { status: null, sessions: 0, totalCount: 0, savedCount: 0, skippedCount: 0, failedCount: 0, attemptedCount: 0, successRate: 0 }, byStatus: [], trend: [] },
        randomHits: [],
        tagUsage: [],
        memoryAccuracy: { trend: [], overall: { total: 0, correct: 0, again: 0, accuracy: 0 } },
        quoteClicks: [],
        historyFrequency: { trend: [], byHour: [], byGroup: [] },
        libraryPerformance: []
      });
    }
    if (command === "list_import_sessions") return respond(importSessions);
    if (command === "check_import_capacity") {
      return respond({ ok: true, freeBytes: 1e9, totalBytes: 2e9, stagingBytes: 0, requiredBytes: 0, watermarkBytes: 0, warning: "" });
    }
    if (command === "create_import_session") {
      const payload = route.request().postDataJSON();
      return respond({ ...importSessions[0], ...payload, id: 99, items: [], targetGroupName: "\u9ED8\u8BA4\u7D20\u6750\u5E93" });
    }
    if (command === "update_import_session") {
      const payload = route.request().postDataJSON();
      return respond({ ...importSessions[0], ...payload, id: 99, items: [], targetGroupName: "\u9ED8\u8BA4\u7D20\u6750\u5E93" });
    }
    if (command === "enqueue_import_session") {
      return respond({ ...importSessions[0], id: 99, status: "queued", items: [], targetGroupName: "\u9ED8\u8BA4\u7D20\u6750\u5E93" });
    }
    if (command === "upsert_import_items") return respond({ ok: true, message: "fixture" });
    if (command === "list_background_assets") return respond(backgroundPage);
    if (command === "load_recycle_bin" || command === "load_operation_journal") return respond([]);
    if (command === "load_search_index_status") {
      return respond({
        status: "ready",
        documentVersion: "1",
        modelKey: "fixture-model",
        generation: 1,
        pendingCount: 0,
        lastSuccessAt: createdAt,
        lastError: null,
        updatedAt: createdAt,
        enabled: true,
        embedding: { provider: "fixture", model: "fixture-embed", dimensions: 8, allowDownload: false },
        rerank: { provider: "fixture", model: "fixture-rerank" },
        indexHistory: true,
        maximumExactVectors: 1e3,
        counts: { documents: 1, chunks: 1, embeddings: 1 }
      });
    }
    if (command === "load_app_resources") {
      const payload = route.request().postDataJSON();
      const slices = {
        history: { history: data.history, historyPage: data.historyPage },
        materials: { activeGroupId: data.activeGroupId, groups: data.groups, items: data.items, materialPage: data.materialPage },
        memory: { memory: data.memory },
        quotes: {
          quoteGroups: data.quoteGroups,
          quoteItems: data.quoteItems,
          quoteItemsTotal: data.quoteItems.length,
          quoteItemsTruncated: false
        },
        settings: { presets: data.presets, settings: data.settings },
        tags: { tagStats: data.tagStats }
      };
      const resources = {};
      const versions = {};
      for (const name of payload.resources ?? Object.keys(slices)) {
        if (!(name in slices)) continue;
        resources[name] = slices[name];
        versions[name] = 1;
      }
      return respond({ resources, versions });
    }
    if (command === "ops_status") return respond({ ok: true, service: "fixture", startedAt: createdAt, time: createdAt, uptimeSeconds: 1, database: { ok: true }, disk: { ok: true }, backup: { ok: true } });
    if (command === "load_history_detail") {
      return respond({
        text: data.history[0].resultPreview,
        payload: {
          version: 2,
          sequence: [1],
          items: {
            1: {
              itemId: 1,
              groupId: 1,
              itemType: "image",
              title: "\u9ED8\u8BA4\u7D20\u6750\u5E93",
              text: "",
              assetIds: [1]
            }
          }
        },
        assets: [{
          id: 1,
          itemId: 1,
          fileName: "memory.webp",
          mimeType: "image/webp",
          fileSize: 128,
          sortOrder: 0,
          sourceMeta: null,
          dataUrl: "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 320 180%22%3E%3Crect width=%22320%22 height=%22180%22 fill=%22%230b5ea8%22/%3E%3Ctext x=%2218%22 y=%2240%22 fill=%22white%22 font-size=%2220%22%3EMemory%3C/text%3E%3C/svg%3E",
          url: null,
          thumbnailUrl: null
        }]
      });
    }
    if (command === "load_quote_page") {
      const { searchTerm = "", offset = 0, limit = 100 } = route.request().postDataJSON();
      const quotes = data.quoteItems.filter((quote) => quote.value.includes(searchTerm));
      return respond({
        items: quotes.slice(offset, offset + limit),
        total: quotes.length,
        offset,
        limit,
        hasMore: offset + limit < quotes.length,
        groupTotal: data.quoteItems.length,
        enabledCount: data.quoteItems.filter((quote) => quote.enabled).length,
        totalWeight: data.quoteItems.reduce((total, quote) => total + quote.weight, 0),
        pinnedCount: data.quoteItems.filter((quote) => quote.pinned).length,
        tags: []
      });
    }
    if (command === "pick_background_asset") return respond(null);
    return respond({ ok: true, message: "fixture", data });
  });
}
async function openApp(page, data = appData()) {
  await mockApp(page, data);
  await page.addInitScript(() => {
    window.localStorage.setItem("random-token-studio-workspace-module", "generator");
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".workspace, .app-error-fallback").first()).toBeVisible({ timeout: 15e3 });
  await expect(page.locator(".app-error-fallback")).toHaveCount(0);
  await expect(page.locator(".workspace")).toBeVisible();
}
export {
  appData,
  mockApp,
  openApp
};
