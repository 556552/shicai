import { webkit } from '/Volumes/SANDISK ELE/UserData/Projects/未命名文件夹/random-token-studio/node_modules/playwright/index.mjs';
import { openApp, appData } from './fixture.mjs';
import { tinyPdfBuffer } from './pdf.mjs';
import fs from 'node:fs';
const dir='/tmp/shicai-pixel-20261001-mobile';
const browser=await webkit.launch();
const reports=[];
const variants=[{name:'small-light',width:320,height:568,theme:'light',dpr:2},{name:'phone-dark',width:390,height:844,theme:'dark',dpr:3},{name:'landscape-light',width:667,height:375,theme:'light',dpr:2},{name:'ipad-dark',width:820,height:1180,theme:'dark',dpr:2}];
async function shot(page,name){
 await page.waitForTimeout(300);
 await page.screenshot({path:`${dir}/${name}.png`});
 const report=await page.evaluate(()=>{
  const vis=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight&&s.visibility!=='hidden'&&s.display!=='none'&&!e.closest('[inert]');};
  const els=[...document.querySelectorAll('body *')].filter(vis);
  return {viewport:{w:innerWidth,h:innerHeight,dpr:devicePixelRatio,scroll:document.documentElement.scrollWidth},smallText:els.filter(e=>e.children.length===0&&e.textContent.trim()&&parseFloat(getComputedStyle(e).fontSize)<11).map(e=>({tag:e.tagName,cl:e.className,text:e.textContent.trim().slice(0,80),font:getComputedStyle(e).fontSize})),outside:els.filter(e=>{const r=e.getBoundingClientRect();return r.left<-1||r.right>innerWidth+1;}).map(e=>({tag:e.tagName,cl:typeof e.className==='string'?e.className:'svg',text:e.textContent.trim().slice(0,65),left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right})).slice(0,40),blurs:els.filter(e=>getComputedStyle(e).filter!=='none'||(getComputedStyle(e).backdropFilter||'none')!=='none').map(e=>({cl:e.className,filter:getComputedStyle(e).filter,backdrop:getComputedStyle(e).backdropFilter})),tinyControls:els.filter(e=>e.matches('button,input,select,textarea')&&!e.matches('input[type=checkbox],input[type=radio],input[type=file]')&&(e.getBoundingClientRect().height<43||e.getBoundingClientRect().width<43)).map(e=>({cl:e.className,text:e.getAttribute('aria-label')||e.textContent.trim().slice(0,45),w:e.getBoundingClientRect().width,h:e.getBoundingClientRect().height})).slice(0,35)};
 });
 reports.push({name,...report}); fs.writeFileSync(`${dir}/report.json`,JSON.stringify(reports,null,2));
 console.log(name,JSON.stringify(report));
}
async function openModule(page,id){
 const mobile=page.locator('.mobile-nav');
 if(await mobile.isVisible()){
  const button=mobile.locator(`[data-mobile-tab-value="${id}"]`);
  if(await button.count())return button.click();
  await mobile.getByRole('button',{name:'更多',exact:true}).click();
  return page.locator(`[data-mobile-more-module="${id}"]`).click();
 }
 let button=page.locator(`[data-workspace-module="${id}"]`);
 if(!(await button.count()))await page.locator('.module-nav-more-toggle').click();
 await button.click();
}
for(const v of variants){
 const ctx=await browser.newContext({viewport:{width:v.width,height:v.height},deviceScaleFactor:v.dpr,isMobile:true,hasTouch:true,colorScheme:v.theme,reducedMotion:'reduce',baseURL:'http://127.0.0.1:47222',serviceWorkers:'block'});
 const page=await ctx.newPage();page.on('pageerror',e=>console.log('PAGEERROR',v.name,e.message));
 try{
  const data=appData();data.settings.theme=v.theme;await openApp(page,data);
  await shot(page,`${v.name}-generator`);
  if(await page.locator('.mobile-nav').isVisible()) {await page.locator('.mobile-nav').getByRole('button',{name:'更多',exact:true}).click();await shot(page,`${v.name}-more`);await page.keyboard.press('Escape');}
  await openModule(page,'materials');await shot(page,`${v.name}-materials`);
  await page.locator('[data-material-group-id="1"] .material-library-card-main').click();await shot(page,`${v.name}-library`);
  const lib=page.getByRole('dialog',{name:'素材库内容'});
  await lib.getByText('添加素材',{exact:true}).click();await shot(page,`${v.name}-add`);
  await lib.getByRole('button',{name:'复杂素材',exact:true}).click();await shot(page,`${v.name}-complex`);
  await page.keyboard.press('Escape');
  await openModule(page,'history');await shot(page,`${v.name}-history`);
  await openModule(page,'memory');await shot(page,`${v.name}-memory`);
  await openModule(page,'materials');
  await page.locator('[data-import-tasks-trigger]').click();await shot(page,`${v.name}-import-tasks`);
  await page.locator('.import-tasks-sheet').getByRole('button',{name:/导入文档|新建导入/}).click();await shot(page,`${v.name}-import`);
  const dialog=page.getByRole('dialog',{name:/文档导入拆分/});
  const chooser=page.waitForEvent('filechooser');await dialog.getByRole('button',{name:/选择文档/}).first().click();
  await(await chooser).setFiles({name:'mobile-visual.pdf',mimeType:'application/pdf',buffer:tinyPdfBuffer('Crisp PDF page',2,600)});
  await dialog.locator('.pdf-source-tab').first().waitFor({timeout:20000});await page.waitForTimeout(1200);await shot(page,`${v.name}-pdf`);
  await dialog.getByRole('button',{name:'全屏编辑',exact:true}).click();await shot(page,`${v.name}-pdf-fullscreen`);
 }catch(e){console.log('VARIANT ERROR',v.name,e.message);await shot(page,`${v.name}-error`);}
 await ctx.close();
}
await browser.close();
