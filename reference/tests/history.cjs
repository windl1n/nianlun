const fixture=require('./context.cjs');
const {chromium}=require('playwright'),{pathToFileURL}=require('node:url'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({executablePath:fixture.executablePath,headless:true,args:['--disable-gpu']});
 try{
   const p=await b.newPage({viewport:{width:390,height:844},locale:'zh-CN',timezoneId:'Asia/Shanghai',colorScheme:'light',hasTouch:true,reducedMotion:'reduce'});
   const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.error(e)});p.setDefaultTimeout(4200);
   await fixture.setTestDate(p);await p.goto(pathToFileURL(fixture.snapshot).href,{waitUntil:'domcontentloaded'});
   const l=s=>p.locator(s),tap=key=>l('[data-act="'+key+'"]:visible').first().tap(),snap=async(n)=>{
      await p.waitForTimeout(170);await p.screenshot({path:path.join(fixture.shots,'check-'+n+'.png')})
   },attr=async(s,k)=>+(await l(s).first().getAttribute(k)),sum=async(s,k)=>l(s).evaluateAll((els,k)=>els.reduce((t,e)=>t+Number(e.dataset[k]),0),k);
   const v=()=>attr('.nl-fraction','data-total'),raw=()=>attr('.nl-fraction-raw','data-total'),cap=()=>attr('.nl-fraction','data-capacity'),lim=()=>attr('#nl-stats-graph','data-limit');
   const graph=async()=>{assert.equal(await l('#nl-stats-graph [d*="NaN"], #nl-stats-graph [d*="Infinity"], #nl-stats-graph [d*="undefined"]').count(),0)};
   await tap('page:ring');await tap('mode:years');await graph();
   assert.equal(await l('[data-orbit]').count(),6);assert.equal(await l('[data-date]').count(),72);assert.equal(await v(),19450);
   const orbits=()=>l('[data-orbit]').evaluateAll(es=>es.map(e=>+e.dataset.orbit));
   const original=await orbits();assert.deepEqual(original,[2021,2022,2023,2024,2025,2026]);
   await l('path[data-date="2023-03"]').tap();assert.deepEqual(await orbits(),original);assert.match(await l('.nl-month-panel h2').innerText(),/2023 年 3 月/);
   assert.equal(await sum('path[data-date^="2023"]','min'),await v());
   const orig=await v();await tap('weight:e');assert.equal(await raw(),orig);assert.ok(await v()<orig);assert.ok(await l('path.nl-ghost').count()>40);
   assert.equal(await sum('path[data-date^="2023"]','raw'),orig);assert.equal(await sum('path[data-date^="2023"]','min'),await v());
   await tap('skyunit:days');await tap('skyzoom');assert.equal(await l('path[data-date]').count(),2191);await graph();
   assert.equal(await sum('path[data-date^="2023"]','min'),await v());assert.equal(await sum('path[data-date^="2023"]','raw'),orig);
   await tap('orbit:2024');assert.equal(await cap(),527040);assert.equal(await l('path[data-date="2024-02-29"]').count(),1);
   await tap('skyunit:months');await tap('query:fun');assert.equal(await l('.nl-compare').count(),0);assert.equal(await l('.nl-ghost').count(),0);
   await tap('query:all');assert.ok(await l('.nl-ghost').count());await tap('orbit:2026');
   console.log('PASS selection and totals on concentric annual rings, 72 months, 2191 days, leap days, ghosts, filtering.');
   const local=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('nianlun:demo-v1')).db),load=async db=>{await p.evaluate(db=>localStorage.setItem('nianlun:demo-v1',JSON.stringify({db})),db);await p.reload();await tap('page:ring')};
   const example=await local();delete example.seedDepth;await load(example);await tap('mode:years');
   assert.deepEqual(await orbits(),[2024,2025,2026]);await snap('old');
   const record=(id,date,min,eff=1,a='p')=>({id,date,min,eff,a,monthly:date.length===7,note:'',pos:null,round:1,ord:1000});
   const days=[record('a','2026-12-02',40,0),record('b','2026-12-05',30,2),record('c','2026-12-09',20,.3,'t'),record('d','2026-12-12',60,.5),record('e','2026-12-13',10,1.5),record('z','2026-12',90),record('old','2018-01-01',60,2)];
   const db={...example,demo:false,entries:days};await load(db);await tap('mode:years');assert.deepEqual(await orbits(),original);
   await tap('orbit-period:-1');await tap('orbit-period:-1');await tap('orbit-period:-1');assert.deepEqual(await orbits(),[2018,2019,2020,2021,2022,2023]);
   await tap('orbit:2018');assert.equal(await v(),60);await tap('orbit-period:0');assert.equal(await v(),250);
   await tap('weight:e');assert.equal(await raw(),250);assert.equal(await v(),215);assert.equal(await attr('[data-date="2026-12"]','data-min'),215);
   await tap('skyunit:days');assert.equal(await sum('[data-date^="2026"]','min'),125);assert.equal(await sum('[data-date^="2026"]','raw'),160);
   await tap('mode:month');assert.equal(await v(),215);await graph();
   const limit=await lim();assert.ok(limit>=60&&limit<100);
   const sample=(d,kind)=>attr('path.'+kind+'[data-sample="2026-12-'+d+'"]','data-height');
   assert.equal(await sample('02','nl-ghost'),70);assert.equal(await l('.nl-pulse[data-sample="2026-12-02"]').count(),0);
   assert.equal(await sample('05','nl-pulse'),2*(await sample('05','nl-ghost')));
   assert.equal(await sample('09','nl-pulse'),await sample('09','nl-ghost'));
   assert.equal(await sample('12','nl-pulse'),.5*(await sample('12','nl-ghost')));
   assert.equal(await l('.nl-ghost[data-sample="2026-12-15"]').count(),0);await snap('edge');
   await tap('weight:t');assert.equal(await lim(),limit);assert.equal(await v(),250);assert.equal(await l('.nl-ghost').count(),0);
   await tap('weight:e');await tap('scale:growth');await graph();assert.equal(await lim(),limit);assert.ok(await l('.nl-ghost').count());await snap('edge-growth');
   await tap('scale:clock');await graph();assert.equal(await sum('[data-range]','time'),125);assert.ok(await l('.nl-ghost').count());
   await tap('mode:stack');await graph();assert.equal(await sum('[data-date]','min'),125);assert.ok(await l('.nl-ghost').count());
   console.log('PASS original data stays intact on upgrade, seven+ year navigation, 0x, 0.5x, 1.5x, 2x, disabled, monthly backfills, shared scale.');
   await load({...db,entries:[]});await tap('mode:years');assert.equal(await v(),0);assert.equal(await l('.nl-comet').count(),0);await tap('weight:e');await graph();await tap('mode:month');await graph();assert.equal(await l('.nl-pulse,.nl-ghost').count(),0);
   await load({...db,entries:[record('A','2026-12-01',30,0),record('B','2026-12-13',20,0)]});await tap('mode:month');await tap('weight:e');await graph();assert.equal(await v(),0);assert.equal(await raw(),50);assert.equal(await l('.nl-pulse').count(),0);assert.ok(await l('.nl-ghost').count());await snap('zero');
   await load({...db,entries:[record('huge','2026-12',44640),record('over','2026-12-10',1440,3)]});await tap('mode:month');await tap('weight:e');assert.equal(await attr('.nl-fraction','data-share'),1);assert.equal(await v(),48960);await tap('scale:clock');await graph();
   assert.deepEqual(errors,[]);console.log('PASS no data, all zero effective, over 100%, no invalid SVG, no script errors.');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
