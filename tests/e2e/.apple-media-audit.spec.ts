import { expect, test, type Page } from '@playwright/test'

const fixtureValues = [
  '33 知识库 管理事故案例、模板、法规、风险源、MSDS 新增知识、分类、查询、引用 形成知识资料库 支撑业务复用和学习',
  '编号\t模块\t动作\t结果\n33\t知识库\t查询\t形成知识资料库',
  '问题：如何处理登录失败？\n答案：先检查账号状态，再查看错误日志和请求 ID，最后确认网络和数据库连接。',
  '[2026-06-25 08:00:00] INFO request completed id=abc status=200 duration=18ms',
  '这是一段用于验证长文本展示的内容。它包含多个段落、中文标点、英文 token 和数字 12345，用来检查 reader 模式换行和按钮位置。'.repeat(8),
]

function appData(values = fixtureValues) {
  const items = Array.from({ length: 1200 }, (_, index) => ({
    id: index + 1,
    groupId: 1,
    itemType: 'text',
    title: null,
    value: values[index % values.length],
    tags: [],
    enabled: true,
    weight: 1,
    contentHash: `visual-${index + 1}`,
    assetCount: 0,
    createdAt: '2026-06-25 00:00:00',
    updatedAt: '2026-06-25 00:00:00',
  }))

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
      theme: 'light',
      language: 'zh-CN',
      memoryEnabled: true,
      memoryAutoAddHistory: false,
      memoryNotifyTime: '19:00',
      memoryMaxDailyReviews: 50,
      memoryDesiredRetention: 0.9,
    },
    groups: [{
      id: 1,
      name: '学习方法与复习（演示）',
      createdAt: '2026-06-25 00:00:00',
      updatedAt: '2026-06-25 00:00:00',
      itemCount: items.length,
    }],
    activeGroupId: 1,
    items,
    history: [],
    presets: [],
    quoteGroups: [{ id: 1, name: '默认语录库', createdAt: '2026-06-25 00:00:00', updatedAt: '2026-06-25 00:00:00', itemCount: 0 }],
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
  }
}

async function mockApp(page: Page, values = fixtureValues) {
  const data = appData(values)
  const diagnostics = {
    inputCount: data.items.length,
    disabledCount: 0,
    emptyValueCount: 0,
    zeroWeightCount: 0,
    groupRatioExcludedCount: 0,
    previousExcludedCount: 0,
    fairnessExcludedCount: 0,
    effectiveCandidateCount: data.items.length,
    uniqueCandidateCount: data.items.length,
  }
  await page.route('**/api/access_status', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ required: false, authenticated: true }) }),
  )
  await page.route('**/api/load_app_data', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) }),
  )
  await page.route('**/api/load_material_page', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: data.items, total: data.items.length, limit: data.items.length, offset: 0, hasMore: false }) }),
  )
  await page.route('**/api/load_config_templates', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
  )
  await page.route('**/api/load_open_capabilities', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ settings: { webhook: { enabled: false, url: '', secret: '', events: [] } } }) }),
  )
  for (const command of ['list_import_sessions', 'load_recycle_bin', 'load_operation_journal']) {
    await page.route(`**/api/${command}`, (route) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) }),
    )
  }
  await page.route('**/api/save_app_settings', (route) => {
    data.settings = { ...data.settings, ...route.request().postDataJSON().settings }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) })
  })
  await page.route('**/api/save_generation_history', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ historyId: 1, data }) }),
  )
  await page.route('**/api/generate_random_selection', async (route) => {
    const body = (() => {
      try {
        return route.request().postDataJSON() as { rule?: { count?: number } }
      } catch {
        return {}
      }
    })()
    const count = Math.max(1, Math.min(1000, Number(body.rule?.count ?? 1000)))
    const selections = Array.from({ length: count }, (_, index) => {
      const item = data.items[index % data.items.length]
      return {
        id: item.id,
        groupId: item.groupId,
        uniqueKey: item.contentHash,
        value: item.value,
        weight: item.weight,
        item,
        baseWeight: item.weight,
        effectiveWeight: item.weight,
        fairnessMultiplier: 1,
      }
    })
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        selections,
        values: selections.map((selection) => selection.value),
        itemIds: selections.map((selection) => selection.id),
        meta: {
          algorithm: 'fixture',
          generatedAt: '2026-06-25 00:00:00',
          engine: 'server',
          rng: 'seeded',
          allowRepeat: true,
          weightMode: 'itemWeight',
          fairnessMode: 'off',
          excludeScope: 'material',
          mixedMode: false,
          candidateCount: data.items.length,
          uniqueCandidateCount: data.items.length,
          sourceGroupCount: 1,
          seed: 'visual-regression',
          excludePreviousResult: false,
          poolHash: 'fixture',
          poolSnapshot: { sampleSize: data.items.length, truncatedCount: 0, totalEffectiveWeight: data.items.length, items: [] },
          diagnostics,
        },
        diagnostics,
      }),
    })
  })
  await page.route('**/api/load_items_for_groups', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify(data.items) }),
  )
  await page.route('**/api/load_history_detail', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ text: '', payload: null, assets: [] }) }),
  )
  await page.route('**/api/record_display_observation', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true }) }),
  )
  await page.route('**/api/pick_background_asset', (route) =>
    route.fulfill({ contentType: 'application/json', body: 'null' }),
  )
}

