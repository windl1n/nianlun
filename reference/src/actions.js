function go(page){
 main.scrollTop=0;view.page=page;toast.classList.remove('up');render();if(isInline)save();else window.scrollTo({top:0,behavior:'instant'})
}
function resetData(demo){
 const old=db;db=fresh();if(!demo){db.demo=false;db.acts=[];db.combos=[]}
 Object.assign(view,{page:'home',week:wk,focus:'',query:'all',rd:today,tab:'active'});
 activitySearch='';useStatPrefs();
 refresh(true);announce(demo?'已载入示例':'已切换为空白手记',()=>{db=old;refresh(true)})
}
function downloadData(){
 const backup={application:'nianlun',format:1,created:today,data:{...db,demo:false,entries:logs,suppress:[]}};
 const blob=new Blob([JSON.stringify(backup,null,2)],{type:'application/json'});
 let link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download='年轮备份-'+today+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000)
}
function validFile(file){
 const x=file.data,ident=s=>typeof s==='string'&&/^[a-z0-9]+$/i.test(s)&&s!=='constructor'&&s!=='prototype',str=s=>typeof s==='string',optn=n=>n==null||Number.isFinite(n)&&n>=0,validDate=d=>str(d)&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&ymd(dt(d))===d;
 return file.application==='nianlun'&&file.format===1&&x?.ver===1&&!x.demo&&validDate(x.anchor)&&steps.some(([v])=>v===x.step)&&Array.isArray(x.prefs?.closed)&&x.prefs.closed.every(str)&&Array.isArray(x.suppress)&&x.suppress.length===0&&(!x.catList||(Array.isArray(x.catList)&&x.catList.every(c=>str(c.name)&&c.name.length<=20&&tones.includes(c.color)&&shapeList.includes(c.icon))))&&Array.isArray(x.acts)&&x.acts.every(a=>str(a.name)&&str(a.cat)&&str(a.unit)&&optn(a.total)&&ident(a.id)&&tones.includes(a.color)&&shapeList.includes(a.icon)&&['active','pause','done'].includes(a.status)&&Number.isInteger(a.round)&&a.round>0&&a.round<10000&&optn(a.last)&&(!a.step||steps.some(([v])=>v===a.step)))&&Array.isArray(x.entries)&&x.entries.every(r=>ident(r.id)&&ident(r.a)&&(r.monthly?(r.date.length===7&&validDate(r.date+'-01')):validDate(r.date))&&Number.isFinite(r.min)&&r.min>0&&r.min<=(r.monthly?44640:1440)&&optn(r.pos)&&optn(r.eff)&&str(r.note)&&Number.isFinite(r.ord)&&x.acts.some(a=>a.id===r.a))&&Array.isArray(x.corrections)&&x.corrections.every(c=>ident(c.a)&&validDate(c.date)&&Number.isFinite(c.pos))&&Array.isArray(x.combos)&&x.combos.every(c=>ident(c.id)&&str(c.name)&&Array.isArray(c.ids)&&c.ids.every(ident)&&Array.isArray(c.cats)&&c.cats.every(str))
}
async function loadData(file){
 if(!file)return;
 try{
  if(file.size>2e7)throw Error();
  const src=JSON.parse(await file.text());if(!validFile(src))throw Error();
  ask('导入备份','这份备份有 '+src.data.acts.length+' 项活动、'+src.data.entries.length+' 笔记录。导入会替换当前手记，建议先导出原数据。','替换并导入',()=>{const old=db;db=src.data;if(db.prefs.stats!==undefined)db.prefs.stats=statPrefs();useStatPrefs();view.query='all';delete view.custom;view.focus='';view.tab='active';activitySearch='';refresh(true);announce('已导入备份',()=>{db=old;refresh(true)})})
 }catch{announce('无法读取，请选择年轮导出的 JSON 备份')}
}
function selectRing(d){
 view.frameYear=ringData.outer;
 view.rd=d.length===7?normalizeDay(+d.slice(0,4),+d.slice(5),dayN(view.rd)):d;
 save();render()
}
function command(str,btn){
 const [op,key,val]=str.split(':');const a=activity(key);
 switch(op){
 case 'sim':root.toggleAttribute('data-sim');window.scrollTo(0,0);break;
 case 'page':
   if(view.page==='home'&&key==='home'){view.week=wk;view.focus=''}
   if(view.page!==key){
     if(key==='activities'){view.tab='active';activitySearch=''}
     if(key==='ring')useStatPrefs()
   }
   go(key);return;
 case 'pref-mode':changeStatPref('mode',key);return;
 case 'reset-prefs':resetStatPrefs();return;
 case 'clear-search':$('.nl-activities .nl-activity-search button').click();return;
 case 'stack-order':view.stackReverse=!view.stackReverse;break;
 case 'quick':choose(view.page==='home'&&view.focus||today);return;
 case 'day-quick':choose(view.rd);return;
 case 'week':view.week=key==='0'?wk:plus(view.week,+key*7);view.focus='';break;
 case 'focus':view.focus=(view.focus===key||key==='all')?'':key;break;

 case 'grouping':db.prefs.groups=!db.prefs.groups;break;
 case 'group':{const cat=db.acts[+key].cat;db.prefs.closed=db.prefs.closed.includes(cat)?db.prefs.closed.filter(c=>c!==cat):[...db.prefs.closed,cat];break}
 case 'cat-add':choose(val,db.acts[+key].cat);return;
 case 'add':recordDialog(key,val||today);return;
 case 'edit':{const r=logs.find(r=>r.id===key);if(r)recordDialog(r.a,r.date,r);return}
 case 'close':dismiss();return;
 case 'undo':{const task=undoFn;toast.classList.remove('up');undoFn=null;if(task)task();return}
 case 'pos-minus':case 'pos-add':{const input=$('#nl-pos');input.dataset.touched='true';if(op==='pos-add')input.stepUp();else input.stepDown();return}
 case 'remove':{
 const r=logs.find(r=>r.id===key),before=structuredClone(db);ask('删除这笔记录？',(r.monthly?r.date:md(r.date))+' · '+activity(r.a).name+' · '+fmt(r.min),'确认删除',()=>{dropRow(r);refresh();announce('已删除这笔记录',()=>{db=before;refresh()})},(r.monthly?'past:':'edit:')+key);return}
 case 'history':monthEditor(a);return;
 case 'past':{const r=logs.find(r=>r.id===key&&r.monthly);if(r)monthEditor(activity(r.a),r);return}
 case 'detail':showDetail(a);return;
 case 'modify':editActivity(a);return;
 case 'cat-new':categoryEditor();return;
 case 'cat-edit':categoryEditor(+key);return;
 case 'resume-activity':resumeActivity();return;
 case 'new-for':editActivity(null,false,db.catList[+key].name);return;
 case 'new':editActivity();return;
 case 'new-add':editActivity(null,true,popContext.cat||'');return;
 case 'tab':view.tab=key;break;
 case 'fixpos':modal('修正进度',`<p class="nl-confirm-copy">${esc(a.name)} · 仅更新位置，不计入时长。</p>${positionControl(a)}${submitBtn('更新进度')}`,'nl-fix',f=>{db.corrections.push({date:today,ord:Date.now(),a:key,pos:+f.get('pos'),round:a.round});refresh();showDetail(a)},'detail:'+key);return;
 case 'state':{const before=structuredClone(db);a.status=val;dismiss();refresh();announce(a.name+' · '+statusText(val),()=>{db=before;refresh()});return}
 case 'repeat':ask('再来一遍？','保留前 '+a.round+' 遍的记录和时长，从头开始新进度。','开始第 '+(a.round+1)+' 遍',()=>{a.status='active';a.round++;view.tab='active';refresh();showDetail(a)},'detail:'+key);return;
 case 'peek':view.rd=key;view.query='all';useStatPrefs('month');go('ring');return;
 case 'onring':dismiss();view.rd=(rowsFor(a)[0]?.date||today).padEnd(10,'-01');view.custom={name:a.name,cats:[],ids:[key]};view.query='temp';useStatPrefs('year');go('ring');return;
 case 'mode':
   view.mode=key;
   view.frameYear=key==='years'?Math.min(yearN(today),yearN(view.rd)+5):null;
   break;
 case 'skyunit':view.skyUnit=key;break;
 case 'skystyle':view.skyStyle=key;break;
 case 'skyspan':view.trueSpan=!view.trueSpan;break;
 case 'skyzoom':view.skyZoom=!view.skyZoom;break;
 case 'pick-day':selectRing(key);return;
 case 'pick-week':{const idx=ringData.bucket.i+Number(key),b=ringData.bins[idx];if(b&&!b.future)selectRing(b.key);return}
 case 'orbit':view.frameYear=ringData.outer;view.rd=normalizeDay(+key,monthN(view.rd),dayN(view.rd));break;
 case 'orbit-period':{
   const yr=key==='0'?yearN(today):Math.min(yearN(today),Math.max(firstYear(),ringData.outer+Number(key)));
   view.frameYear=yr;view.rd=key==='0'?today:normalizeDay(yr,monthN(view.rd),dayN(view.rd));break
 }
 case 'reset-filter':
 case 'query':view.query=op==='reset-filter'?'all':key;delete view.custom;break;
 case 'new-combo':showFilter('create');return;
 case 'filter':
 case 'temp-filter':showFilter('apply');return;
 case 'combo-menu':comboMenu(key);return;
 case 'editset':showFilter('edit',key);return;
 case 'scale':if(view.mode==='year')view.yearScale=key;else view.scale=key;break;
 case 'select-month':view.rd=normalizeDay(yearN(view.rd),monthN(view.rd)+Number(key),dayN(view.rd));break;
 case 'peak':selectRing(ringData.peak.key);return;
 case 'delset':{const c=db.combos.find(c=>c.id===key);if(!c)return;ask('删除「'+esc(c.name)+'」？','只移除这个统计组合，分类、活动和时间记录都会保留。','删除组合',()=>{db.combos=db.combos.filter(c=>c.id!==key);if(view.query===key)view.query='all';refresh();announce('已删除组合 '+c.name)},'combo-menu:'+key);return}
 case 'weight':view.weighted=key==='e';break;
 case 'period':view.frameYear=null;view.rd=key==='0'?today:view.mode==='month'?normalizeDay(yearN(view.rd),monthN(view.rd)+Number(key),dayN(view.rd)):normalizeDay(yearN(view.rd)+Number(key),monthN(view.rd),dayN(view.rd));break;
 case 'day':view.rd=plus(view.rd,+key);break;
 case 'clean':case 'restore':ask(op==='clean'?'从空白开始？':'恢复初始示例？','当前手记和试记内容将被替换。'+(isInline?'':'如需保留，请先导出备份。'),op==='clean'?'清空并开始':'恢复示例',()=>resetData(op==='restore'));return;
 case 'download':downloadData();return;
 case 'upload':$('#nl-upload').click();return;
 default:return
 }
 save();render()
 if(op==='mode'&&btn?.closest('.nl-ring-right')){
   main.scrollTop=0;
   if(!isInline)window.scrollTo({top:0,behavior:'instant'})
 }
}
root.addEventListener('click',e=>{
 const submit=e.target.closest('button[type=submit]');
 if(submit&&dlg.contains(submit)){
   e.preventDefault();const form=dlg.querySelector('form');if(activeForm&&form.reportValidity())activeForm(new FormData(form));return
 }
 const btn=e.target.closest('button[data-act]');if(btn&&!btn.disabled){command(btn.dataset.act,btn);return}
 const jump=e.target.closest('[data-jump]')?.dataset.jump;
 if(jump&&jump<=today){selectRing(jump);return}
 const p=e.target.closest('path[data-date]');
 if(p&&p.dataset.date<=today)selectRing(p.dataset.date)
 if(e.target.matches('label.nl-date-pick input')&&typeof e.target.showPicker==='function'){try{e.target.showPicker()}catch{}}
});
root.addEventListener('change',e=>{
 const t=e.target;
 if(t.matches('select[data-pref]')){changeStatPref(t.dataset.pref,t.value);return}
 if(t.id==='base-unit'){db.step=+t.value;save();announce('基础单位已更新')}
 if(t.id==='by-cat'){db.prefs.groups=t.checked;save()}
 if(t.id==='nl-upload'){loadData(t.files?.[0]);t.value=''}
 if(t.matches('.ring-date input')&&t.value&&t.validity.valid){view.rd=t.value;save();render()}
 if(t.matches('.nl-record .nl-date-pick input')&&t.value&&t.validity.valid){
  t.parentElement.querySelector('span').textContent=t.value===today?'今天':yearN(t.value)===yearN(today)?md(t.value):t.value;
  const pos=$('#nl-pos');
  if(pos&&draft&&!draft.id&&!pos.dataset.touched){const a=activity(draft.a);pos.value=t.value===today?progress(a):curRows(a).find(r=>r.date<=t.value&&r.pos!=null)?.pos??0}
 }
});
dlg.addEventListener('input',e=>{if(e.target.id==='nl-pos')e.target.dataset.touched='true'});
dlg.addEventListener('submit',e=>{e.preventDefault();if(activeForm)activeForm(new FormData(e.target))});
dlg.addEventListener('cancel',e=>{e.preventDefault();dismiss()});
dlg.addEventListener('click',e=>{if(e.target===dlg){let b=dlg.getBoundingClientRect();if(e.clientX<b.left||e.clientY<b.top||e.clientX>b.right||e.clientY>b.bottom)dismiss()}});
let lastWidth=root.clientWidth;
const resizing=new ResizeObserver(()=>{const w=root.clientWidth;if(w===lastWidth||w===0)return;lastWidth=w;if(view.page==='home')paintForest();if(view.page==='ring')drawRing()});resizing.observe(root);
if(isInline){
 window.addEventListener('openai:set_globals',e=>{let src=e.detail?.globals?.widgetState?.privateContent;if(src?.db?.ver===1&&!dlg.open){restore(src);buildData(true);render()}});
 if(globalThis.Tweak){const tweaks={rounding:19,spacing:51};let tw=new Tweak({container:app,onChange:()=>{root.style.setProperty('--radius',tweaks.rounding+'px');root.style.setProperty('--row-h',tweaks.spacing+'px')}});tw.addSlider(tweaks,'rounding',{label:'面板圆角',min:4,max:30,step:1,unit:'px'});tw.addSlider(tweaks,'spacing',{label:'活动行高',min:44,max:64,step:1,unit:'px'})}
}
render();
