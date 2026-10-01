import {chromium,webkit} from '/Volumes/SANDISK ELE/UserData/Projects/未命名文件夹/random-token-studio/node_modules/playwright/index.mjs';
import {expect} from '/Volumes/SANDISK ELE/UserData/Projects/未命名文件夹/random-token-studio/node_modules/@playwright/test/index.mjs';
import {mockApp,openFixtureLibrary,SECTIONED_DETAIL} from './fixture.mjs';
import {openApp} from '/tmp/shicai-pixel-20261001-desktop/fixture.mjs';
import fs from 'node:fs/promises';
const out='/tmp/shicai-pixel-20261001-root', all=[];
for(const theme of ['light','dark']){
 const browser=await webkit.launch();
 for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
  const context=await browser.newContext({baseURL:'http://127.0.0.1:47223',viewport,deviceScaleFactor:2,colorScheme:theme,hasTouch:viewport.width<600,isMobile:viewport.width<600,serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await context.newPage();
  await mockApp(page,{theme}); await page.goto('/'); await openFixtureLibrary(page);
  await page.locator('.material-display-button').filter({hasText:'Mermaid 图型样式验收'}).click();
  const dialog=page.locator('.material-detail-dialog');
  await expect(dialog.locator('.display-mermaid.rendered')).toHaveCount(5,{timeout:20000});
  await page.screenshot({path:`${out}/mermaid-${viewport.width}-${theme}.png`});
  for(const kind of ['flowchart','sequence','class','state','gantt']){
   const diagram=dialog.locator(`[data-mermaid-kind="${kind}"]`).first(); if(!await diagram.count()) continue;
   await diagram.scrollIntoViewIfNeeded();
   await page.screenshot({path:`${out}/${kind}-${viewport.width}-${theme}.png`});
   all.push({scene:'mermaid',theme,viewport,kind,...await diagram.evaluate(e=>({rect:e.getBoundingClientRect().toJSON(),svg:e.querySelector('svg')?.getBoundingClientRect().toJSON(),scale:e.querySelector('.display-mermaid-scale')?.textContent,filter:getComputedStyle(e).filter}))});
  }
  await context.close();
  const calendarContext=await browser.newContext({baseURL:'http://127.0.0.1:47223',viewport,deviceScaleFactor:2,colorScheme:theme,hasTouch:viewport.width<600,isMobile:viewport.width<600,serviceWorkers:'block',reducedMotion:'reduce'});
  const cp=await calendarContext.newPage(); await openApp(cp);
  if(viewport.width<600) await cp.locator('.mobile-nav').getByRole('button',{name:'更多',exact:true}).click(); else await cp.locator('.module-nav-more-toggle').click();
  const nav=cp.locator('[data-workspace-module="bazi"]');
  if(await nav.count()) await nav.click(); else await cp.getByRole('button',{name:/历法/}).last().click();
  await cp.waitForTimeout(1500); await cp.screenshot({path:`${out}/calendar-${viewport.width}-${theme}.png`});
  all.push({scene:'calendar',theme,viewport,...await cp.evaluate(()=>({overflow:document.documentElement.scrollWidth-innerWidth,errors:[...document.querySelectorAll('[role=alert]')].map(e=>e.textContent)}))});
  await calendarContext.close();
 }
 await browser.close();
}
await fs.writeFile(`${out}/metrics.json`,JSON.stringify(all,null,2));
