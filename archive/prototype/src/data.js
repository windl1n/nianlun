const root=document.getElementById('treediary'),isInline=root.dataset.env==='inline',app=root.querySelector('.nl-app'),header=root.querySelector('.nl-top'),main=root.querySelector('.nl-main'),dlg=root.querySelector('dialog'),toast=root.querySelector('.nl-note');
const $=s=>root.querySelector(s), $$=s=>Array.from(root.querySelectorAll(s)), esc=s=>String(s??'').replace(/[&<>"']/g,v=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[v]));
const pad=n=>String(n).padStart(2,'0'),dt=d=>new Date(d+'T12:00:00'),ymd=x=>x.getFullYear()+'-'+pad(x.getMonth()+1)+'-'+pad(x.getDate()),plus=(d,n)=>{let x=dt(d);x.setDate(x.getDate()+n);return ymd(x)},monday=d=>plus(d,-((dt(d).getDay()+6)%7)),dayN=d=>+d.slice(-2),monthN=d=>+d.slice(5,7),yearN=d=>+d.slice(0,4),md=d=>monthN(d)+'月'+dayN(d)+'日',weekd=d=>'周'+'日一二三四五六'[dt(d).getDay()],daysIn=(y,m)=>new Date(y,m,0).getDate(),stamp=(y,m,d=1)=>ymd(new Date(y,m-1,d,12)),uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(-5);
const today=ymd(new Date()),wk=monday(today),cacheKey='nianlun:demo-v1',num=n=>Math.round(n*100)/100,cnMonth=d=>yearN(d)+'年 '+monthN(d)+'月';
const sum=(list,fn=x=>x)=>num(list.reduce((t,r)=>t+fn(r),0)),fmt=t=>t>=60?Math.floor(t/60)+'小时'+(num(t%60)?num(t%60)+'分钟':''):num(t)+'分钟';
const rich=t=>t>=60?Math.floor(t/60)+'<small>时</small>'+(num(t%60)?num(t%60)+'<small>分</small>':''):num(t)+'<small>分钟</small>';
const textIcon={'search':'⌕','circle-dot':'◉','circle-pause':'Ⅱ','funnel':'▽','bookmark':'☆','list-plus':'＋','arrow-up-down':'⇅','sparkles':'✧','mountain':'△','ellipsis':'⋯','list-filter':'≡','arrow-up':'↑','check':'✓','folder-plus':'＋','folder':'目','settings-2':'⚙','info':'ⓘ','chevron-up':'⌃','chevron-left':'‹','chevron-right':'›','chevron-down':'⌄','chevrons-up-down':'⇅','arrow-up-right':'↗','arrow-left':'←','arrow-right':'→','x':'×','piano':'琴','book-open':'书','tv-minimal-play':'剧','feather':'文','gamepad-2':'游','plus':'＋','minus':'−','trash-2':'删','calendar-days':'日','circle-check':'✓','pin':'◦','target':'◎','notebook-text':'▤','layers':'◇','settings':'⚙','sliders-horizontal':'≡','pen-line':'✎','pencil':'✎','repeat-2':'↻','rotate-ccw':'↺','guitar':'弦','footprints':'行','sprout':'芽','headphones':'听','laptop':'研','music':'♫','dumbbell':'练','palette':'画','coffee':'茶','languages':'译','camera':'摄'};
const ico=k=>'<i data-lucide="'+k+'" data-alt="'+(textIcon[k]||'·')+'" aria-hidden="true"></i>',icons=()=>globalThis.lucide?.createIcons({attrs:{width:18,height:18}});
const aBtn=(act,html,cl='',label='',extra='')=>`<button type="button" class="${cl}" data-act="${esc(act)}" ${label?'aria-label="'+esc(label)+'"':''} ${extra}>${html}</button>`;
const arrow=(act,icon,label,disabled=false)=>aBtn(act,ico(icon),'nl-mini',label,disabled?'disabled':'');
const chip=(a,sm=false)=>`<span class="nl-chip tone-${a.color}${sm?' sm':''}">${ico(a.icon)}</span>`;
const tones=['pine','ochre','lilac','blue','rose','bronze'];
const shapeList=['piano','book-open','tv-minimal-play','feather','gamepad-2','guitar','footprints','coffee','languages','sprout','dumbbell','palette','headphones','camera','laptop','music'];
const baseActivities=[
{id:'p',name:'练琴',cat:'音乐',icon:'piano',color:'pine',eff:true,step:0,unit:'',last:20,pin:true},
{id:'b',name:'百年孤独',cat:'阅读',icon:'book-open',color:'ochre',eff:false,step:0,unit:'页',total:360,last:30,pin:true},
{id:'t',name:'灵能百分百',cat:'动画',icon:'tv-minimal-play',color:'lilac',eff:false,step:20,unit:'集',total:12,last:20,pin:true},
{id:'w',name:'写随笔',cat:'写作',icon:'feather',color:'blue',eff:true,step:0,unit:'',last:30,pin:true},
{id:'g',name:'独立游戏',cat:'游戏',icon:'gamepad-2',color:'rose',eff:false,step:0,unit:'',last:40,pin:true}
].map(a=>({...a,status:'active',round:1}));
const sampleHistory=[
 {id:'gtr',name:'指弹吉他入门',cat:'音乐',icon:'guitar',color:'pine',eff:false,step:0,unit:'课',total:12,last:30,pin:false,status:'pause',round:1},
 {id:'trav',name:'小王子',cat:'阅读',icon:'book-open',color:'ochre',eff:false,step:0,unit:'页',total:96,last:30,pin:false,status:'done',round:1}
];
const fresh=()=>({ver:1,anchor:today,demo:true,historyExamples:true,seedDepth:6,step:10,acts:structuredClone([...baseActivities,...sampleHistory]),prefs:{groups:false,closed:[]},entries:[],suppress:[],combos:[{id:'fun',name:'娱乐',cats:['动画','游戏'],ids:[]}],corrections:[]});
function random(seed){return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}}
function seed(anchor){
  const rand=random(101),rec=[],start=monday(anchor),back=yearN(anchor)-2,put=(date,a,min,note='',pos=null,eff=1)=>{let n=rec.length;rec.push({id:'s'+n,date,a,min,note,pos,eff,round:1,ord:n})};
  let x=stamp(back,1);
  while(x<start){
    let sat=dt(x).getDay()===0||dt(x).getDay()===6;
    if(rand()>.20){
      if(rand()>.29)put(x,'p',[10,20,30,40,50,60][Math.floor(rand()*6)],'',null,[.7,.8,.9,1,1,1.2][Math.floor(rand()*6)]);
      if(rand()>.44)put(x,'w',10*Math.ceil(rand()*7),'',null,rand()>.6?.8:1);
      if(rand()>(sat?.32:.76))put(x,'g',10*Math.ceil(rand()*10));
    }
    x=plus(x,1)
  }
  put(plus(start,-7),'b',30,'第一章',18);put(plus(start,-6),'t',20,'S1E1',1);put(plus(start,-5),'b',40,'',36);
  put(plus(start,-4),'t',20,'S1E2',2);put(plus(start,-3),'t',20,'S1E3',3);put(plus(start,-2),'b',20,'',51);put(plus(start,-1),'t',20,'S1E4',4);
  const week=[
   [['p',30,'琶音与音阶',null,.9],['b',20,'',62],['w',40,'窗边的光']],
   [['b',30,'',74],['t',20,'S1E5',5],['g',60,'探索新地图']],
   [['p',40,'练习左手',null,1.1],['w',30,'修改开头'],['t',20,'S1E6',6]],
   [['p',20,'音阶'],['b',40,'',91],['g',30,'支线任务']],
   [['b',20,'',100],['t',20,'S1E7',7],['w',50,'冬日散记',null,.8]],
   [['g',90,'新的章节'],['w',20,'整理灵感'],['p',60,'慢练第二段',null,1.2]],
   [['t',20,'S1E8',8],['b',30,'读完第四章',126],['p',20,'练习左手和弦',null,.9]]
  ];
  week.forEach((arr,i)=>{const day=plus(start,i);if(day<=anchor)arr.forEach(r=>put(day,...r))});
  // Append older demo years without renumbering the previously editable records.
  if(db.seedDepth===6){
    const old=random(225),seasons=[
      [.08,.13,.36,.41,.56,.25,.19,.12,.19,.51,.62,.74],
      [.74,.52,.32,.24,.52,.67,.92,.87,.77,.38,.41,.32],
      [.27,.36,.76,.85,.94,.67,.39,.66,.79,.89,.97,.67]
    ];
    for(let y=back-3;y<back;y++)for(let m=1;m<=12;m++){
      const rate=seasons[y-back+3][m-1];
      for(let d=1;d<=daysIn(y,m);d++){
        const dd=stamp(y,m,d);
        if(old()<rate*.84)put(dd,'p',10*Math.ceil(old()*7),'',null,[.6,.8,.9,1,1.2][Math.floor(old()*5)]);
        if(old()<rate*.77)put(dd,'w',10*Math.ceil(old()*9),'',null,[.4,.6,.8,1][Math.floor(old()*4)]);
        if(old()<rate*.46)put(dd,'g',10*Math.ceil(old()*10))
      }
    }
  }
  // Only the new demo includes historical examples of each activity state.
  if(db.historyExamples&&db.acts.some(a=>a.id==='gtr')&&db.acts.some(a=>a.id==='trav')){
     for(let k=1;k<=6;k++)put(stamp(yearN(anchor)-1,4,k*3),'gtr',k%2===0?30:40,'',k);
     for(let k=1;k<=4;k++)put(stamp(yearN(anchor)-1,8,8+k),'trav',k===4?20:30,'',k*24)
  }
  return rec
}
let storageOK=true,db=fresh(),view={page:isInline?'activities':'home',week:wk,focus:'',rd:today,query:'all',tab:'active',...statPrefs(),prefsVersion:1};
function restore(src){
  if(src?.db?.ver!==1)return;
  db=src.db;
  if(db.prefs.stats!==undefined)db.prefs.stats=statPrefs();
  useStatPrefs();
  if(isInline&&src.view){
    if(src.view.prefsVersion===1)Object.assign(view,src.view);
    else Object.assign(view,{page:'activities',tab:'active'})
  }
}
try{restore(isInline?globalThis.openai?.widgetState?.privateContent:JSON.parse(localStorage.getItem(cacheKey)||'null'))}catch{storageOK=false}
let base=[],logs=[],actMap={};
const rowsByActivity=new Map();
const activity=id=>actMap[id],activeActs=()=>db.acts.filter(a=>a.status==='active'),categories=()=>db.catList.map(c=>c.name);
const actual=(r,w=false)=>w&&activity(r.a)?.eff?num(r.min*(r.eff??1)):r.min,minutes=(rs,w=false)=>sum(rs,r=>actual(r,w));
const byTime=(a,b)=>b.date.localeCompare(a.date)||b.ord-a.ord;
function buildData(reseed=false){
 if(!Array.isArray(db.catList))db.catList=[];
 for(const a of db.acts)if(!db.catList.some(c=>c.name===a.cat))db.catList.push({name:a.cat,icon:a.cat==='音乐'?'music':a.icon,color:a.color});
 if(reseed||!base.length) base=db.demo?seed(db.anchor):[];
 let hidden=new Set(db.suppress);actMap=Object.fromEntries(db.acts.map(a=>[a.id,a]));
 logs=[...db.entries,...base.filter(r=>!hidden.has(r.id))].filter(r=>activity(r.a)).sort(byTime);
 // Index once per data change so typing in the activity list never rescans the journal per row.
 rowsByActivity.clear();
 for(const r of logs){
   if(!rowsByActivity.has(r.a))rowsByActivity.set(r.a,[]);
   rowsByActivity.get(r.a).push(r)
 }
}
buildData(true);
function save(){
 if(!isInline){
   try{localStorage.setItem(cacheKey,JSON.stringify({db}));storageOK=true}catch{storageOK=false}
 }else if(globalThis.openai?.setWidgetState){
    let snap={modelContent:{page:view.page,view:view.mode,...(view.page==='ring'?{style:view.mode==='years'?view.skyStyle:view.mode==='year'?view.yearScale:view.mode==='month'?view.scale:'days',weighted:!!view.weighted,unit:view.mode==='years'?view.skyUnit:null}:{})},privateContent:{db,view}};
    if(new Blob([JSON.stringify(snap)]).size<15800){try{Promise.resolve(window.openai.setWidgetState(snap)).catch(()=>{})}catch{}}
 }
}
function refresh(reseed=false){buildData(reseed);save();render()}
const rowsFor=a=>rowsByActivity.get(a.id)||[],curRows=a=>rowsFor(a).filter(r=>r.round===a.round);
function progress(a){
 const found=[...curRows(a).filter(r=>r.pos!==null&&r.pos!==''&&r.pos!==undefined),...db.corrections.filter(c=>c.a===a.id&&c.round===a.round)].sort(byTime);
 return found[0]?.pos??0
}
function position(a){return a.unit?progress(a)+(a.total?' / '+a.total:'')+' '+esc(a.unit):''}
const comboOf=()=>db.combos.find(c=>c.id===view.query) || (view.query==='temp'?view.custom:null);
function selected(){
 const c=comboOf();return !c?db.acts:db.acts.filter(a=>c.cats.includes(a.cat)||c.ids.includes(a.id))
}
function badge(d){return d===today?'今天':d===plus(today,-1)?'昨天':weekd(d)}
function dayTitle(d){return `<span>${yearN(d)===yearN(today)?'':yearN(d)+'年'}${md(d)}</span><span class="nl-quiet">${badge(d)}</span>`}
function options(xs,val){return xs.map(item=>{const [v,n]=Array.isArray(item)?item:[item,item];return `<option value="${esc(v)}" ${v==val?'selected':''}>${esc(n)}</option>`}).join('')}
const statusText=s=>({active:'进行中',done:'已完成',pause:'已暂停'})[s];
const switcher=(key,items,aria)=>`<div class="nl-seg" role="group" aria-label="${aria}">${items.map(([val,txt,act])=>aBtn(act,txt,key===val?'on':'','','aria-pressed="'+(key===val)+'"')).join('')}</div>`;
function rangeField(val,cls=''){
 return `<label class="nl-date-pick ${cls}">${ico('calendar-days')}<span>${val===today?'今天':yearN(val)===yearN(today)?md(val):val}</span>${ico('chevron-down')}<input type="date" aria-label="选择日期" name="date" value="${val}" min="1901-01-01" max="${today}"></label>`
}
