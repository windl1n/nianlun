let draft=null,activeForm=null,popContext={},undoFn=null,timeoutId=null;
function announce(msg,fn=null){
 clearTimeout(timeoutId);undoFn=fn;
 toast.innerHTML=ico('circle-check')+'<span>'+esc(msg)+'</span>'+(fn?aBtn('undo','撤销'):'');toast.classList.add('up');icons();
 timeoutId=setTimeout(()=>toast.classList.remove('up'),fn?3500:1800)
}
function dismiss(){dlg.close();dlg.innerHTML='';activeForm=null;draft=null} 
function modal(title,html,kind='',submit=null,back=''){
 activeForm=submit;
 dlg.className='nl-dialog '+kind;
 dlg.innerHTML=`<form><div class="nl-modal-title">${back?arrow(back,'arrow-left','返回'):''}<h2 id="n-title">${title}</h2>${arrow('close','x','关闭')}</div>${html}</form>`;
 icons();if(!dlg.open)dlg.showModal();dlg.scrollTop=0;
}
const field=(title,control)=>`<label class="nl-field"><span>${title}</span>${control}</label>`;
const submitBtn=(label,id='')=>`<button class="nl-pri nl-full" type="submit" ${id?'id="'+id+'"':''}>${label}</button>`;
function ask(title,body,confirm,fn,back=''){modal(title,`<p class="nl-confirm-copy">${esc(body)}</p><div class="nl-formrow">${aBtn(back||'close','取消','nl-secondary')}${submitBtn(confirm)}</div>`,'ask',()=>{dismiss();fn()})}
function choose(d=today,cat=''){
 popContext.day=d;popContext.cat=cat;
 const arr=activeActs().filter(a=>!cat||a.cat===cat);
 modal(cat?'记一笔 · '+esc(cat):'记一笔',`<div class="nl-picker-caption">${d===today?'今天 · ':''}${md(d)} ${weekd(d)}</div>
 <div class="nl-picker">${arr.map(a=>aBtn('add:'+a.id+':'+d,`${chip(a)}<b>${esc(a.name)}</b><span>${fmt(defaultMin(a))}</span>${ico('chevron-right')}`,'nl-pick')).join('')||'<p class="nl-quiet">先创建一项活动，开始记录。</p>'}</div>
 ${aBtn('new-add',ico('plus')+'新建活动','nl-secondary nl-full')}`,'picker')
}
const defaultMin=a=>{let s=a.step||db.step;return Math.max(s,Math.round((a.last||s)/s)*s)};
function dial(key,label,sm=false){
 return `<section class="nl-dial-wrap ${sm?'small':''}"><span>${label}</span><div class="nl-dial" data-wheel="${key}">
 <div class="nl-scroll" role="group" aria-label="${label}"></div>
 <div class="nl-band" aria-hidden="true"></div></div></section>`
}
function initDial(key,values,fmtVal,ariaUnit){
 const el=$('[data-wheel="'+key+'"] .nl-scroll');
 const rowHeight=parseFloat(getComputedStyle(el).getPropertyValue('--row'))||48;
 const at=i=>Math.max(0,Math.min(values.length-1,i));let chosen=values.indexOf(draft[key]);
 if(chosen<0)chosen=0;
 let html=values.map((v,i)=>`<button type="button" aria-label="${v}${ariaUnit}" data-index="${i}">${fmtVal(v)}</button>`).join('');
 el.innerHTML=html;
 const items=Array.from(el.children);
 function sync(i,move=false){
   if(!draft)return;i=at(i);if(items[chosen]){items[chosen].classList.remove('sel');items[chosen].removeAttribute('aria-pressed')}
   chosen=i;draft[key]=values[i];items[i].classList.add('sel');items[i].setAttribute('aria-pressed','true');
   if(move)el.scrollTop=i*rowHeight;
   if(!draft.id)$('#nl-save-entry').textContent='记录 '+draft.min+' 分钟'
 }
 sync(chosen,true);
 let frame=0;
 el.onscroll=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(el.isConnected)sync(Math.round(el.scrollTop/rowHeight))})};
 el.addEventListener('wheel',e=>{
   if(e.deltaY===0)return;
   e.preventDefault();let now=performance.now();
   if(Math.abs(e.deltaY)>25||!el._time||now-el._time>100){sync(chosen+Math.sign(e.deltaY),true);el._time=now}
 },{passive:false});
 el.onclick=e=>{let target=e.target.closest('button');if(target&&!el.dragged)sync(+target.dataset.index,true)};
 el.onkeydown=e=>{if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();sync(chosen+(e.key==='ArrowUp'?-1:1),true);items[chosen].focus({preventScroll:true})}};
 let drag=null;
 el.onpointerdown=e=>{el.dragged=false;if(e.pointerType!=='mouse'||e.button!==0)return;drag=[e.clientY,chosen]};
 el.onpointermove=e=>{if(!drag||!e.buttons)return;if(Math.abs(e.clientY-drag[0])>5){el.dragged=true;el.setPointerCapture(e.pointerId);sync(drag[1]+Math.round((drag[0]-e.clientY)/rowHeight),true)}};
 el.onpointerup=el.onpointercancel=()=>{drag=null};
}
function positionControl(a,pos=null){return `<div class="nl-pos"><label for="nl-pos">当前位置</label>${arrow('pos-minus','minus','上一个位置')}<input id="nl-pos" name="pos" type="number" inputmode="numeric" min="0" ${a.total?'max="'+a.total+'"':''} value="${pos??progress(a)}"><span>${esc(a.unit)}</span>${arrow('pos-add','plus','下一个位置')}</div>`}
function recordDialog(id,day=today,old=null){
 const a=activity(id);if(!a)return;
 draft=old?{...old}:{a:id,date:day,min:defaultMin(a),eff:1,pos:null,note:'',round:a.round};
 const step=a.step||db.step;
 const values=Array.from({length:Math.max(1,Math.floor(1440/step))},(_,i)=>(i+1)*step);
 if(!values.includes(draft.min)){values.push(draft.min);values.sort((a,b)=>a-b)}
 const effs=Array.from({length:31},(_,i)=>i/10);
 const previous=old?.pos??(day<today?curRows(a).find(r=>r.date<=day&&r.pos!=null)?.pos??0:progress(a));
 modal(`${chip(a)} ${esc(a.name)}`,
 `<div class="nl-meta-row"><span>${old?'编辑记录':'新增记录'} · ${esc(a.cat)}</span>${rangeField(draft.date)}</div>
 <div class="nl-dials">${dial('min','时长 · 分钟')}${a.eff?dial('eff','有效度',true):''}</div>
 ${a.unit?positionControl(a,previous):''}
 <label class="nl-note-field">${ico('pen-line')}<input name="note" aria-label="备注" maxlength="200" placeholder="添加备注（可选）" value="${esc(draft.note)}"></label>
 <div class="nl-submit-row">${old?arrow('remove:'+old.id,'trash-2','删除这笔记录'):''}${submitBtn(old?'保存修改':'记录 '+draft.min+' 分钟','nl-save-entry')}</div>`,'nl-record',f=>{
   if(!draft)return;
   const before=structuredClone(db);
   const r={...draft,date:f.get('date')||day,id:old?.id||uid(),note:String(f.get('note')||'').trim(),ord:old?.ord??Date.now(),pos:a.unit&&f.get('pos')!==''?Number(f.get('pos')):null};
   if(r.date>today||r.date<'1901-01-01')return;
   if(old)dropRow(old);
   db.entries.push(r);if(!old)a.last=r.min;
   dismiss();
   if(view.page==='home'&&(!old||old.date!==r.date)){view.week=monday(r.date);if(view.focus)view.focus=r.date}
   if(view.page==='ring')view.rd=r.date;
   refresh();
   announce((old?'已修改 ':'已记录 ')+a.name+' · '+fmt(r.min),()=>{db=before;refresh()})
 });
 initDial('min',values,x=>x,'分钟');
 if(a.eff)initDial('eff',effs,x=>x.toFixed(1),' 倍有效度');
}
function dropRow(r){
 db.entries=db.entries.filter(v=>v.id!==r.id);
 if(r.id.startsWith('s')&&!db.suppress.includes(r.id))db.suppress.push(r.id)
}
function showDetail(a){
 const rows=rowsFor(a),current=curRows(a),done=a.status==='done',paused=a.status==='pause';
 const name=esc(a.name);
 const previous=a.round>1?`<div class="nl-past">${Array.from({length:a.round},(_,i)=>a.round-i).map(n=>`<div><span>第 ${n} 遍 · ${n<a.round?'已完成':statusText(a.status)}</span><span>${fmt(minutes(rows.filter(r=>r.round===n)))}</span></div>`).join('')}</div>`:'';
 modal(chip(a)+name,`<div class="nl-meta-row"><span class="nl-detail-state">${activityBadge(a.status)}<span>${esc(a.cat)}${a.round>1?' · 第 '+a.round+' 遍':''}</span></span>${aBtn('modify:'+a.id,ico('pencil')+'编辑活动','nl-link')}</div>
 <div class="nl-detail-total"><div><span>累计投入</span><strong>${rich(minutes(rows))}</strong></div><div><span>${a.eff?'有效投入':'累计记录'}</span><strong>${a.eff?rich(minutes(rows,true)):rows.length+'<small>笔</small>'}</strong></div></div>
 ${a.unit?`<div class="nl-detail-prog tone-${a.color}"><div><b>${position(a)}</b> ${aBtn('fixpos:'+a.id,'修正进度','nl-link')}</div>${meter(a)}</div>`:''}
 ${previous}
 ${aBtn('history:'+a.id,ico('history')+'按月补录旧备忘录'+(rows.some(r=>r.monthly)?' · '+fmt(minutes(rows.filter(r=>r.monthly))):''),'nl-link')}
 <div class="nl-op">${aBtn('onring:'+a.id,ico('target')+'查看年轮','nl-secondary')}${done?aBtn('state:'+a.id+':active','恢复本遍','nl-secondary'):paused?'':aBtn('state:'+a.id+':pause','暂停','nl-secondary')+aBtn('state:'+a.id+':done','完成','nl-secondary')}</div>
 ${aBtn(done?'repeat:'+a.id:paused?'state:'+a.id+':active':'add:'+a.id,done?ico('repeat-2')+'再来一遍':paused?'继续活动':ico('plus')+'记一笔','nl-pri nl-full')}`,'detail')
}
function monthEditor(a,old=null){
 const rows=rowsFor(a).filter(r=>r.monthly);
 const defaultMonth=old?.date||today.slice(0,7);
 const history=rows.map(r=>aBtn('past:'+r.id,'<span>'+r.date.replace('-',' 年 ')+' 月</span><b>'+fmt(r.min)+'</b>'+ico('chevron-right'),'nl-past-line')).join('');
 modal(old?'修改月度补录':'按月补录',
   `<p class="nl-confirm-copy">${esc(a.name)} · 仅计入月、年和活动累计。已有日期的记录无需再填。</p>
   <div class="nl-formbody">${field('月份','<input type="month" required name="month" min="1901-01" max="'+today.slice(0,7)+'" value="'+defaultMonth+'">')}
   ${field('补充时长（分钟）','<input type="number" required name="minutes" inputmode="numeric" min="1" max="44640" step="1" placeholder="例如 90" value="'+(old?.min||'')+'">')}</div>
   <div class="nl-submit-row">${old?arrow('remove:'+old.id,'trash-2','删除补录'):''}${submitBtn(old?'保存修改':'计入累计')}</div>
   ${!old&&history?'<div class="nl-history-list">'+history+'</div>':''}`,'nl-month-editor',f=>{
     const date=f.get('month'),min=Number(f.get('minutes'));
     if(!/^\d{4}-(0[1-9]|1[012])$/.test(date)||date>today.slice(0,7))return;
     const before=structuredClone(db);
     if(old)dropRow(old);
     db.entries.push({id:old?.id||uid(),a:a.id,date,min,eff:1,monthly:true,ord:old?.ord||Date.now(),round:old?.round||a.round,note:'月度补录',pos:null});
     dismiss();refresh();announce('已补录 '+date+' · '+fmt(min),()=>{db=before;refresh()})
   },old?'history:'+a.id:'detail:'+a.id)
}

