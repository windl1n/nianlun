const fixture=require('./context.cjs');
const {chromium}=require('playwright'),path=require('node:path'),{pathToFileURL}=require('node:url');
const file=pathToFileURL(fixture.snapshot).href;
(async()=>{
 const b=await chromium.launch({executablePath:fixture.executablePath,headless:true,args:['--disable-gpu']});
 try{
 const settings={timezoneId:'Asia/Shanghai',locale:'zh-CN',viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'};
 const tap=(p,key)=>p.locator('[data-act="'+key+'"]:visible').first().click();
 const tab=async ctx=>{
  const p=await ctx.newPage();p.setDefaultTimeout(3500);
  await p.clock.setFixedTime(new Date('2026-12-13T23:59:00+08:00'));await p.goto(file);await tap(p,'page:activities');return p
 };
 const read=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('nianlun:demo-v1'))?.db?.entries?.map(r=>[r.date,r.min,r.note])||[]);
 const record=async (p,note)=>{await tap(p,'add:p');await p.locator('input[name=note]').fill(note);await p.locator('#nl-save-entry').click();return (await p.locator('.nl-note').innerText()).trim()};
 const ctx=await b.newContext(settings),p=await tab(ctx);await record(p,'正常');await p.reload();console.log('normal reload',await read(p));await tap(p,'page:activities');
 await p.clock.setFixedTime(new Date('2026-12-14T00:02:00+08:00'));await record(p,'过零点');console.log('opened Sunday, new entry on Monday',await read(p));await ctx.close();
 const ctx2=await b.newContext(settings),q=await tab(ctx2);await record(q,'已保存');
 await q.evaluate(()=>{Storage.prototype.setItem=function(){throw new DOMException('simulated full','QuotaExceededError')}});
 console.log('injected write failure notice',await record(q,'存储不足'));await q.reload();console.log('reload after write failed',await read(q));await ctx2.close();
 const ctx3=await b.newContext(settings),a=await tab(ctx3),c=await tab(ctx3);await record(a,'窗口 A');await record(c,'窗口 B');await a.reload();console.log('same-origin after two tabs each saved one item',await read(a));await ctx3.close()
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
