const fixture=require('./context.cjs');
const {chromium}=require('playwright'),path=require('node:path'),{pathToFileURL}=require('node:url'),assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({executablePath:fixture.executablePath,headless:true,args:['--disable-gpu']});
try{
 const p=await browser.newPage({locale:'zh-CN',timezoneId:'Asia/Shanghai',viewport:{width:390,height:844},hasTouch:true});
 const loc=s=>p.locator(s),tap=k=>loc('[data-act="'+k+'"]:visible').first().click(),shot=n=>p.screenshot({path:path.join(fixture.shots,'v6-'+n+'.png')}),resize=(width,height=760)=>p.setViewportSize({width,height});
 p.setDefaultTimeout(3000);
 await fixture.setTestDate(p);await p.goto(pathToFileURL(fixture.snapshot).href);
 await tap('page:settings');await loc('[data-pref=trueSpan]').selectOption('true');
 await p.evaluate(()=>document.querySelector('.nl-stat-prefs').scrollIntoView({block:'center'}));await shot('scroll-prefs');await resize(320,703);
 await p.evaluate(()=>document.querySelector('.nl-stat-prefs').scrollIntoView({block:'center'}));await shot('scroll-prefs-320');
 await p.evaluate(()=>{
 const obj=JSON.parse(localStorage.getItem('nianlun:demo-v1')),db=obj.db;
 for(let i=0;i<385;i++)db.acts.push({...db.acts[0],id:'act'+i,name:'周末读书会 The BOOK 新书精读 '+i,cat:'阅读',status:['active','done','pause'][i%3]});
 db.catList.push({name:'英文小说',color:'pine',icon:'feather'});
 localStorage.setItem('nianlun:demo-v1',JSON.stringify(obj))
 });
 await p.reload();await tap('page:activities');
 await shot('many');for(let w of [320,350,375,390,420,640,650,671,720,825,1120]){
  await resize(w);let overflow=await p.evaluate(()=>[...document.querySelectorAll('.nl-activity-states button,.nl-activity-states .nl-seg,.nl-activity-toolbar')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.innerText.slice(0,12),e.scrollWidth-e.clientWidth]));
  if(overflow.length)console.log(w,overflow)
 }
 await loc('#nl-act-search').fill('book 384');assert.equal(await loc('.nl-act-row').count(),1);
 await loc('#nl-act-search').fill('ＢＯＯＫ ３０');assert.equal(await loc('.nl-act-row').count(),6);
 await loc('#nl-act-search').fill('英文小说');assert.equal(await loc('.nl-act-box').count(),1);assert.match(await loc('.nl-act-box').innerText(),/添加第一项活动/);
 await resize(320,700);await tap('page:ring');await tap('new-combo');await shot('big-list');
 await loc('#nl-filter-search').fill('book 384');await shot('big-list-search');
 await resize(360,460);await shot('keyboard');
 await loc('[value="act384"]').check();await loc('dialog [name=name]').fill('选书');await loc('dialog [type=submit]').tap();
 console.log('PASS small-screen actions and large list');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1})