async function openGenerator(page: Page, values = fixtureValues) {
  await mockApp(page, values)
  await page.goto('/')
  await expect(page.locator('.app-shell.app-ready')).toBeVisible()
  const generatorNavButton = page.locator('[data-workspace-module="generator"]')
  if (await generatorNavButton.isVisible({ timeout: 5000 }).catch(() => false)) {
    await generatorNavButton.click()
  } else {
    await page.locator('.mobile-nav').getByRole('button', { name: '生成' }).click()
  }
  const inspector = page.locator('.module-inspector-generator')
  if (!(await inspector.isVisible())) {
    const trigger = page.getByRole('button', { name: '打开检查器', exact: true })
    if (await trigger.isVisible()) await trigger.click()
    else {
      await page.getByRole('button', { name: '更多操作', exact: true }).click()
      await page.locator('.topbar-more-menu').getByRole('button', { name: '检查器', exact: true }).click()
    }
  }
  await expect(page.locator('.module-inspector-generator')).toBeVisible()
}

async function configureDeterministicGeneration(page: Page) {
  const generatorInspector = page.locator('.module-inspector-generator')
  await page.getByTestId('generation-count').fill('1000')
  await generatorInspector.getByTestId('generation-advanced-toggle').click()
  await generatorInspector.getByTestId('generation-fixed-seed').fill('visual-regression')
  await generatorInspector.getByRole('button', { name: '关闭检查器', exact: true }).click()
  await expect(generatorInspector).toBeHidden()
}

async function submitGeneration(page: Page) {
  await page.getByTestId('generation-submit').click()
}

async function waitForGeneratedResults(page: Page) {
  const results = page.getByTestId('generation-results')
  await expect(results.locator('.media-result-box')).toBeVisible()
  await expect(page.locator('.result-row-editor')).toHaveCount(0)
  for (let index = 0; index < 6; index += 1) {
    const loadMore = page.getByRole('button', { name: /继续加载/ })
    if (!(await loadMore.isVisible())) break
    await loadMore.click()
  }
}

async function openFullscreenResults(page: Page) {
  const noticeClose = page.locator('.system-status-notice').getByTitle('关闭')
  if (await noticeClose.isVisible().catch(() => false)) await noticeClose.click()
  await page.getByTestId('generation-fullscreen').click()
  await expect(page.locator('.result-fullscreen-panel')).toBeVisible()
}

async function generateLargeResult(page: Page) {
  await openGenerator(page)
  await configureDeterministicGeneration(page)
  await submitGeneration(page)
  await waitForGeneratedResults(page)
}


