const pictureLabels=['钢琴','书本','动画','写作','游戏','吉他','运动','休闲','语言','植物','健身','绘画','耳机','摄影','电脑','音乐'];
const iconPicker=(key,current)=>`<div class="nl-icon-pick" aria-label="选择图标">${shapeList.map((k,i)=>`<label aria-label="${pictureLabels[i]}"><input type="radio" name="${key}" aria-label="${pictureLabels[i]}" value="${k}" ${k===current?'checked':''}>${ico(k)}</label>`).join('')}</div>`;
const categoryFor=name=>db.catList.find(c=>c.name===name);
const categoryIndex=name=>db.catList.findIndex(c=>c.name===name);
const phaseIcon={active:'circle-dot',pause:'circle-pause',done:'circle-check'};
function activityBadge(status){
 return `<span class="nl-phase" data-phase="${status}">${ico(phaseIcon[status])}${statusText(status)}</span>`
}
function activityStateBar(matches){
 const items=['all','active','pause','done'].map(k=>{
   const count=k==='all'?matches.length:matches.filter(a=>a.status===k).length;
   const label=k==='all'?'全部':statusText(k);
   return [k,`<span data-phase="${k}">${k==='all'?'':ico(phaseIcon[k])}${label}</span><span class="nl-phase-count">${count}</span>`,'tab:'+k]
 });
 return switcher(view.tab,items,'活动状态')
}
function activityRow(a){
 const entries=rowsFor(a),active=a.status==='active';
 const meta=(a.round>1?'第 '+a.round+' 遍 · ':'')+(a.unit?position(a):entries.length+' 笔投入');
 const body=`${chip(a)}<span class="nl-act-title"><b>${esc(a.name)}${a.pin?ico('pin'):''}</b><small>${meta}</small></span>
 ${activityBadge(a.status)}<span class="nl-act-amt">${rich(minutes(entries))}</span>`;
 return `<div class="nl-act-row" data-status="${a.status}">${aBtn('detail:'+a.id,body,'nl-act-body')}
 ${active?aBtn('add:'+a.id,ico('plus'),'nl-icon-add','记录'+a.name):arrow('detail:'+a.id,'chevron-right','查看'+a.name+'的详情')}</div>`
}
function activities(){
 const matches=db.acts.filter(activityMatcher(activitySearch));
 return `<div class="nl-solo nl-activities"><div class="nl-title"><h1>活动</h1><div class="nl-act-controls">${aBtn('cat-new',ico('plus')+'新建分类','nl-link')}${aBtn('new',ico('plus')+'新建活动','nl-secondary')}</div></div>
 <div class="nl-bar-sub nl-activity-toolbar">
  <div class="nl-activity-states">${activityStateBar(matches)}</div>
  ${findActivityBox('nl-act-search',activitySearch)}
 </div>
 <div id="nl-act-search-results" aria-live="polite">${activityResults(matches)}</div></div>`
}
function activityResults(matches){
 const categoryMatch=activityMatcher(activitySearch);
 const shown=matches.filter(a=>view.tab==='all'||a.status===view.tab);
 const cards=db.catList.map((cat,idx)=>{
  const arr=shown.filter(a=>a.cat===cat.name),empty=!db.acts.some(a=>a.cat===cat.name);
  const showEmpty=empty&&['active','all'].includes(view.tab)&&categoryMatch(cat);
  if(!arr.length&&!showEmpty)return '';
  return `<section class="nl-block nl-act-box"><div class="nl-day-head">
   ${aBtn('cat-edit:'+idx,chip(cat,true)+'<b>'+esc(cat.name)+'</b>'+ico('pencil'),'nl-cat-title','编辑分类 '+cat.name)}
   <div class="nl-cat-meta">累计 ${fmt(sum(arr,a=>minutes(rowsFor(a))))}${aBtn('new-for:'+idx,ico('plus'),'nl-mini','在'+cat.name+'中新建活动')}</div>
  </div>${arr.map(activityRow).join('')||aBtn('new-for:'+idx,ico('plus')+'添加第一项活动','nl-more')}</section>`
 }).join('');
 if(cards)return cards;
 if(activitySearch.trim()){
   const other=matches.length;
   return `<div class="nl-block nl-empty">${ico('search')}${other?'「'+statusText(view.tab)+'」中没有匹配的活动':'没有匹配的活动或分类'}
   ${other?aBtn('tab:all','查看全部 '+other+' 项匹配活动','nl-link'):aBtn('clear-search','清空搜索','nl-link')}</div>`
 }
 return `<div class="nl-block nl-empty">${ico('layers')} 暂无${view.tab==='all'?'':statusText(view.tab)+'的'}活动 ${view.tab==='all'?aBtn('new','新建活动','nl-link'):aBtn('tab:all','查看全部','nl-link')}</div>`
}
function categoryEditor(idx=null,originForm=null){
 const edit=idx!==null,cat=edit?db.catList[idx]:{name:'',icon:'sprout',color:tones[db.catList.length%tones.length]};
 const originalName=cat.name;
 modal(edit?'编辑分类':'新建分类',`<div class="nl-formbody">
 ${field('分类名称',`<input name="catTitle" required maxlength="20" value="${esc(originalName)}" placeholder="例如 运动、外语或绘画">`)}
 <div class="nl-field"><span>分类图标</span>${iconPicker('catShape',cat.icon)}</div>
 <div class="nl-field"><span>分类颜色</span><div class="nl-color-row">${tones.map((t,i)=>`<label class="tone-${t}"><input type="radio" name="tone" value="${t}" aria-label="${['松绿','杏黄','淡紫','湖蓝','珊瑚','草绿'][i]}" ${t===cat.color?'checked':''}><span>${ico('check')}</span></label>`).join('')}</div></div></div>
 <div class="nl-form-error" role="alert"></div>${submitBtn(edit?'保存分类':originForm?'创建并选用':'创建分类')}`,'nl-category-editor',f=>{
  const name=f.get('catTitle').trim();
  if(!name||db.catList.some((c,i)=>i!==idx&&c.name===name)){$('.nl-form-error').textContent=!name?'请填写分类名称':'已有同名分类，请换一个名字';return}
  const oldColor=cat.color,oldIcon=cat.icon;
  Object.assign(cat,{name,icon:f.get('catShape'),color:f.get('tone')});
  if(edit){
    for(const a of db.acts)if(a.cat===originalName){a.cat=name;if(a.icon===oldIcon)a.icon=cat.icon;if(a.color===oldColor)a.color=cat.color}
    const rename=c=>c===originalName?name:c;
    for(const combo of [...db.combos,view.custom].filter(Boolean))combo.cats=combo.cats.map(rename);
    db.prefs.closed=db.prefs.closed.map(rename)
  }else{db.catList.push(cat);if(!originForm){view.tab='active';activitySearch=''}}
  dismiss();refresh();
  if(originForm){
    originForm.values.cat=name;
    if(!originForm.kept)originForm.values.icon=cat.icon;
    resumeActivity(originForm)
  }else announce((edit?'已更新分类 ':'已创建分类 ')+cat.name)
 },originForm?'resume-activity':'');
 if(!edit)dlg.querySelector('input[name=catTitle]').focus()
}
