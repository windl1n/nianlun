const fixture=require('./context.cjs');
const assert=require('node:assert/strict'),{chromium}=require('playwright'),{pathToFileURL}=require('node:url'),path=require('node:path');
(async()=>{
 const b=await chromium.launch({executablePath:fixture.executablePath,headless:true,args:['--disable-gpu']});
 try{
   const p=await b.newPage({viewport:{width:390,height:844},locale:'zh-CN',timezoneId:'Asia/Shanghai',colorScheme:'light',hasTouch:true,reducedMotion:'reduce'}),errors=[];
   p.on('pageerror',e=>{errors.push(e.message);console.log(e.stack)});p.setDefaultTimeout(3800);
   const open=async file=>{await fixture.setTestDate(p);await p.goto(pathToFileURL(path.resolve(file)).href,{waitUntil:'domcontentloaded'});await p.waitForTimeout(180)};
   const loc=s=>p.locator(s),tap=key=>loc('[data-act="'+key+'"]:visible').first().tap(),summary=()=>loc('.nl-fraction').evaluate(el=>+el.dataset.total);
   const tabs=async()=>loc('path[data-date]').evaluateAll(es=>es.map(e=>({...e.dataset}))),sum=(ls,k)=>ls.reduce((s,r)=>s+(+r[k]),0);
   const all=async()=>{const t=await tabs();assert.equal(sum(t,'min'),await summary());return t};
   const almost=(a,b)=>assert.ok(Math.abs(a-b)<.001,a+' ≠ '+b);
   async function verifyTrail(month=true,heat=false,actual=false){
      const times=await tabs(),segments=await loc('[data-trail]').evaluateAll(es=>es.map(e=>({...e.dataset}))),rays=new Map(segments.map(e=>[e.trail,e]));
      for(const r of times){
        let t=rays.get(r.date);
        if(!Number(r.min)){assert.ok(!t);continue}
        assert.ok(t);const [y,m,d]=r.date.split('-').map(Number);
        if(month)almost(+t.start,(m-1)*30);
        if(actual)assert.equal(+t.scale,month?new Date(y,m,0).getDate()*1440:1440);
        if(!heat)almost(+t.end,+t.start+Math.min(+r.min/Number(t.scale),1)*Number(t.span));
        else almost(+t.end,+t.start+Number(t.span));
        assert.ok(Number(t.end)<=Number(t.start)+Number(t.span)+.00001);
      }
      assert.equal(rays.size,times.filter(z=>Number(z.min)).length)
   }
   await open(fixture.snapshot);
   await tap('page:ring');let a=await all();assert.equal(a.length,12);assert.equal(await loc('.nl-petal').count(),12);assert.equal(await loc('.nl-pulse').count(),0);
   const total=await summary();await tap('scale:weeks');const weeks=await all();assert.equal(weeks.length,53);assert.equal(await summary(),total);
   assert.equal(await loc('.nl-pulse').count(),weeks.filter(z=>+z.min>0).length);
   await tap('weight:e');const wk2=await all();assert.equal(sum(wk2,'raw'),total);await tap('pick-week:-1');await tap('period:-1');await all();await tap('period:-1');await all();
   await tap('period:0');await tap('mode:month');let m=await all();assert.equal(await loc('.nl-pulse').count(),m.filter(x=>Number(x.min)>0).length);
   await tap('scale:steps');const checkStep=async()=>{
      const data=await all(),blocks=await loc('.nl-block-pile').evaluateAll(es=>es.map(e=>({key:e.dataset.sample,sum:[...e.querySelectorAll('rect')].reduce((s,t)=>s+Number(t.dataset.amount),0),height:+e.dataset.height,count:e.querySelectorAll('rect').length})));
      for(let cell of data){
        let pile=blocks.find(z=>z.key===cell.date);
        if(!Number(cell.min)){assert.ok(!pile);continue}
        assert.equal(pile.sum,Number(cell.min));assert.ok(pile.count<=12);
        if(+cell.min===+cell.raw)almost(pile.height,+(await loc('path.nl-reference[data-sample="'+cell.date+'"]').getAttribute('data-height')))
      }
   };
   await checkStep();await tap('period:-1');await checkStep();await tap('period:0');await tap('mode:stack');
   assert.equal(await loc('.nl-same-cell').count(),12);await tap('pick-day:2026-01-13');
   assert.match(await loc('.nl-brief').innerText(),/1月13日/);
   await tap('weight:t');await tap('mode:years');await verifyTrail();const scale=await loc('[data-trail]').first().getAttribute('data-scale');
   await tap('weight:e');await verifyTrail();assert.equal(await loc('[data-trail]').first().getAttribute('data-scale'),scale);
   await tap('skyspan');await verifyTrail(true,false,true);
   await tap('skyspan');await tap('skystyle:heat');await verifyTrail(true,true);
   await loc('[data-jump="2024-02"]').first().tap();assert.match(await loc('.nl-month-panel h2').innerText(),/2024 年 2 月/);
   await tap('skystyle:trail');await tap('skyunit:days');await verifyTrail(false);
   assert.equal(await loc('[data-date]').count(),169);assert.equal(await loc('[data-date="2024-02-29"]').count(),1);
   assert.equal(await loc('.nl-fraction').getAttribute('data-capacity'),'41760');
   await tap('skyspan');await verifyTrail(false,false,true);await tap('skyspan');await tap('skyzoom');await verifyTrail(false);
   assert.equal((await tabs()).length,2191);await tap('skystyle:heat');await verifyTrail(false,true);await tap('skyunit:months');
   assert.equal(await loc('[data-date]').count(),72);assert.equal(await loc('.nl-ghost:not([fill="none"])').count(),0);
   console.log('PASS one mark per actual month, week, day. All block sums, equal-height comparison, same-date selection, leap years, both scales, all trail endpoints, gaps and switching.');
   assert.deepEqual(errors,[]);
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
