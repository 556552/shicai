import {chromium,webkit} from '/Volumes/SANDISK ELE/UserData/Projects/未命名文件夹/random-token-studio/node_modules/playwright/index.mjs';
import AxeBuilder from '/Volumes/SANDISK ELE/UserData/Projects/未命名文件夹/random-token-studio/node_modules/@axe-core/playwright/dist/index.mjs';
import fs from 'node:fs/promises';import {openApp,appData} from './fixture.mjs';
const out='/tmp/shicai-pixel-20261001-desktop';const results=[];
const browser=await chromium.launch({headless:true});
for(const theme of ['light','dark']){
 const context=await browser.newContext({baseURL:'http://127.0.0.1:47221',viewport:{width:1440,height:900},deviceScaleFactor:1,colorScheme:theme,reducedMotion:'reduce',serviceWorkers:'block'});const page=await context.newPage();await openApp(page);
 for(const module of ['generator','materials','history','memory','knowledge','exam','settings','detail']){
 try{
 if(module==='settings') await page.getByLabel('打开设置',{exact:true}).click();
 else if(module==='detail') {await page.keyboard.press('Escape');await page.locator('[data-workspace-module="materials"]').click();await page.locator('[data-material-group-id="1"] .material-library-card-main').click();await page.locator('.material-row').first().getByRole('button',{name:'查看详情'}).click();}
 else{const button=page.locator(`[data-workspace-module="${module}"]`);if(!await button.count())await page.locator('.module-nav-more-toggle').click();await button.click();}
 await page.mouse.move(1430,880);await page.waitForTimeout(500);
 const metadata=await page.evaluate(()=>{
 const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&r.top<innerHeight&&r.bottom>0&&s.visibility!=='hidden'&&s.display!=='none'};
 const ancestry=e=>{const rows=[];for(let a=e;a;a=a.parentElement){const s=getComputedStyle(a);if(s.backgroundColor!=='rgba(0, 0, 0, 0)'||s.opacity!=='1')rows.push({cls:a.className,color:s.color,bg:s.backgroundColor,opacity:s.opacity})}return rows};
 return {rootFont:getComputedStyle(document.documentElement).fontSize,headings:[...document.querySelectorAll('h1')].filter(visible).map(e=>({text:e.textContent,rect:e.getBoundingClientRect().toJSON(),parent:e.closest('.workspace-module-page')?.getBoundingClientRect().toJSON(),padding:getComputedStyle(e.closest('.workspace-module-page')||e).padding})),segments:[...document.querySelectorAll('.native-segmented')].filter(visible).map(e=>{const t=e.querySelector('.native-segmented-thumb'),a=e.querySelector('[aria-checked="true"]'),s=getComputedStyle(t);return{label:e.getAttribute('aria-label'),style:e.getAttribute('style'),thumb:t.getBoundingClientRect().toJSON(),active:a?.getBoundingClientRect().toJSON(),transform:s.transform,bg:s.backgroundColor,activeBg:a&&getComputedStyle(a).backgroundColor,bgRoot:getComputedStyle(e).backgroundColor}}),fields:[...document.querySelectorAll('input:not([type="checkbox"]),textarea')].filter(visible).map(e=>({name:e.getAttribute('aria-label'),placeholder:e.getAttribute('placeholder'),font:getComputedStyle(e).fontSize,color:getComputedStyle(e).color,placeholderColor:getComputedStyle(e,'::placeholder').color,placeholderOpacity:getComputedStyle(e,'::placeholder').opacity,disabled:e.disabled,ancestry:ancestry(e)})),texts:[...document.querySelectorAll('small,.quote-widget-meta,.exam-evidence-badge,.exam-evidence-card p')].filter(visible).slice(0,70).map(e=>({text:e.textContent?.slice(0,100),cls:e.className,size:getComputedStyle(e).fontSize,color:getComputedStyle(e).color,ancestry:ancestry(e)}))}
 });
 const axe=await new AxeBuilder({page}).withRules(['color-contrast']).analyze();
 const row={theme,module,...metadata,violations:axe.violations,incomplete:axe.incomplete};results.push(row);
 await page.screenshot({path:`${out}/detail-${theme}-${module}.png`});
 if(module==='memory') {await page.evaluate(()=>{for(const e of document.querySelectorAll('.native-segmented'))e.style.setProperty('--segment-thumb-width',String(parseFloat(e.style.getPropertyValue('--segment-thumb-width'))));});await page.screenshot({path:`${out}/diagnostic-thumb-unitless-${theme}.png`});}
 console.log(theme,module,'violations',axe.violations.length,'segments',JSON.stringify(metadata.segments));
 }catch(e){results.push({theme,module,error:String(e)});console.log(theme,module,String(e).slice(0,300));}
 }
 await context.close();
}
await browser.close();await fs.writeFile(`${out}/details.json`,JSON.stringify(results,null,2));
