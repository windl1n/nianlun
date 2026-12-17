const fixture=require('./context.cjs');
const {chromium}=require('playwright'),path=require('node:path'),{pathToFileURL}=require('node:url');
(async()=>{const b=await chromium.launch({executablePath:fixture.executablePath,headless:true,args:['--disable-gpu']});
try{const p=await b.newPage({locale:'zh-CN',timezoneId:'Asia/Shanghai',viewport:{width:390,height:844},hasTouch:true});
p.setDefaultTimeout(2500);p.on('pageerror',e=>console.error(e));await fixture.setTestDate(p);await p.goto(pathToFileURL(fixture.snapshot).href);
let bad=[];
for(const pg of ['home','activities','ring','settings']){
 await p.locator('[data-act="page:'+pg+'"]:visible').last().click();
 for(const width of [320,350,375,390,430,540,640,641,650,720,768,825,855,920,940,1024,1200,1440]){
   await p.setViewportSize({width,height:800});const issues=await p.evaluate(()=>{
    const arr=[...document.querySelectorAll('button,h1,h2,.nl-block,.nl-entry-info,.nl-bar,.nl-table-row,.nl-legend,.nl-core,.nl-forest-n,.nl-seg,.nl-filters')];
    return [document.body.scrollWidth>innerWidth?'body':'',...arr.filter(el=>el.offsetWidth>0&&(el.getBoundingClientRect().right>innerWidth+1||el.getBoundingClientRect().left<-1||el.scrollWidth>el.clientWidth+3)).map(e=>e.className+' '+(e.scrollWidth-e.clientWidth)+'px')].filter(Boolean)
   });if(issues.length)bad.push([pg,width,...new Set(issues)]);
 }
}
console.log('Horizontal bounds check across 4 screens x 18 widths',JSON.stringify(bad));if(bad.length)throw Error("Layout overflow");
}finally{await b.close()}})()
