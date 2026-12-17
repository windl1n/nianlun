// Values used by the chart and its settings. Only these keys may be restored from a backup.
const statFields={
 mode:['year','默认视图',[['month','月轮'],['stack','十二月轮'],['year','年轮'],['years','历年']]],
 weighted:[false,'时长统计',[[false,'记录时长'],[true,'有效时长']]],
 scale:['wave','月轮样式',[['wave','波形'],['steps','音阶'],['growth','生长纹'],['clock','24 小时']]],
 stackReverse:[false,'十二月轮顺序',[[false,'1 月在内圈'],[true,'1 月在外圈']]],
 yearScale:['petals','年轮样式',[['petals','按月'],['weeks','按周'],['clock','整月比例']]],
 skyUnit:['months','历年单位',[['months','月星轨'],['days','逐日']]],
 skyStyle:['trail','星轨样式',[['heat','热度'],['trail','累积']]],
 trueSpan:[false,'累积刻度',[[false,'自适应'],[true,'实际时间占比']]],
 skyZoom:[true,'逐日累积范围',[[true,'放大当月'],[false,'全年总览']]]
};
function statPrefs(saved=db.prefs.stats){
 return Object.fromEntries(Object.entries(statFields).map(([key,[fallback,,choices]])=>
  [key,choices.some(([v])=>v===saved?.[key])?saved[key]:fallback]))
}
function useStatPrefs(mode){
 const settings=statPrefs();
 Object.assign(view,settings,{mode:mode||settings.mode,frameYear:null})
}
function statTabs(key,action){
 return statFields[key][2].map(([value,label])=>[value,label,action+':'+value])
}
function statPrefsChanged(values){
 return Object.keys(statFields).some(k=>values[k]!==statFields[k][0])
}
function statSettings(){
 const values=statPrefs();
 const select=key=>{
  const [,label,choices]=statFields[key];
  return `<label class="nl-stat-pref"><span>${label}</span><select data-pref="${key}" aria-label="${label}">${options(choices,values[key])}</select></label>`
 };
 return `<section class="nl-block nl-set nl-stat-prefs" aria-label="统计显示">
  <div class="nl-stat-head"><h2>统计显示</h2>${aBtn('reset-prefs',ico('rotate-ccw')+'恢复默认','nl-link','恢复统计显示默认值',statPrefsChanged(values)?'':'disabled')}</div>
  <p class="nl-quiet">偏好自动保存。从导航进入年轮时生效，临时切换不影响偏好。</p>
  <div class="nl-first-stat"><b>默认视图</b>${switcher(values.mode,statTabs('mode','pref-mode'),'默认视图')}</div>
  <div class="nl-stat-grid">${['weighted','scale','stackReverse','yearScale'].map(select).join('')}</div>
  <p class="nl-quiet nl-weight-note" role="status" ${values.weighted?'':'hidden'}>所选活动都未启用有效度时，显示记录时长。</p>
  <div class="nl-stat-grid nl-sky-prefs">${['skyUnit','skyStyle','trueSpan','skyZoom'].map(select).join('')}</div>
 </section>`
}
function changeStatPref(key,text){
 const value=statFields[key][2].find(([v])=>String(v)===text)?.[0];
 if(value===undefined)return;
 const prefs=db.prefs.stats={...statPrefs(),[key]:value};
 save();
 if(key==='weighted')$('.nl-weight-note').hidden=!value;
 if(key==='mode')for(const btn of $$('.nl-first-stat button')){
   const selected=btn.dataset.act==='pref-mode:'+value;
   btn.classList.toggle('on',selected);
   btn.setAttribute('aria-pressed',String(selected))
 }
 $('.nl-stat-head button').disabled=!statPrefsChanged(prefs);
 if(!storageOK)announce('未能保存到浏览器，本次打开期间仍可使用')
}
function resetStatPrefs(){
 const before=statPrefs();
 delete db.prefs.stats;
 save();render();
 announce('已恢复统计显示默认值',()=>{db.prefs.stats=before;save();render()})
}