const designValues = ["先尝试独立复述，再核对遗漏。\n\n围绕一个明确目标练习，记录真实反馈，下一次只调整一件事。","把复习分散到多天，依据回忆情况调整。\n\n围绕一个明确目标练习，记录真实反馈，下一次只调整一件事。","混合相关题型，练习识别与选择方法。\n\n围绕一个明确目标练习，记录真实反馈，下一次只调整一件事。","用自己的话解释概念，找到理解断点。\n\n围绕一个明确目标练习，记录真实反馈，下一次只调整一件事。","记录错误原因、正确思路与下一步练习。\n\n围绕一个明确目标练习，记录真实反馈，下一次只调整一件事。"]

const evidenceRoot = process.env.FIGMA433_FULLSCREEN_OUT!
import fs from 'node:fs'
let currentFixtureMedia = false
const outcomes: Record<string, unknown> = {}
const imageData = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><defs><linearGradient id="a" x2="1" y2="1"><stop stop-color="#213043"/><stop offset="1" stop-color="#62556c"/></linearGradient></defs><rect width="1200" height="800" fill="url(#a)"/><text x="420" y="400" fill="white" font-size="32">图片内容（演示）</text></svg>')
function assets(id: number) { return [{ id: id+500, itemId:id, fileName:'示例图片.svg', mimeType:'image/svg+xml', fileSize:246000, sortOrder:0, sourceMeta:null, dataUrl:null, url:'/figma433-demo-image.svg', thumbnailUrl:'/figma433-demo-image.svg' }] }
async function setup(page: Page, media=false, count=5, values=designValues) {
  currentFixtureMedia=media
  await page.route('**/figma433-demo-image.svg',r=>r.fulfill({contentType:'image/svg+xml',body:decodeURIComponent(imageData.split(',')[1])}))
  page.setDefaultTimeout(5000)
  await page.setViewportSize({width:1440,height:1000})
  await page.addInitScript(() => {
    localStorage.setItem('random-token-studio-workspace-module','generator')
    localStorage.setItem('random-token-studio-fullscreen-background-motion','true')
    Object.defineProperty(navigator,'clipboard',{ configurable:true,value:{writeText:async (text:string)=>{(window as any).__figma433Copy=text}}})
  })
  await mockApp(page, values)
  await page.route('**/api/load_timer_state',r=>r.fulfill({json:{activeSession:null,preferences:{hapticsEnabled:false,notificationsEnabled:false,soundEnabled:false},recentRecords:[],serverNowMs:Date.now()}}))
  await page.route('**/api/load_action_counter',r=>r.fulfill({json:{scopeType:'global',scopeKey:'topbar',name:'',note:'',actionWords:['点击'],effectPreset:'float',animationEnabled:false,hapticEnabled:false,clickCount:0,lastClickedAtMs:null,configRevision:1,counterEpoch:1,createdAtMs:1,updatedAtMs:1}}))
  const data=appData(values)
  if(media) {
    for(const item of data.items){ item.itemType='mixed';item.assetCount=1 }
    await page.route('**/api/save_generation_history',r=>r.fulfill({json:{historyId:1,data}}))
    await page.route('**/api/load_history_detail',r=>{const chosen=data.items.slice(0,count);return r.fulfill({json:{text:chosen.map(x=>x.value).join('\n'),payload:{version:2,sequence:chosen.map(x=>x.id),items:Object.fromEntries(chosen.map(x=>[String(x.id),{itemId:x.id,groupId:1,itemType:'mixed',title:x.title,text:x.value,assetIds:[x.id+500]}]))},assets:chosen.flatMap(x=>assets(x.id))}})})

    await page.route('**/api/load_app_data',r=>r.fulfill({json:data}))
    await page.route('**/api/save_app_settings',r=>{data.settings={...data.settings,...r.request().postDataJSON().settings};return r.fulfill({json:data})})
    await page.route('**/api/load_material_page',r=>r.fulfill({json:{items:data.items,total:data.items.length,limit:1200,offset:0,hasMore:false}}))
    await page.route('**/api/load_items_for_groups',r=>r.fulfill({json:data.items}))
    await page.route('**/api/get_material_detail',r=>{const id=r.request().postDataJSON()?.id||1;fs.appendFileSync(evidenceRoot+'/runtime/media-api.txt','detail '+id+'\n');return r.fulfill({json:{item:data.items.find(x=>x.id===id)||data.items[0],assets:assets(id)}})})
    await page.route('**/api/get_material_details',r=>{const ids=r.request().postDataJSON()?.ids||[1,2,3,4,5];return r.fulfill({json:ids.map((id:number)=>({item:data.items.find(x=>x.id===id)||data.items[0],assets:assets(id)}))})})
    await page.route('**/api/generate_random_selection',r=>{const selections=Array.from({length:count},(_,index)=>{const item=data.items[index%data.items.length];return{id:item.id,groupId:1,uniqueKey:item.contentHash,value:item.value,weight:1,item,baseWeight:1,effectiveWeight:1,fairnessMultiplier:1}});return r.fulfill({json:{selections,values:selections.map(x=>x.value),itemIds:selections.map(x=>x.id),meta:{algorithm:'fixture',generatedAt:'2026-10-28',engine:'server',rng:'seeded',candidateCount:1200,uniqueCandidateCount:1200,sourceGroupCount:1}}})})
  }
  await page.goto('/')
  await expect(page.locator('.app-shell.app-ready')).toBeVisible()
  const nav=page.locator('[data-workspace-module="generator"]')
  if(await nav.isVisible())await nav.click()
  if(!(await page.locator('.module-inspector-generator').isVisible()))await page.getByRole('button',{name:'打开检查器',exact:true}).click()
  await page.getByTestId('generation-count').fill(String(count))
  await page.locator('.module-inspector-generator').getByRole('button',{name:'关闭检查器',exact:true}).click()
  await page.getByTestId('generation-submit').click()
  await expect(page.getByTestId('generation-results').locator('article').first()).toBeVisible({timeout:15000})
}
async function fullscreen(page:Page){const close=page.locator('.system-status-notice').getByTitle('关闭');if(await close.isVisible().catch(()=>false))await close.click();await page.getByTestId('generation-fullscreen').click();await expect(page.locator('.result-fullscreen')).toBeVisible()}
async function more(page:Page,open=true){await page.mouse.move(401,89);await page.mouse.move(402,90);const b=page.locator('.result-fullscreen').getByRole('button',{name:'更多结果操作',exact:true});if((await b.getAttribute('aria-expanded'))!==String(open))await b.click();if(open)await expect(page.locator('.result-fullscreen-menu')).toBeVisible();else await expect(page.locator('.result-fullscreen-menu')).toBeHidden()}
async function mode(page:Page,value:string,density='standard'){await more(page);const root=page.locator('.result-fullscreen');await root.locator('.result-fullscreen-menu').getByRole('button',{name:({card:'卡片',list:'清单',table:'表格',document:'阅读',raw:'原文'} as any)[value],exact:true}).click();await root.getByRole('radio',{name:({standard:'标准',comfortable:'舒适',compact:'紧凑',presentation:'演示'} as any)[density],exact:true}).click();await more(page,false);await expect(root).toHaveClass(new RegExp(density))}

