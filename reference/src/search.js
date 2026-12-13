// Search text is local to the open screen. A search never becomes part of a saved scope.
let activitySearch='';
const searchText=s=>s.normalize('NFKC').toLowerCase().trim();
function activityMatcher(query){
 const terms=searchText(query).split(/\s+/);
 return a=>{
  const key=searchText(a.cat+' '+a.name);
  return terms.every(term=>key.includes(term))
 }
}
function findActivityBox(id,value=''){
 return `<div class="nl-activity-search">${ico('search')}
  <input type="search" id="${id}" placeholder="搜索活动或分类" aria-label="搜索活动或分类" aria-controls="${id}-results" autocomplete="off" enterkeyhint="search" maxlength="80" value="${esc(value)}">
  <button type="button" aria-label="清空搜索" ${value?'':'hidden'}>${ico('x')}</button>
 </div>`
}
function bindActivitySearch(container,onSearch){
 const input=container.querySelector('.nl-activity-search input'),clear=input.nextElementSibling;
 function update(){
   clear.hidden=!input.value;
   onSearch(input.value)
 }
 function reset(){
   input.value='';update();input.focus({preventScroll:true})
 }
 clear.addEventListener('click',reset);
 input.addEventListener('input',update);
 input.addEventListener('keydown',e=>{
   if(e.isComposing||e.keyCode===229)return;
   if(e.key==='Escape'&&input.value){e.preventDefault();e.stopPropagation();reset()}
   if(e.key==='Enter'){e.preventDefault();input.blur()}
 })
}
function bindActivityList(){
 bindActivitySearch(main,query=>{
  activitySearch=query;
  const matches=db.acts.filter(activityMatcher(query));
  $('.nl-activity-states').innerHTML=activityStateBar(matches);
  $('#nl-act-search-results').innerHTML=activityResults(matches);
  icons()
 })
}
