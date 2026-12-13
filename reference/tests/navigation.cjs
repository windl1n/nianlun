const fixture=require('./context.cjs');
const {chromium}=require('playwright'),path=require('node:path'),{pathToFileURL}=require('url'),assert=require('node:assert/strict');
(async()=>{
const b=await chromium.launch({executablePath:fixture.executablePath,headless:true,args:['--disable-gpu']});
try{
 const errors=[];
 const p=await b.newPage({viewport:{width:390,height:844},locale:'zh-CN',timezoneId:'Asia/Shanghai',isMobile:true,hasTouch:true,colorScheme:'light'});
 p.on('pageerror',e=>{errors.push(e);console.error(e)});p.setDefaultTimeout(2600);
 const loc=s=>p.locator(s),tap=act=>loc('[data-act="'+act+'"]:visible').first().tap(),txt=sel=>loc(sel).first().innerText(),db=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('nianlun:demo-v1')).db),submit=()=>loc('dialog [type=submit]').tap(),wait=ms=>p.waitForTimeout(ms),screenshot=async n=>{await wait(180);await p.screenshot({path:path.join(fixture.shots,'r-'+n+'.png')})};
 await fixture.setTestDate(p);await p.goto(pathToFileURL(fixture.snapshot).href);
 await wait(300);
 assert.equal(await loc('nav button:visible').count(),3);assert.equal(await loc('.nl-cog:visible').count(),1);
 const fab=loc('.nl-fab'),pos=await fab.boundingBox();assert.equal(pos.x+pos.width/2,195);
 const before=await loc('.nl-day-group').count();
 await p.evaluate(()=>scrollBy(0,440));await p.waitForFunction(()=>document.querySelector('.nl-app').classList.contains('nl-scrolling'));
 assert.equal(await fab.evaluate(n=>getComputedStyle(n).pointerEvents),'none');await wait(550);assert.equal(await fab.evaluate(n=>getComputedStyle(n).opacity),'1');
 await fab.tap();assert.equal(await txt('#n-title'),'记一笔');await tap('close');
 await p.evaluate(()=>scrollTo(0,document.body.scrollHeight));await wait(560);
 let newCount=await loc('.nl-day-group').count();
 assert(newCount>before);assert.equal(await loc('[data-act=more-rows]').count(),0);
 const dates=await loc('.nl-day-group').evaluateAll(items=>items.map(i=>i.dataset.streamDate));
 assert.equal(dates.length,new Set(dates).size);assert(dates.every((v,i)=>i===0||dates[i-1]>v));
 console.log('PASS nav, scroll visibility, older dates in order',before,'->',newCount,dates.at(-1));await screenshot('flow');
 await tap('page:settings');await tap('page:activities');await tap('new');await loc('input[name=name]').fill('晨间慢跑');await tap('pick-category');await tap('set-cat:1');assert.equal(await loc('[name=cat]').inputValue(),'阅读');assert.equal(await loc('[name=shape]:checked').inputValue(),'book-open');await tap('category-from-activity');await loc('[name=catTitle]').fill('锻炼');await loc('[name=catShape][value=footprints]').locator('..').tap();await submit();
 assert.equal(await loc('[name=name]').inputValue(),'晨间慢跑');assert.equal(await loc('[name=cat]').inputValue(),'锻炼');assert.match(await txt('.nl-chosen-category'),/锻炼/);assert.equal(await loc('[name=shape]:checked').inputValue(),'footprints');await submit();
 assert.equal((await db()).acts.at(-1).cat,'锻炼');assert.equal((await db()).acts.at(-1).icon,'footprints');
 await tap('cat-edit:5');assert.equal(await loc('[name=catTitle]').inputValue(),'锻炼');await loc('[name=catTitle]').fill('运动');await submit();assert.equal((await db()).acts.at(-1).cat,'运动');
 await tap('new-for:5');assert.equal(await loc('[name=cat]').inputValue(),'运动');await tap('close');await tap('cat-new');await loc('[name=catTitle]').fill('书法');await submit();assert.equal((await db()).catList.at(-1).name,'书法');
 console.log('PASS category name+icon and create, rename, prefill');
 await tap('page:ring');await tap('query:fun');await tap('new-combo');assert.equal(await loc('[name=name]').inputValue(),'');assert.equal(await loc('.nl-filter-list :checked').count(),0);
 await loc('[name=cat][value="1"]').check();await loc('[name=act][value=w]').check();await loc('[name=name]').fill('读和写');await submit();const id=(await db()).combos[1].id;
 assert.equal((await db()).combos[0].name,'娱乐');await tap('query:fun');await tap('combo-menu:'+id);await tap('editset:'+id);await loc('[name=name]').fill('读写');await submit();
 assert.equal((await db()).combos[1].name,'读写');await tap('query:fun');await tap('combo-menu:'+id);await tap('delset:'+id);await submit();
 assert.equal((await db()).combos.length,1);assert.equal(await txt('.nl-combo.on .nl-query-btn'),'娱乐');
 await tap('filter');assert.ok(await loc('[name=cat][value="2"]').isChecked());await loc('[name=cat][value="4"]').uncheck();await submit();assert.equal((await db()).combos.length,1);assert.equal(await loc('.nl-part').count(),1);
 console.log('PASS multi-select, create with other combo selected, rename, safe delete, single-use filter');
 await tap('query:all');await tap('mode:year');await tap('period:0');
 const stats=async()=>p.evaluate(()=>{const svg=document.querySelector('#nl-stats-graph'),f=svg.querySelector('.nl-fraction');return {cap:+f.dataset.capacity,mins:+f.dataset.total,frac:+f.dataset.share,ratio:document.querySelector('.nl-share').textContent,n:svg.querySelectorAll('[data-date]').length,sum:[...svg.querySelectorAll('[data-date]')].reduce((t,e)=>t+Number(e.dataset.min),0)}});
 let t=await stats();console.log('Year',t);assert.equal(t.sum,t.mins);assert.equal(t.cap,525600);assert.equal(t.n,12);assert.equal(t.ratio,'3.70%');assert.equal(t.frac,t.mins/t.cap);
 await tap('period:-1');await tap('period:-1');assert.equal((await stats()).cap,527040);await loc('path[data-date="2024-02"]').tap();await tap('mode:month');t=await stats();console.log('Leap February',t);assert.equal(t.n,29);assert.equal(t.cap,41760);
 await tap('period:0');await tap('scale:clock');t=await stats();assert.equal(t.ratio,'2.80%');assert.equal(t.mins,1250);assert.equal(t.cap,44640);assert.equal(t.n,31);assert.equal(t.mins,t.sum);
 assert.equal(t.mins,await loc('[data-range]').evaluateAll(parts=>parts.reduce((a,e)=>a+Number(e.dataset.time),0)));await tap('scale:growth');assert.deepEqual(await stats(),t);
 await tap('weight:e');let u=await stats();assert.equal(u.cap,t.cap);assert.notEqual(u.mins,t.mins);assert(Math.abs(u.sum-u.mins)<.01);
 await tap('weight:t');await tap('peak');await wait(300);assert.match(await txt('.nl-brief'),/12月12日/);
 await screenshot('month');await tap('mode:year');await screenshot('annual');assert.equal(await loc('[data-date="2026-12"]').count(),1);
 console.log('PASS true ratios, current month, stacked fills, leap day, effective conversion, peak');
 await p.reload();assert.equal((await db()).catList.at(-1).name,'书法');
 await p.setViewportSize({width:1280,height:910});await wait(100);assert.equal(await loc('.nl-fab:visible').count(),0);assert.equal(await loc('.nl-head-add:visible').count(),1);
 await tap('sim');await wait(520);assert.equal(await loc('.nl-fab:visible').count(),1);assert.equal(await loc('nav button:visible').count(),3);
 await tap('sim');console.log('PASS resize to desktop + phone preview');
 assert.deepEqual(errors,[])
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