async function capture(page:Page,key:string,interaction:string[],extra:Record<string,unknown>={}){
  await page.evaluate(()=>document.fonts.ready)
  if(key.startsWith('CFind'))await page.locator('.result-header strong').first().click()
  const path=evidenceRoot+'/runtime/'+key+'.png'
  fs.mkdirSync(evidenceRoot+'/runtime',{recursive:true})
  await page.screenshot({path,animations:'disabled',timeout:8000})
  const metrics=await page.evaluate(()=>{
    const scope=document.querySelector<HTMLElement>('.image-viewer-overlay')||document.querySelector<HTMLElement>('.result-fullscreen')||document.querySelector<HTMLElement>('.result-ambient-panel')!
    const rectNode=(n:Element|null)=>{if(!n)return null;const r=n.getBoundingClientRect(),c=getComputedStyle(n);return{x:r.x,y:r.y,width:r.width,height:r.height,font:c.fontSize,line:c.lineHeight,display:c.display,visibility:c.visibility,opacity:c.opacity}}
    const rect=(s:string)=>rectNode(scope.querySelector(s))
    const nodes=[...scope.querySelectorAll('.media-result-card,.media-result-card-meta,.media-result-card-head strong,.display-body-clamp-measure,.display-body-clamp-measure pre,.display-body-clamp-measure p,.result-expand-button,.result-fullscreen-menu,.result-fullscreen-menu strong,.result-fullscreen-menu button,.result-table-row,.collection-document,.collection-raw,.result-document-heading,.result-document-raw,.display-find-bar,.display-find-input,.display-find-count,.media-result-image-frame,.result-media-info')].slice(0,60).map(n=>({selector:n.className,text:n.textContent?.slice(0,160),box:rectNode(n),color:getComputedStyle(n).color,background:getComputedStyle(n).backgroundColor,weight:getComputedStyle(n).fontWeight,padding:getComputedStyle(n).padding,gap:getComputedStyle(n).gap,radius:getComputedStyle(n).borderRadius}))
    const fonts=[...document.fonts].map(f=>({family:f.family,status:f.status,weight:f.weight}))
    return{nodes,fonts,root:rectNode(scope),summary:rect('.result-fullscreen-header > div:first-child'),toolbar:rect('.result-fullscreen-toolbar,.image-viewer-toolbar'),stream:rect('.result-fullscreen-stream'),card:rect('.media-result-card'),menu:rect('.result-fullscreen-menu'),imageStage:rect('.image-viewer-stage'),image:rect('.image-viewer-stage > img'),imageCollapsed:rect('.image-viewer-collapsed-actions'),find:rect('.display-find-bar'),classes:scope.className,cardClasses:[...scope.querySelectorAll('article')].slice(0,5).map(n=>n.className),background:document.querySelector('.fullscreen-dynamic-background')?.getAttribute('data-background-state'),imageCount:scope.querySelectorAll('img').length,bodyOverflow:document.documentElement.scrollWidth>innerWidth,visibleText:scope.textContent?.slice(0,15000)}
  })
  outcomes[key]={key,runtimeStatus:'pass',runtimeEvidence:path,interactionEvidence:interaction,metrics,...extra}
  fs.writeFileSync(evidenceRoot+'/runtime/'+key+'.json',JSON.stringify(outcomes[key],null,2))
}
async function check(page:Page,key:string,run:()=>Promise<void>){try{await run();outcomes[key]={...(outcomes[key] as any),interactionVerified:true,verifiedAt:new Date().toISOString()};fs.writeFileSync(evidenceRoot+'/runtime/'+key+'.json',JSON.stringify(outcomes[key],null,2))}catch(e){outcomes[key]={...(outcomes[key] as any),key,runtimeStatus:'fail',error:String(e),interactionVerified:false};fs.writeFileSync(evidenceRoot+'/runtime/'+key+'.json',JSON.stringify(outcomes[key],null,2));await page.screenshot({path:evidenceRoot+'/runtime/'+key+'-failure.png'}).catch(()=>{})}}
test.setTimeout(180000)
test.beforeEach(()=>{for(const key of Object.keys(outcomes))delete outcomes[key]})
test.afterEach(()=>{expect(Object.values(outcomes).filter((value:any)=>value.runtimeStatus==='fail')).toEqual([])})
test('433 fullscreen media and image viewer',async({page})=>{
  await setup(page,true);await fullscreen(page)
  await check(page,'FMedia',async()=>{await mode(page,'card');await expect(page.locator('.result-fullscreen .media-result-image-button').first()).toBeVisible();await capture(page,'FMedia',['通过真实混合素材生成图文结果','图片入口可见并可点击'])})
  await check(page,'FMediaInfo',async()=>{await more(page);await page.getByRole('button',{name:'高级展示选项',exact:true}).click();await page.locator('.result-fullscreen').getByRole('button',{name:'图片信息',exact:true}).click();await more(page,false);await expect(page.locator('.result-fullscreen').getByText('示例图片.svg').first()).toBeVisible();await capture(page,'FMediaInfo',['更多 → 图片信息后读取文件名','图片信息按需展开'])})

})