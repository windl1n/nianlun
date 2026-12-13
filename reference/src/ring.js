function polar(cx,cy,r,d){let v=d*Math.PI/180;return [num(cx+r*Math.sin(v)),num(cy-r*Math.cos(v))]}
function band(x,y,inR,outR,a,b){const pt=(r,v)=>polar(x,y,r,v).join(' ');return `M${pt(outR,a)}A${outR} ${outR} 0 0 1 ${pt(outR,b)}L${pt(inR,b)}A${inR} ${inR} 0 0 0 ${pt(inR,a)}Z`}
function shade(v){return v===0?0:v<30?1:v<60?2:v<90?3:v<120?4:5}
let ringData;
const normalizeDay=(year,month,day)=>{const target=stamp(year,month),y=yearN(target),m=monthN(target);let val=stamp(y,m,Math.min(daysIn(y,m),day));return val>today?today:val};
function ratioText(a,b){
 let p=b>0?a/b*100:0;
 return p>0&&p<.01?'<0.01%':p.toFixed(2)+'%'
}
function partsFor(rs,eff){
 const by=new Map();
 for(const r of rs){
    const key=activity(r.a).cat,item=by.get(key)||{value:0,raw:0,adjusted:0};
    item.adjusted=num(item.adjusted+actual(r,true));item.value=num(item.value+actual(r,eff));item.raw+=r.min;by.set(key,item);
 }
 return db.catList.filter(c=>by.has(c.name)).map(c=>({cat:c.name,icon:c.icon,color:c.color,...by.get(c.name)}))
}
function binsFor(rs,y,m,eff){
 const n=m?daysIn(y,m):12;
 return Array.from({length:n},(_,i)=>{
  const key=stamp(y,m||i+1,m?i+1:1).slice(0,m?10:7),entries=rs.filter(r=>m?r.date===key:r.date.startsWith(key));
  const full=m?1440:daysIn(y,i+1)*1440;
  const raw=minutes(entries),adjusted=minutes(entries,true);
  return {key,i,entries,full,raw,adjusted,value:eff?adjusted:raw,parts:partsFor(entries,eff),current:today.startsWith(key),future:key>today.slice(0,key.length)}
 })
}
function scaleTop(bins,month){
 // Both states always use the same domain, even when effectiveness exceeds one.
 const peak=Math.max(...bins.map(b=>Math.max(b.raw,b.adjusted)));
 const unit=month?(peak<=60?10:peak<=180?15:peak<=420?30:60):(peak<=300?30:peak<=1200?60:peak<=3000?120:300);
 return Math.max(unit,Math.ceil(peak/unit)*unit)
}
function progressArc(r,total,full,mini=false,raw=null){
 const frac=Math.min(1,total/full),fg=mini?'#ffe4a0':'var(--gold)',track=mini?'#dce9d040':'var(--clock-track)',sw=mini?3.5:5.8;
 const arc=(v,w,color,cls,att='')=>`<circle class="${cls}" r="${cls==='nl-fraction-raw'?r+7.5:r}" transform="rotate(-90)" fill="none" pathLength="1" stroke="${color}" stroke-width="${w}" stroke-dasharray="${Math.min(1,v/full)} 1" data-total="${v}" data-capacity="${full}" ${att}/>`;
 return `<circle r="${r}" fill="none" stroke="${track}" stroke-width="${sw}"/>${raw==null?'':arc(raw,2.6,'var(--ref-mark)','nl-fraction-raw')}${arc(total,sw,fg,'nl-fraction','data-share="'+frac+'"')}`
}
function seriesValue(values,t){
 const n=values.length,i=Math.floor(t),u=t-i,at=j=>values[(j+2*n)%n],a=at(i),b=at(i+1);
 const m=(l,r)=>l*r<=0?0:2*l*r/(l+r);
 return (2*u+1)*(u-1)**2*a+u*(u-1)**2*m(a-at(i-1),b-a)+(3-2*u)*u*u*b+(u-1)*u*u*m(b-a,at(i+2)-b)
}
function contours(bins,top,low,extent,mini=false){
 const n=bins.length,points=n*16,live=bins.map(b=>b.value/top);
 const cols=mini?['#78bb91','#cdeac1','#ffd88e']:['var(--leaf-low)','var(--leaf-mid)','var(--leaf-high)'];
 const path=(series)=>Array.from({length:points},(_,i)=>{
   const h=extent*seriesValue(series,i/16);
   return (i?'L':'M')+polar(0,0,low+h,i*360/points).join(' ')
 }).join('')+'Z';
 const inner=`M0 ${-low}a${low} ${low} 0 1 0 0 ${2*low}a${low} ${low} 0 1 0 0 ${-2*low}Z`;
 const edge=path(live);
 const gradient=`<defs><radialGradient id="nl-ink" cx="0" cy="0" r="${low+extent}" gradientUnits="userSpaceOnUse"><stop offset="${low/(low+extent)}" stop-color="${cols[0]}"/><stop offset="${(low+extent*.48)/(low+extent)}" stop-color="${cols[1]}"/><stop offset="1" stop-color="${cols[2]}"/></radialGradient></defs>`;
 if(!live.some(Boolean))return '';
 return gradient+`<path class="nl-wave-surface" d="${edge}${inner}" fill-rule="evenodd" fill="url(#nl-ink)" opacity="${mini?.94:.69}"/><path class="nl-live-outline" d="${edge}" fill="none" stroke="${mini?'#fbfbc7':'var(--wave-edge)'}" stroke-width="${mini?1.2:2.2}" stroke-linejoin="round"/>`
}
function miniRing(d,rs,total){
 const bins=binsFor(rs,yearN(d),monthN(d),false),n=bins.length,top=scaleTop(bins,true);
 return `<svg class="nl-month-art" viewBox="-126 -126 252 252" aria-hidden="true"><circle r="113" fill="none" stroke="#e7ffdc42" stroke-width=".9"/>${contours(bins,top,75,34,true)}${progressArc(68,total,n*1440,true)}</svg>`
}
function filterPills(){
 const cb=comboOf(),active=!!cb,temp=view.query==='temp'&&active;
 const choices=db.combos.map(c=>{
    const on=view.query===c.id;
    return `<div class="nl-combo ${on?'on':''}">${aBtn('query:'+c.id,esc(c.name),'nl-query-btn','','aria-pressed="'+on+'"')}${aBtn('combo-menu:'+c.id,ico('ellipsis'),'nl-query-more','管理组合 '+c.name)}</div>`
 }).join('');
 return `<div class="nl-filters" role="group" aria-label="统计范围">
 ${aBtn('query:all','全部活动',active?'nl-pill':'nl-pill on','','aria-pressed="'+(!active)+'"')}
 ${choices}${temp?aBtn('temp-filter',esc(shortScope(cb)||'当前筛选')+ico('sliders-horizontal'),'nl-pill on nl-temporary','调整当前筛选 '+filterNames(cb).join('、')):''}
 </div>
 <div class="nl-query-actions" role="group" aria-label="筛选工具">
 ${aBtn('new-combo',ico('plus')+'新增','nl-query-tool','新增筛选组合')}
 ${aBtn('filter',ico('funnel')+'筛选','nl-query-tool'+(active?' has-query':''),'筛选','aria-haspopup="dialog"')}
 ${aBtn('reset-filter',ico('rotate-ccw')+'重置','nl-query-tool nl-reset'+(active?' is-ready':''),'重置筛选',active?'':'disabled')}
 </div>`
}
function paired(v,raw,eff){
 return eff?'记录 '+fmt(raw)+' · 有效 '+fmt(v):fmt(v)
}
function compareLine(raw,v,eff){
 if(!eff)return '';
 const delta=num(v-raw);
 return `<div class="nl-compare" aria-live="polite"><span><i></i>记录 ${fmt(raw)}</span><span><i></i>有效 ${fmt(v)}</span>${raw?`<b>${delta>0?'+':delta<0?'−':''}${fmt(Math.abs(delta))}</b>`:''}</div>`
}
function dailyLog(rs,eff){
 const d=view.rd;
 return `<section class="nl-block nl-ring-log"><div class="nl-block-title"><h2>${rangeField(d,'ring-date')} <span class="nl-dow">${weekd(d)}</span></h2>
 <div class="nl-arrows">${arrow('day:-1','chevron-left','前一天',d<='1901-01-01')}${arrow('day:1','chevron-right','后一天',d===today)}</div></div>
 <div class="nl-brief" aria-live="polite">${yearN(d)} 年 ${md(d)} · ${rs.length} 笔 · ${paired(minutes(rs,eff),minutes(rs),eff)}</div>
 ${rs.length?rs.map(r=>logRow(r,eff)).join(''):'<div class="nl-nothing">这一天还没有匹配的记录</div>'}
 ${aBtn('day-quick',ico('plus')+'追加记录','nl-more')}</section>`
}
function compareMeter(value,raw,max,eff){
 const pct=v=>max>0?num(v/max*100):0;
 return `<span class="nl-meter${eff?' paired':''}" aria-hidden="true">${eff?`<i class="nl-shadow-bar" style="width:${pct(raw)}%"></i>`:''}<span style="width:${pct(value)}%"></span></span>`
}
function pairedTime(value,raw,eff){
 return `<span class="nl-part-time"><span>${fmt(value)}</span>${eff?`<small>原 ${fmt(raw)}</small>`:''}</span>`
}
function breakdown(parts,title,eff){
 const sorted=[...parts].sort((a,b)=>b.raw-a.raw),max=Math.max(1,...parts.map(p=>Math.max(p.raw,p.adjusted)));
 return `<section class="nl-block nl-breakdown"><div class="nl-block-title"><h2>${title}分布</h2><span class="nl-quiet">${eff?'有效时长':'记录时长'}</span></div>
 ${sorted.length?sorted.map(({color,cat,value,raw})=>`<div class="nl-part tone-${color}"><span class="nl-part-name">${esc(cat)}</span>${compareMeter(value,raw,max,eff)}${pairedTime(value,raw,eff)}</div>`).join(''):'<div class="nl-nothing">本期没有匹配的记录</div>'}</section>`
}
function monthlyDetail(bin,eff,years=false){
 const m=bin.i+1,ys=yearN(view.rd);
 const days=new Set(bin.entries.filter(r=>!r.monthly).map(r=>r.date)).size;
 return `<section class="nl-block nl-ring-log nl-month-panel"><div class="nl-block-title"><h2>${years?ys+' 年 ':''}${m} 月</h2><div class="nl-arrows">${arrow('select-month:-1','chevron-left','前一个月',view.rd<'1901-02')}${arrow('select-month:1','chevron-right','后一个月',bin.current)}</div></div>
 <div class="nl-detail-month-value"><strong>${rich(bin.value)}</strong><span>占整月 ${esc(ratioText(bin.value,bin.full))}</span></div>
 <div class="nl-monthline">${eff?'原记录 '+fmt(bin.raw):years?'共 '+daysIn(ys,m)+' 天':ys+' 年 '+m+' 月'} · ${days} 天有记录 · ${bin.entries.length} 笔</div>
 <div class="nl-month-parts">${bin.value?bin.parts.map(p=>`<i class="tone-${p.color}" style="width:${p.value/bin.value*100}%" aria-label="${esc(p.cat)} ${fmt(p.value)}"></i>`).join(''):''}</div>
 ${aBtn('mode:month','展开 '+m+' 月详情'+ico('arrow-right'),'nl-more')}</section>`
}
function ringPage(){
 const year=yearN(view.rd),m=monthN(view.rd),month=view.mode==='month',annual=view.mode==='year',texture=month||annual;
 const style=month?view.scale:annual?view.yearScale:'',growth=texture&&style!=='clock',weekly=annual&&style==='weeks';
 const years=view.mode==='years',skyMonths=years&&view.skyUnit!=='days',trail=years&&view.skyStyle==='trail',zoom=trail&&!skyMonths&&view.skyZoom;
 const ids=selected(),matches=new Set(ids.map(a=>a.id)),allow=ids.some(a=>a.eff),eff=allow&&view.weighted;
 const list=logs.filter(r=>matches.has(r.a)),prefix=month?view.rd.slice(0,7):String(year);
 const activePrefix=zoom?view.rd.slice(0,7):prefix;
 const relevant=list.filter(r=>r.date.startsWith(activePrefix)),periodSum=minutes(relevant,eff),rawSum=minutes(relevant),nDays=new Set(relevant.filter(r=>!r.monthly).map(r=>r.date)).size,history=minutes(relevant.filter(r=>r.monthly));
 const full=1440*(month||zoom?daysIn(year,m):365+(daysIn(year,2)===29?1:0));
 const byCat=partsFor(relevant,eff),byDay=relevant.filter(r=>r.date===view.rd),bins=weekly?weeksInYear(relevant,year,eff):binsFor(relevant,year,month?m:0,eff);
 const unit=style==='steps'?stepForBlocks(bins):0;
 const top=unit?unit*Math.max(1,Math.ceil(Math.max(...bins.map(b=>Math.max(b.raw,b.adjusted)))/unit)):scaleTop(bins,month||weekly);
 const bucket=weekly?bins.find(b=>view.rd>=b.key&&view.rd<=b.end):bins[month?dayN(view.rd)-1:m-1],peak=bins.reduce((a,b)=>a.value>=b.value?a:b);
 const outer=years?Math.max(year,Math.min(view.frameYear||yearN(today),year+5)):year;
 const inner=years?Math.max(outer-5,Math.min(year,firstYear())):year;
 const orbits=years?orbitRows(list,eff,inner,outer):[],periodLabel=inner===outer?year+' 年':inner+' – '+outer;
 ringData={list,year,m,month,prefix,eff,periodSum,rawSum,nDays,outer,inner,full,byCat,bins,top,bucket,peak,growth,texture,style,weekly,unit,years,skyMonths,orbits,trail,zoom};
 if(years)prepareSky(ringData);
 const atEnd=today.startsWith(prefix),ratio=ratioText(periodSum,full),unitTitle=month?m+' 月':year+' 年';
 const scale=month?switcher(style,statTabs('scale','scale'),'月轮样式'):
 annual?switcher(style,statTabs('yearScale','scale'),'年轮样式'):
 years?skyControls(ringData):aBtn('period:0',ico('calendar-days')+'今天','nl-link');
 const label=weekly?annualLabel(bucket):month?md(bucket.key):m+' 月';
 const hint=unit?'每格 '+fmt(unit)+' · 余量按比例':growth?(weekly?'每周一条':month?'每日投入':'每月投入')+' · 满刻度 '+fmt(top):month?'每格 24 小时，按分类向外累计':'每格为当月总时长，按分类向外累计';
 const key=month?dayN(view.rd)+' 日':m+' 月';
 const highest=weekly?md(peak.key)+'这一周':month?peak.i+1+' 日':peak.i+1+' 月';
 const focus=texture?`<div class="nl-focus-line" aria-live="polite"><div><span class="nl-focus-dot"></span>${label}<b>${fmt(bucket.value)}</b></div>
 ${peak.value?aBtn('peak',ico('mountain')+(peak===bucket?(month?'本月最高':'全年最高'):'最高 '+highest+' · '+fmt(peak.value)),'nl-peak') :`<span class="nl-quiet">${eff&&rawSum&&!history?'暂无有效时长':history?'暂无逐日记录':'暂无投入'}</span>`}</div>
 <div class="nl-rules"><div>${hint}</div><div>内环按${month?'整月':'全年'} ${(full/60).toLocaleString('zh-CN')} 小时计算</div></div>
 ${!growth&&bucket.value?`<div class="nl-cat-detail" aria-label="${key}分类时长">
 <div class="nl-month-parts">${bucket.parts.map(p=>`<i class="tone-${p.color}" style="width:${100*p.value/bucket.value}%"></i>`).join('')}</div>
 <div class="nl-cat-legend">${bucket.parts.map(p=>`<span class="tone-${p.color}"><i></i>${esc(p.cat)}<b>${fmt(p.value)}</b></span>`).join('')}</div></div>`:''}`:years?orbitLegend(ringData,byDay):
 `<div class="nl-caption">${aBtn('stack-order','由内到外 · '+(view.stackReverse?'12 月至 1 月':'1 月至 12 月')+ico('arrow-up-down'),'nl-link nl-stack-order','切换十二月轮内外顺序','aria-pressed="'+view.stackReverse+'"')}</div>
 <div class="nl-legend">${['未记录','<30','30','60','90','120+'].map((txt,i)=>`<span><i style="background:var(--level${i})"></i>${esc(txt)}</span>`).join('')}<span>分钟</span></div>${sameDateList(ringData)}`;
 const controls=years?`<div class="nl-period">${arrow('orbit-period:-1','chevron-left','向前一年',inner<=firstYear())}${aBtn('orbit-period:0',periodLabel,'nl-date-return','回到最近几年')}${arrow('orbit-period:1','chevron-right','向后一年',outer>=yearN(today))}</div>`:
 `<div class="nl-period">${arrow('period:-1','chevron-left','上一周期',month?prefix<='1901-01':year<=1901)}
 ${aBtn('period:0',month?cnMonth(view.rd):unitTitle,'nl-date-return',month?'回到本月':'回到今年')}${arrow('period:1','chevron-right','下一周期',atEnd)}</div>`;
 const core=years?`<small>${zoom?year+' 年 '+m+' 月':year+' 年'}</small><strong>${rich(periodSum)}</strong><b class="nl-share">${eff?'有效':zoom?'整月':'全年'} ${esc(ratio)}</b>`:
 texture&&growth?`<small>${month?'月':'年'}度${eff?'有效时长':'累计'}</small><strong>${rich(periodSum)}</strong><span>占${month?'整月':'全年'} <b class="nl-share">${esc(ratio)}</b></span>`:
 `<small>${month?'整月':'全年'}${eff?'有效':'投入'}占比</small><b class="nl-share">${esc(ratio)}</b><strong>${rich(periodSum)}</strong>`;
 const info=(years?periodLabel+'，从内到外一年一圈，按'+(skyMonths?'月':'日')+(trail?'累计时长，选中':'投入着色，选中'):'')+activePrefix+'，'+paired(periodSum,rawSum,eff)+'，占'+ratio+'，共'+nDays+'天';
 return `<div class="nl-title nl-ring-title"><h1>年轮</h1>
 ${switcher(view.mode,statTabs('mode','mode'),'时间视图')}</div>
 <div class="nl-ring-tools">${filterPills()}${allow?switcher(eff?'e':'t',[['t','记录时长','weight:t'],['e','有效时长','weight:e']],'统计方式'):''}</div>
 <div class="nl-ring-grid">
 <section data-style="${esc(style)}" class="nl-block nl-ring-box ${month?'nl-month-box ':''}${texture?'nl-texture':years?'nl-sky':'nl-stack'}${eff?' nl-weighed':''}">${years?'<canvas class="nl-night" aria-hidden="true"></canvas>':''}
 <div class="nl-block-title">${controls}${scale}</div>${years?skySubnav(ringData):''}
 <div class="nl-wheel-figure"><svg role="img" aria-label="${esc(info)}" id="nl-stats-graph" viewBox="-267 -267 534 534"></svg>
 <div class="nl-core${texture&&growth?' nl-time-core':''}">${core}</div>
 <div class="nl-ring-tip" hidden></div></div>
 ${compareLine(rawSum,periodSum,eff)}${focus}
 ${history?'<div class="nl-caption">总量含 '+fmt(history)+' 月度补录'+(month||weekly||!annual&&!skyMonths?'，未分摊到具体日期':'')+'。</div>':''}
 ${!growth&&texture&&bins.some(b=>b.value>b.full||b.raw>b.full)?'<div class="nl-caption">超出整'+(month?'天':'月')+'的部分保留数值，外圈最多填满一格。</div>':''}
 </section>
 <div class="nl-ring-right">${years?yearLedger(ringData):''}${weekly?weekDetail(bucket,eff,bins):annual||skyMonths?monthlyDetail(bucket,eff,years):dailyLog(byDay,eff)}${years?'':breakdown(byCat,unitTitle,eff)}</div></div>`
}
function drawRing(prev){
 const {eff,full,periodSum,rawSum,top,growth,texture,years}=ringData;
 const svg=$('#nl-stats-graph'),size=svg.parentElement.clientWidth,fs=Math.max(14,Math.ceil(534*11/Math.max(size,235)));
 let labels='',layers='',hits='',tips='';
 function label(angle,str,r=241,chosen=false,faded=false){
   const [x,y]=polar(0,0,r,angle);
   if(years){
      const numLabel=parseInt(str,10),jump=ringData.zoom?stamp(ringData.year,ringData.m,numLabel):stamp(ringData.year,numLabel).slice(0,7);
      if(jump<=today&&(!ringData.zoom||numLabel<=daysIn(ringData.year,ringData.m))){
          tips+=`<circle cx="${x}" cy="${y}" r="18" fill="transparent" data-jump="${jump}"/>`
      }
   }
   labels+=`<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" fill="${chosen?'var(--selected-date)':'var(--sub)'}" opacity="${faded?.66:1}" font-weight="${chosen?700:450}" font-size="${fs+(chosen?1:0)}">${str}</text>`
 }
 function target(d,v,r0,r1,deg,span,tip,fill='transparent',future=false,raw=v){
   const attr=isInline?'data-tooltip="'+esc(tip)+'"':'';
   hits+=`<path d="${band(0,0,r0,r1,deg-span/2,deg+span/2)}" fill="${fill}" data-date="${d}" data-min="${v}" data-raw="${raw}" data-choice="${esc(tip)}" ${attr} aria-label="${esc(tip)}" ${future?'data-future="true" opacity=".48"':''}/>`
 }
 function starHit(r,deg,rad,key){
   const [x,y]=polar(0,0,r,deg);
   tips+=`<circle cx="${x}" cy="${y}" r="${rad}" data-jump="${key}" fill="transparent"/>`
 }
 if(texture)layers=paintRadial(ringData,label,target);
 else if(years){layers=nightSky(ringData,label,target,starHit);paintNight()}
 else layers=monthHeat(ringData,label,target);
 svg.dataset.limit=texture&&growth?top:'';
 svg.innerHTML=`<g pointer-events="none">${layers}${progressArc(years?88:92,periodSum,full,false,eff?rawSum:null)}${labels}</g>${hits}${tips}`;
 const middle=$('.nl-core strong'),maxLabel=size*(years?.283:.306);
 if(middle){middle.style.transform='none';if(middle.offsetWidth>maxLabel)middle.style.transform='scale('+(maxLabel/middle.offsetWidth)+')'}
 svg.dataset.layout=view.mode+'-'+(texture?ringData.style:view.skyUnit+view.skyStyle+ringData.zoom);
 if(prev&&prev.dataset.layout===svg.dataset.layout)moveMarks(prev,svg);
 const tip=$('.nl-ring-tip');
 if(!isInline)svg.onpointermove=e=>{
  const dest=e.target.dataset.jump;
  const p=dest?svg.querySelector('path[data-date="'+dest+'"]'):e.target.closest('path[data-date]');if(!p||e.pointerType==='touch'){tip.hidden=true;return}
  tip.hidden=false;tip.textContent=p.dataset.choice;const b=svg.getBoundingClientRect();
  const half=tip.offsetWidth/2+4;
  tip.style.left=Math.min(b.width-half,Math.max(half,e.clientX-b.left))+'px';tip.style.top=(e.clientY-b.top-tip.offsetHeight-12)+'px'
 };
 svg.onpointerleave=()=>tip.hidden=true
}
function moveMarks(prev,svg){
 if(!svg.animate||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const timing={duration:320,easing:'cubic-bezier(.22,.65,.28,1)'};
 const first=prev.querySelector('.nl-fraction'),last=svg.querySelector('.nl-fraction');
 if(first&&last&&first.dataset.share!==last.dataset.share){
    last.animate({strokeDasharray:[first.getAttribute('stroke-dasharray'),last.getAttribute('stroke-dasharray')]},timing)
 }
 if(!ringData.growth)return;
 const keyed=node=>node.classList[0]+'-'+(node.dataset.pulse||node.dataset.trail||node.getAttribute('fill')||'');
 const cls='.nl-pulse,.nl-live-outline,.nl-wave-surface,.nl-petal,.nl-comet';
 const old=new Map([...prev.querySelectorAll(cls)].map(el=>[keyed(el),el.getAttribute('d')]));
 if(!old.size)return;
 for(const el of svg.querySelectorAll(cls)){
   const from=old.get(keyed(el)),to=el.getAttribute('d');
   if(from&&from!==to&&from.split('L').length===to.split('L').length)el.animate({d:['path("'+from+'")','path("'+to+'")']},timing)
 }
}
