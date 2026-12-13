const nav=[['home','notebook-text','记录'],['activities','layers','活动'],['ring','target','年轮'],['settings','settings','设置']];
let feedObserver=null,feedKey='',feedLimit=0,feedGroups=[],scrollTimer=0;
function handleScroll(e){
 if(root.clientWidth>640||dlg.open)return;
 if(e.target!==document&&e.target!==main&&!e.target.closest?.('.nl-stream-body'))return;
 app.classList.add('nl-scrolling');
 clearTimeout(scrollTimer);scrollTimer=setTimeout(()=>app.classList.remove('nl-scrolling'),260)
}
document.addEventListener('scroll',handleScroll,{capture:true,passive:true});
function render(){
 feedObserver?.disconnect();
 const lastGraph=$('#nl-stats-graph'),prior=$('.nl-stream-body'),oldScroll=prior?.scrollTop||0,prevKey=feedKey;
 app.dataset.page=view.page;
 header.innerHTML=`<div class="nl-bar">${aBtn('page:home','<span class="nl-mark"><b><b><b><b></b></b></b></b></span><strong>年轮</strong>','nl-logo','年轮首页')}
 <nav aria-label="主要页面">${nav.map(([p,i,label])=>aBtn('page:'+p,ico(i)+'<span>'+label+'</span>',view.page===p?'sel':'','',view.page===p?'aria-current="page"':'')).join('')}</nav>
 <div class="nl-top-actions">${isInline||root.hasAttribute('data-sim')?'':aBtn('sim',ico('smartphone')+'手机预览','nl-sim')} ${aBtn('quick',ico('plus')+'记一笔','nl-pri nl-head-add')}${aBtn('page:settings',ico('settings'),'nl-cog','设置')}</div></div>
 ${view.page!=='home'?'':aBtn('quick',ico('plus'),'nl-fab','记一笔')}
 ${root.hasAttribute('data-sim')?aBtn('sim',ico('monitor')+'返回桌面布局','nl-sim-back'):''}`;
 main.innerHTML=({home:home,activities:activities,ring:ringPage,settings:settings}[view.page]||home)();
 if(view.page==='activities')bindActivityList();
 icons(); if(view.page==='home'){paintForest();startPaging();if(prevKey===feedKey&&oldScroll&&$('.nl-stream-body'))$('.nl-stream-body').scrollTop=oldScroll}if(view.page==='ring')drawRing(lastGraph);
}
function streamDays(start,end){
 let html='';
 for(let i=start;i<end;i++){
  let [date,rs]=feedGroups[i],previous=i?feedGroups[i-1][0]:null;
  if(date<view.week&&(!previous||monday(date)!==monday(previous))){
   const w=monday(date),label=yearN(w)===yearN(today)?'':yearN(w)+' 年 ';
   html+=`<div class="nl-old-week">${label}${md(w)} – ${md(plus(w,6))}</div>`
  }
  html+=`<div class="nl-day-group" data-stream-date="${date}"><div class="nl-day-head"><div>${dayTitle(date)}</div><span>${rs.length} 笔 · ${fmt(minutes(rs))}</span></div>${rs.map(r=>logRow(r)).join('')}</div>`
 }
 return html
}
function ledger(list){
 const key=view.week+'|'+view.focus;
 if(feedKey!==key){feedKey=key;feedLimit=10}
 const days=new Map();
 for(const r of list){if(!days.has(r.date))days.set(r.date,[]);days.get(r.date).push(r)}
 feedGroups=[...days];
 if(!feedGroups.length)return `<div class="nl-empty">${ico('notebook-pen')}<span>${view.focus?'这一天还没有记录':'还没有记录'}</span>${aBtn('quick',ico('plus')+'记一笔','nl-secondary')}</div>`;
 const upto=Math.min(feedGroups.length,feedLimit);
 const noWeek=view.focus&&feedGroups[0][0]!==view.focus?'<div class="nl-nothing">'+md(view.focus)+' 没有记录</div>':feedGroups[0][0]<view.week?'<div class="nl-nothing">所选周没有记录</div>':'';
 return `<div class="nl-stream-body">${noWeek}${streamDays(0,upto)}<div class="nl-stream-end">${upto<feedGroups.length?'':'已到最早的记录'}</div></div>`
}
function startPaging(){
 const sentinel=$('.nl-stream-end');
 if(!sentinel||feedLimit>=feedGroups.length)return;
 const list=$('.nl-stream-body');
 const scrollRoot=isInline?(root.clientWidth<=640?main:list):null;
 feedObserver=new IntersectionObserver(items=>{
    if(!sentinel.isConnected||!items[0]?.isIntersecting)return;
    const end=Math.min(feedLimit+10,feedGroups.length);
    sentinel.insertAdjacentHTML('beforebegin',streamDays(feedLimit,end));icons();feedLimit=end;
    if(end>=feedGroups.length){sentinel.textContent='已到最早的记录';feedObserver.disconnect()}
 },{root:scrollRoot,rootMargin:'0px 0px 500px 0px'});feedObserver.observe(sentinel)
}
function logRow(r,weight=false){
 let a=activity(r.a),hint=r.note||(a.unit&&r.pos!=null?'第 '+r.pos+' '+a.unit:a.cat);
 return aBtn('edit:'+r.id,`${chip(a)}<span class="nl-entry-info"><b>${esc(a.name)}</b> <span class="nl-remark">${esc(hint)}</span></span><span class="nl-end">${weight&&r.min!==actual(r,true)?'<span class="nl-base-time">原 '+fmt(r.min)+'</span>':a.eff&&r.eff!==1?'<span class="nl-weight">× '+num(r.eff)+'</span>':''}<b>${rich(actual(r,weight))}</b>${ico('chevron-right')}</span>`,'nl-entry','编辑 '+a.name+' '+fmt(r.min))
}
function home(){
 const ws=view.week,we=plus(ws,6),week=Array.from({length:7},(_,i)=>plus(ws,i));
 const sample=logs.filter(r=>!r.monthly&&r.date>=ws&&r.date<=we),inWeek=new Set(sample.map(r=>r.a));
 const shown=db.acts.filter(a=>inWeek.has(a.id)||(a.pin&&a.status==='active'));
 const period=ws===wk?today:we, monthData=logs.filter(r=>r.date.startsWith(period.slice(0,7)));
 const dayCol=d=>d===(view.focus||(ws===wk?today:''))?' chosen':'';
 const spot=ws===wk?today:we, title=monthN(ws)===monthN(we)?cnMonth(spot):yearN(ws)+'年 '+monthN(ws)+'–'+monthN(we)+'月';
 const row=(act,children,type='')=>{
   const isGroup=type==='category',single=!isGroup||children.length===1;
   const a=children[0],name=isGroup?act.cat:a.name,rs=sample.filter(r=>children.some(c=>c.id===r.a));
   let trigger=isGroup?'group:'+db.acts.indexOf(a):'detail:'+a.id;
   const icon=isGroup?ico(db.prefs.closed.includes(a.cat)?'chevron-right':'chevron-down'):chip(a,true);
   return `<div class="nl-table-row tone-${a.color} ${type}">
   ${aBtn(trigger,icon+'<span>'+esc(name)+'</span>','nl-activity-name',isGroup?'展开或收起'+name:'查看'+name)}
   ${week.map(d=>{
    const val=minutes(rs.filter(r=>r.date===d)),future=d>today;
    const act=single?'add:'+a.id+':'+d:'cat-add:'+db.acts.indexOf(a)+':'+d;
    return aBtn(act,'<span>'+(val||'–')+'</span>','nl-cell '+(val?'filled':'void')+dayCol(d),name+' '+md(d)+' '+(val?fmt(val):'无记录')+'，追加记录',
      (future?'disabled ':'')+'style="--tint:'+Math.min(35,Math.round(8+val*.28))+'%"')
   }).join('')}<span class="nl-sum">${minutes(rs)||'–'}</span></div>`
 };
 const rows=db.prefs.groups?[...new Set(shown.map(a=>a.cat))].map(c=>{let cs=shown.filter(a=>a.cat===c);return row(cs[0],cs,'category')+(db.prefs.closed.includes(c)?'':cs.map(a=>row(a,[a],'sub')).join(''))}).join(''):shown.map(a=>row(a,[a])).join('');
 const matrix=`<section class="nl-block nl-week">
  <div class="nl-matrix-head"><h1>${title}</h1>
    <div class="nl-arrows">${arrow('week:-1','chevron-left','上一周')}${aBtn('week:0','本周','nl-week-now','回到本周')}${arrow('week:1','chevron-right','下一周',ws>=wk)}</div>
  </div>
  <div class="nl-grid">
    <div class="nl-table-row head">
      ${aBtn('grouping',(db.prefs.groups?'分类':'活动')+ico('chevrons-up-down'),'nl-by','切换分类或活动视图')}
      ${week.map((d,i)=>aBtn('focus:'+d,'<small>'+'一二三四五六日'[i]+'</small><b>'+dayN(d)+'</b>','nl-date'+dayCol(d),md(d)+'的记录',d>today?'disabled':'')).join('')}<span class="nl-sum">合计</span>
    </div>
    ${rows||aBtn('quick','添加本周第一笔记录','nl-more')}
    <div class="nl-table-row foot"><div>合计 <span>分钟</span></div>${week.map(d=>aBtn('focus:'+d,minutes(sample.filter(r=>d===r.date))||'–','nl-tot'+dayCol(d),md(d)+'时长合计',d>today?'disabled':'')).join('')}<span class="nl-sum">${minutes(sample)}</span></div>
  </div></section>`;
 const current=logs.filter(r=>!r.monthly&&r.date<=(view.focus||we));
 const stream=`<section class="nl-block nl-stream"><div class="nl-block-title"><h2>记录流水</h2>${view.focus?aBtn('focus:all','查看整周'+ico('arrow-right'),'nl-link'):`<span class="nl-day-sum">${view.week===wk?'本周':'所选周'} <b>${rich(minutes(sample))}</b></span>`}</div>${ledger(current)}</section>`;
 const currentActs=activeActs().filter(a=>a.unit);
 const progressBlock=`<section class="nl-block nl-progress"><div class="nl-block-title"><h2>活动进度</h2>${aBtn('page:activities','全部'+ico('chevron-right'),'nl-link')}</div>
 ${currentActs.length?currentActs.slice(0,4).map(a=>aBtn('detail:'+a.id,`<span class="nl-progress-name">${chip(a,true)}<b>${esc(a.name)}</b><span>${position(a)}</span></span>${meter(a)}`,'nl-progress-row tone-'+a.color)).join(''):aBtn('page:activities','选择要追踪进度的活动 '+ico('arrow-right'),'nl-more')}</section>`;
 const dated=monthData.filter(r=>!r.monthly);
 const hero=`<button class="nl-forest" type="button" data-act="peek:${period}" aria-label="查看${monthN(period)}月的月轮"><canvas aria-hidden="true"></canvas>
 <span class="nl-forest-title"><span>${monthN(period)} 月投入</span><span class="nl-forest-link">查看月轮 ${ico('arrow-up-right')}</span></span>
 <span class="nl-forest-graph">${miniRing(period,dated,minutes(monthData))}<span class="nl-forest-n"><strong>${rich(minutes(monthData))}</strong><span>${'占全月 '+ratioText(minutes(monthData),daysIn(yearN(period),monthN(period))*1440)}</span></span></span>
 <span class="nl-mobile-sum">${monthN(period)} 月投入 <b>${rich(minutes(monthData))}</b></span></button>`;
 return `<div class="nl-home">${matrix}${hero}${stream}${progressBlock}</div>`
}
function meter(a){return a.total?`<span class="nl-meter"><span style="width:${Math.min(100,progress(a)/a.total*100)}%"></span></span>`:''}
const steps=[1,5,10,15,20,25,30,45,60].map(x=>[x,x+' 分钟']);
function settings(){
 return `<div class="nl-solo"><div class="nl-title"><h1>设置</h1></div>
 <section class="nl-block nl-set"><h2>记录偏好</h2>
 <div class="nl-setting"><div><b>基础时间单位</b><small>设置时长滚轮的间隔。可在活动中单独调整。</small></div><select id="base-unit" aria-label="基础时间单位">${options(steps,db.step)}</select></div>
 <div class="nl-setting"><div><b>按分类展开周矩阵</b><small>已记录和置顶的活动都会出现。</small></div><label class="nl-switch"><input aria-label="按分类展开周矩阵" type="checkbox" id="by-cat" ${db.prefs.groups?'checked':''}><span></span></label></div></section>
 ${statSettings()}
 <section class="nl-block nl-set"><h2>本地数据</h2>
 <div class="nl-setting"><div><b>${db.demo?'示例数据与试记':'我的记录'}</b><small>${isInline?'当前为交互预览，适合试记。':storageOK?'仅保存在当前浏览器，换设备前请先导出。':'浏览器未提供本地存储，关闭前请先导出。'}</small></div><span class="nl-quiet">${db.acts.length} 项活动</span></div>
 ${isInline?'':`<div class="nl-filetools">${aBtn('download',ico('download')+'导出备份','nl-secondary')}${aBtn('upload',ico('upload')+'导入备份','nl-secondary')}<input hidden type="file" accept=".json,application/json" id="nl-upload"></div>`}
 <div class="nl-setting"><div><b>${db.demo?'从空白开始':'载入示例'}</b><small>${db.demo?'移除预设活动和示例记录，开始自己的手记。':'用示例活动体验周矩阵和年轮。'}</small></div>${aBtn(db.demo?'clean':'restore',db.demo?'清空并开始':'载入示例','nl-secondary')}</div>
 ${db.demo?aBtn('restore',ico('rotate-ccw')+'恢复初始示例','nl-link'):''}</section>
 <div class="nl-version">年轮 · 交互原型 v0.6</div></div>`
}
function paintForest(){
 let c=$('.nl-forest canvas');if(!c)return;
 const small=root.clientWidth<825;
 const w=small?1050:820,h=small?204:930,rand=random(3856);
 const ctx=c.getContext('2d',{willReadFrequently:true});c.width=w;c.height=h;
 function wash(top,bottom,a,b){const g=ctx.createLinearGradient(0,a,0,b);g.addColorStop(0,top);g.addColorStop(1,bottom);return g}
 ctx.fillStyle=wash('#174c41','#467661',0,h*.74);ctx.fillRect(0,0,w,h);
 const glow=ctx.createRadialGradient(w*.72,h*.69,2,w*.72,h*.69,w*.7);glow.addColorStop(0,'#efcd8882');glow.addColorStop(.8,'#a6c39c08');glow.addColorStop(1,'#a6c39c00');ctx.fillStyle=glow;ctx.fillRect(0,0,w,h);
 const ridge=(f,n=11)=>{let v=Array.from({length:n+1},()=>rand()-.5);return x=>{let p=x/w*n,i=Math.floor(p),d=p-i;return ((v[i]||0)*(1-d)+(v[i+1]||0)*d)*f}};
 function fir(x,y,size){
   ctx.beginPath();ctx.moveTo(x,y-size);let width=size*(.115+rand()*.07);
   for(let j=0;j<2;j++){let sign=j===0?1:-1;if(j===1)ctx.moveTo(x,y-size);
   for(let k=1;k<=14;k++){let t=k/14,tx=x+sign*width*t*(.6+rand()*.5),ty=y-size+t*size;ctx.lineTo(tx,ty);ctx.lineTo(x+sign*width*t*.34,ty-size*.04)}
   ctx.lineTo(x,y+2);ctx.closePath()}ctx.fill()
 }
 const palette=['#9aaf90','#7a9a81','#5b8776','#396c5f','#24574f','#12473f','#0c3935'];
 for(let i=0;i<7;i++){
  let high=ridge(h*.108,5),mid=ridge(h*.029,24),lo=ridge(h*.012,90),fine=ridge(h*.005,176);
  const land=x=>(small?.6:.726)*h+h*.05*i+h*.043*Math.sin(4*x/w+2.1*i)-h*(.19+.025*i)*(x/w-.5)**2*2.25+high(x)+mid(x)+lo(x)+fine(x);
  ctx.fillStyle=wash(palette[i],i<5?'#79a48e':palette[i],h*.75,h*.99);ctx.beginPath();ctx.moveTo(-5,h+2);
  for(let x=0;x<=w;x+=1)ctx.lineTo(x,land(x));ctx.lineTo(w+1,h+2);ctx.fill();
  if(i>=2)for(let x=0;x<w;x+=rand()*i+1){let h0=(.2+rand()*.8)*Math.pow(i,2)*1.38;if(small)h0*=.5;fir(x,land(x)+3,h0)}
 }
 ctx.fillStyle='#092f2d';if(!small)for(let k=0;k<58;k++){let x=k<30?rand()*w*.39:w-rand()*w*.34;let size=(.04+Math.abs(x/w-.5)*.38)*h*(rand()*.65+.26);fir(x,h+5,size)}
 const img=ctx.getImageData(0,0,w,h),ar=img.data;for(let i=0;i<ar.length;i+=4){let n=(rand()-.5)*11;ar[i]+=n;ar[i+1]+=n;ar[i+2]+=n}ctx.putImageData(img,0,0)
}