let pendingActivity=null;
function resumeActivity(form=pendingActivity){
 if(!form)return;
 editActivity(form.id?activity(form.id):null,form.then,form.values.cat,form)
}
function editActivity(a=null,then=false,initialCat='',saved=null){
 const cat=categoryFor(initialCat),v=saved?.values||a||{name:'',cat:cat?.name||'',icon:cat?.icon||'sprout',color:cat?.color||tones[db.acts.length%tones.length],step:0,eff:false,pin:true,unit:'',total:''};
 let kept=saved?.kept??!!a;
 const back=a?'detail:'+a.id:'';
 modal(a?'编辑活动':'新建活动',
 `<div class="nl-formbody">
 ${field('活动名称',`<input name="name" required maxlength="20" placeholder="例如 练琴" value="${esc(v.name)}">`)}
 <div class="nl-act-cat"><div class="nl-field"><span>分类</span></div>
  <div class="nl-chosen-box">
   <input type="hidden" name="cat" value="${esc(v.cat)}">
   ${aBtn('pick-category','','nl-chosen-category','选择分类','aria-expanded="false"')}
   ${aBtn('category-from-activity',ico('plus')+'新建分类','nl-secondary')}
  </div><div class="nl-cat-options" hidden></div>
 </div>
 <div class="nl-field"><span>活动图标</span>${iconPicker('shape',v.icon)}</div>
 ${field('时间单位',`<select name="step">${options([[0,'跟随全局 · '+db.step+' 分钟'],...steps],v.step)}</select>`)}
 <div class="nl-formrow">${field('进度单位',`<input name="unit" maxlength="4" placeholder="如 页、集（可选）" value="${esc(v.unit)}">`)}${field('总量',`<input type="number" name="total" min="1" placeholder="可选" value="${v.total||''}">`)}</div>
 <label class="nl-tick"><input type="checkbox" name="eff" ${v.eff?'checked':''}>启用有效度</label>
 <label class="nl-tick"><input type="checkbox" name="pin" ${v.pin?'checked':''}>置顶到周矩阵</label></div>
 ${submitBtn(a?'保存修改':then?'创建并记录':'创建活动')}`,'nl-modify',f=>{
   const item=readValues(f);
   if(!item.name){dlg.querySelector('[name=name]').focus();return}
   if(!item.cat)item.cat='未分类';
   if(a)Object.assign(a,item);else{Object.assign(item,{id:uid(),round:1,last:item.step||db.step,status:'active'});db.acts.push(item);view.tab='active';activitySearch=''}
   pendingActivity=null;
   dismiss();refresh();if(a)showDetail(a);else if(then)recordDialog(item.id,popContext.day||today);else announce('已添加 '+item.name)
 },back);
 function readValues(f){
   const c=f.get('cat').trim();
   return {...v,name:f.get('name').trim(),cat:c,icon:f.get('shape')||'sprout',color:categoryFor(c)?.color||v.color,step:+f.get('step'),unit:f.get('unit').trim(),total:+f.get('total')||null,pin:f.has('pin'),eff:f.has('eff')}
 }
 const form=dlg.querySelector('form'),box=$('.nl-cat-options'),choice=$('.nl-chosen-category');
 const drawChoice=()=>{
   const name=form.elements.cat.value,c=categoryFor(name);
   choice.innerHTML=(c?chip(c,true):ico('folder'))+'<span>'+esc(name||'选择分类')+'</span>'+ico('chevron-down');
   choice.setAttribute('aria-label','选择分类'+(name?'，已选'+name:''));
   choice.setAttribute('aria-expanded',String(!box.hidden));
   box.innerHTML=db.catList.map((item,i)=>aBtn('set-cat:'+i,chip(item,true)+'<span>'+esc(item.name)+'</span>'+(item.name===name?ico('check'):''),'nl-select-cat'+(item.name===name?' on':''))).join('')||'<div class="nl-quiet">点击＋新建分类</div>';
   icons()
 };
 drawChoice();
 form.addEventListener('change',e=>{if(e.target.name==='shape')kept=true});
 form.addEventListener('click',e=>{
    const op=e.target.closest('button')?.dataset?.act;if(!op)return;
    if(op==='pick-category'){box.hidden=!box.hidden;drawChoice()}
    else if(op.startsWith('set-cat:')){
      const item=db.catList[Number(op.split(':')[1])];
      form.elements.cat.value=item.name;
      if(!kept)form.elements.shape.value=item.icon;
      box.hidden=true;drawChoice();choice.focus({preventScroll:true})
    }else if(op==='category-from-activity'){
      pendingActivity={id:a?.id,then,kept,values:readValues(new FormData(form))};
      categoryEditor(null,pendingActivity)
    }
 })
}
function comboMenu(id){
 const c=db.combos.find(o=>o.id===id);if(!c)return;
 const labels=[...c.cats,...c.ids.map(id=>activity(id)?.name).filter(Boolean)];
 modal(esc(c.name),`<p class="nl-menu-context">${labels.map(esc).join(' · ')}</p>
 ${aBtn('editset:'+id,ico('pencil')+'编辑组合'+ico('chevron-right'),'nl-menu-item')}
 ${aBtn('delset:'+id,ico('trash-2')+'删除组合','nl-menu-item nl-danger')}`,'nl-combo-menu')
}
function filterNames(scope){
 return [...scope.cats,...scope.ids.map(key=>activity(key)?.name).filter(Boolean)]
}
function shortScope(scope){
 const labels=filterNames(scope),str=labels.join(' · ');
 if(str.length<=14)return str;
 return labels[0].slice(0,10)+(labels[0].length>10?'…':'')+(labels.length>1?'等 '+labels.length+' 项':'')
}
function sameScope(a,b){
 return !!a&&!!b&&['cats','ids'].every(k=>a[k].length===b[k].length&&a[k].every(x=>b[k].includes(x)))
}
function applyScope(scope){
 const old=comboOf();
 if(!scope.cats.length&&!scope.ids.length){view.query='all';delete view.custom}
 else if(!sameScope(scope,old)){view.query='temp';view.custom={...scope,name:shortScope(scope)}}
 dismiss();save();render()
}
function saveScope(scope,source,name,form){
 const input=form.elements.name,error=form.querySelector('.nl-form-error');
 name=String(name||'').trim();
 if(!scope.cats.length&&!scope.ids.length){error.textContent='请至少选择一个分类或活动';return}
 if(!name){error.textContent='请输入组合名称';input.focus();return}
 if(db.combos.some(c=>c.name===name&&c.id!==source?.id)){error.textContent='已有同名组合，请换一个名字';input.focus();return}
 const id=source?.id||uid(),item={...scope,name,id};
 if(source)db.combos=db.combos.map(c=>c.id===id?item:c);else db.combos.push(item);
 view.query=id;delete view.custom;dismiss();refresh();announce((source?'已更新组合 ':'已保存组合 ')+name)
}
function scopeNameField(value=''){
 return field('组合名称',`<input name="name" maxlength="18" placeholder="例如 读写" autocomplete="off" value="${esc(value)}">`)
}
function nameScope(scope,restore){
 const names=filterNames(scope);
 modal('保存为新组合',`<div class="nl-scope-review">${names.map(n=>'<span>'+esc(n)+'</span>').join('')}</div>
 ${scopeNameField()}<div class="nl-form-error" role="alert"></div>
 <div class="nl-submit-row">${aBtn('back-filter','返回筛选','nl-secondary')}${submitBtn('保存并应用','nl-sel-save')}</div>`,'nl-filter-dialog nl-name-scope',f=>saveScope(scope,null,f.get('name'),dlg.querySelector('form')));
 const form=dlg.querySelector('form');
 form.querySelector('[data-act="back-filter"]').onclick=restore;
 form.elements.name.oninput=()=>form.querySelector('.nl-form-error').textContent='';
 form.elements.name.focus()
}
function showFilter(mode='apply',id=null,pending=null,scrollTop=0,search=''){
 const creating=mode==='create',applying=mode==='apply',orig=mode==='edit'?db.combos.find(o=>o.id===id):null;
 if(mode==='edit'&&!orig)return;
 const draftScope=pending||orig||(applying&&comboOf())||{cats:[],ids:[]};
 const catList=categories();
 const parts=catList.map((c,i)=>{
   const full=draftScope.cats.includes(c);
   const groupActs=db.acts.filter(a=>a.cat===c);
   const children=groupActs.map(a=>`<label class="nl-tick"><input type="checkbox" name="act" value="${a.id}" ${full||draftScope.ids.includes(a.id)?'checked':''}><span class="nl-choice-name">${esc(a.name)}</span>${a.status==='active'?'':activityBadge(a.status)}</label>`).join('');
   return `<div class="nl-filter-cat"><label class="nl-tick"><input type="checkbox" name="cat" value="${i}" ${full?'checked':''}>${chip(db.catList[i],true)}<b>${esc(c)}</b><span>整个分类${groupActs.length>1?' · '+groupActs.length+' 项':''}</span></label>
   ${children?'<div class="nl-choices">'+children+'</div>':''}</div>`
 }).join('');
 const secondary=orig?aBtn('delset:'+orig.id,ico('trash-2')+'删除组合','nl-secondary nl-danger'):applying?aBtn('save-scope',ico('bookmark')+'保存组合','nl-secondary'):aBtn('close','取消','nl-secondary');
 const submitLabel=orig?'保存修改':applying?'应用筛选':'创建并应用';
 const header=applying?'筛选活动':creating?'新增筛选组合':'编辑组合';
 modal(header,`${applying?'':scopeNameField(orig?.name)}
 ${findActivityBox('nl-filter-search',search)}
 <div class="nl-scope-count" aria-live="polite"></div>
 <div class="nl-filter-list" id="nl-filter-search-results">${parts||'<div class="nl-nothing">请先创建活动或分类</div>'}<div role="status" class="nl-nothing nl-search-empty" hidden>没有匹配的活动或分类</div></div>
 <div class="nl-form-error" role="alert"></div>
 <div class="nl-submit-row">${secondary}${submitBtn(submitLabel,'nl-sel-save')}</div>`,'nl-filter-dialog nl-scope-editor',f=>{
    const scope=read(f);
    if(applying)applyScope(scope);else saveScope(scope,orig,f.get('name'),form)
 });
 const form=dlg.querySelector('form'),list=form.querySelector('.nl-filter-list'),error=form.querySelector('.nl-form-error');
 function searchList(query){
   if(query.trim()&&!list.style.height)list.style.height=list.scrollHeight+'px';
   if(!query.trim())list.style.height='';
   search=query;
   const matches=activityMatcher(query);
   let found=false;
   for(const group of list.querySelectorAll('.nl-filter-cat')){
     const category=catList[+group.querySelector('[name=cat]').value];
     let any=matches({cat:category,name:''});
     for(const field of group.querySelectorAll('[name=act]')){
       const match=matches(activity(field.value));
       field.closest('label').hidden=!match;
       if(match)any=true
     }
     group.hidden=!any;
     if(any)found=true
   }
   list.querySelector('.nl-search-empty').hidden=found||!catList.length;
   list.scrollTop=0;
   update()
 }
 function read(f=new FormData(form)){
   const cats=f.getAll('cat').map(i=>catList[Number(i)]),ids=f.getAll('act').filter(a=>!cats.includes(activity(a)?.cat));
   return {cats,ids}
 }
 function update(){
   const scope=read(),any=scope.cats.length+scope.ids.length>0;
   const total=db.acts.filter(a=>scope.cats.includes(a.cat)||scope.ids.includes(a.id)).length;
   const summary=[scope.cats.length?scope.cats.length+' 个分类':'',scope.ids.length?scope.ids.length+' 项单独活动':''].filter(Boolean).join('、');
   form.querySelector('.nl-scope-count').textContent=any?(scope.cats.length?'已选 '+summary+' · 共 '+total+' 项活动':'已选 '+total+' 项活动'):(applying?'未选择条件，查看全部活动':'选择分类或单项活动');
   if(search.trim()&&total){
     const hidden=total-list.querySelectorAll('.nl-filter-cat:not([hidden]) label:not([hidden]) [name=act]:checked').length;
     if(hidden)form.querySelector('.nl-scope-count').textContent='已选 '+total+' 项活动，其中 '+hidden+' 项未显示'
   }
   const save=form.querySelector('[data-act="save-scope"]');
   if(save)save.disabled=!any;
   form.querySelector('[type=submit]').disabled=!applying&&!any;
   for(const group of list.querySelectorAll('.nl-filter-cat')){
      const parent=group.querySelector('[name=cat]');
      parent.indeterminate=!parent.checked&&!!group.querySelector('[name=act]:checked')
   }
 }
 form.addEventListener('input',()=>error.textContent='');
 form.addEventListener('change',e=>{
   const target=e.target,part=target.closest('.nl-filter-cat');if(!part)return;
   if(target.name==='cat')part.querySelectorAll('[name=act]').forEach(el=>el.checked=target.checked);
   if(target.name==='act'&&!target.checked)part.querySelector('[name=cat]').checked=false;
   update()
 });
 form.querySelector('[data-act="save-scope"]')?.addEventListener('click',()=>{
    const scope=read(),pos=list.scrollTop;
    nameScope(scope,()=>showFilter('apply',null,scope,pos,search))
 });
 bindActivitySearch(form,searchList);
 searchList(search);list.scrollTop=scrollTop
}
