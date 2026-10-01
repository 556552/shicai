import {chromium,webkit} from '/Volumes/SANDISK ELE/UserData/Projects/未命名文件夹/random-token-studio/node_modules/playwright/index.mjs';
import fs from 'node:fs/promises';
import {openApp,openWorkspaceModule,appData} from './fixture.mjs';
const out='/tmp/shicai-pixel-20261001-desktop';
const all=[];
for(const engine of ['chromium','webkit']){
 const browser=await ({chromium,webkit}[engine]).launch({headless:true});
 for(const scale of [1,2])for(const theme of ['light','dark']){
 const context=await browser.newContext({baseURL:'http://127.0.0.1:47221',viewport:{width:1440,height:900},deviceScaleFactor:scale,colorScheme:theme,reducedMotion:'reduce',serviceWorkers:'block'});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await openApp(page);
 for(const module of ['generator','materials','history','memory','learning','knowledge','exam']){
  try{
   let button=page.locator(`[data-workspace-module="${module}"]`);if(!(await button.count()))await page.locator('.module-nav-more-toggle').click();
   if(!(await button.count())){all.push({engine,scale,theme,module,missing:true});continue;}
   await button.click(); await page.waitForTimeout(700);
   const file=`${engine}-${scale}x-${theme}-${module}.png`;await page.screenshot({path:`${out}/${file}`});
   const metrics=await page.evaluate(()=>{
    const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&r.top<innerHeight&&r.bottom>0&&s.visibility!=='hidden'&&s.display!=='none'};
    const details=e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return{tag:e.tagName,cls:typeof e.className==='string'?e.className:'',text:e.textContent?.trim().slice(0,70),font:s.fontFamily,size:s.fontSize,weight:s.fontWeight,color:s.color,bg:s.backgroundColor,opacity:s.opacity,filter:s.filter,backdrop:s.backdropFilter,transform:s.transform,x:r.x,y:r.y,w:r.width,h:r.height}};
    return {title:document.title,overflow:document.documentElement.scrollWidth-innerWidth,smallText:[...document.querySelectorAll('button,span,label,p,h1,h2,h3,small,strong')].filter(visible).filter(e=>parseFloat(getComputedStyle(e).fontSize)<11).map(details),blur:[...document.querySelectorAll('*')].filter(visible).filter(e=>getComputedStyle(e).filter!=='none'||getComputedStyle(e).backdropFilter!=='none').map(details),transforms:[...document.querySelectorAll('h1,h2,h3,button,p,span')].filter(visible).filter(e=>getComputedStyle(e).transform!=='none').map(details)}
   });all.push({engine,scale,theme,module,file,errors:[...errors],...metrics});console.log(engine,scale,theme,module,'ok');
  }catch(e){all.push({engine,scale,theme,module,error:String(e)});console.log(module,String(e).slice(0,300));}
 }
 await context.close();
 }
 await browser.close();
}
await fs.writeFile(`${out}/metrics.json`,JSON.stringify(all,null,2));
