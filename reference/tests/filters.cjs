const fixture=require('./context.cjs');
const assert=require('node:assert/strict'),{chromium}=require('playwright'),{pathToFileURL}=require('node:url'),path=require('node:path');
(async()=>{
 const b=await chromium.launch({executablePath:fixture.executablePath,headless:true,args:['--disable-gpu']});
 try{
  const p=await b.newPage({viewport:{width:390,height:844},locale:'zh-CN',timezoneId:'Asia/Shanghai',colorScheme:'light',hasTouch:true,reducedMotion:'reduce'}),errors=[];
  p.on('pageerror',e=>{errors.push(e.message);console.log(e.stack)});p.setDefaultTimeout(3800);
  const open=async file=>{await fixture.setTestDate(p);await p.goto(pathToFileURL(path.resolve(file)).href,{waitUntil:'domcontentloaded'});await p.waitForTimeout(170)};
  const l=s=>p.locator(s),action=k=>l('[data-act="'+k+'"]:visible').first(),tap=k=>action(k).tap(),submit=()=>l('dialog [type=submit]').tap(),db=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('nianlun:demo-v1')).db);
  const act=id=>l('[name=act][value="'+id+'"]'),cat=n=>l('[name=cat][value="'+n+'"]'),fill=n=>l('dialog [name=name]').fill(n),total=()=>l('.nl-fraction').getAttribute('data-total');
  await open(fixture.snapshot);await tap('page:activities');
  for(const [k,n,label] of [['active',5,'进行中'],['done',1,'已完成'],['pause',1,'已暂停']]){
    await tap('tab:'+k);assert.equal(await l('.nl-act-row').count(),n);assert.equal(await l('.nl-act-row[data-status="'+k+'"]').count(),n);assert.equal(await l('.nl-act-body .nl-phase').first().innerText(),label)
  }
  await tap('tab:all');assert.equal(await l('.nl-act-row').count(),7);
  assert.match(await action('detail:trav').innerText(),/96 \/ 96 页/);assert.match(await action('detail:gtr').innerText(),/6 \/ 12 课/);
  await tap('detail:gtr');await tap('state:gtr:active');assert.equal(await l('[data-status=active]').count(),6);await tap('undo');assert.equal(await l('[data-status=active]').count(),5);
  await tap('detail:b');await tap('state:b:pause');assert.equal(await l('.nl-act-row[data-status=pause]').count(),2);assert.match(await action('detail:b').innerText(),/126 \/ 360 页/);await tap('detail:b');await tap('state:b:active');
  await tap('page:ring');await tap('mode:month');await tap('scale:steps');await tap('weight:e');await tap('period:-1');const initial=await total(),origin=await db();
  assert.ok(await action('reset-filter').isDisabled());await tap('query:fun');assert.ok(await action('reset-filter').isEnabled());assert.equal(await l('[data-act="weight:e"]').count(),0);
  await tap('filter');assert.equal(await l('dialog [name=name]').count(),0);assert.ok(await cat(2).isChecked());assert.ok(await cat(4).isChecked());assert.ok(await act('t').isChecked());
  await cat(0).check();await act('gtr').uncheck();assert.ok(await cat(0).evaluate(el=>el.indeterminate));assert.ok(await act('p').isChecked());await tap('close');
  assert.equal(await l('.nl-combo.on .nl-query-btn').innerText(),'娱乐');assert.deepEqual((await db()).combos,origin.combos);
  await tap('filter');await cat(2).uncheck();await act('p').check();await submit();
  assert.equal(await l('.nl-combo.on').count(),0);assert.equal(await l('.nl-temporary').count(),1);assert.ok(await action('reset-filter').isEnabled());assert.deepEqual((await db()).combos,origin.combos);
  await tap('filter');assert.ok(await cat(4).isChecked());assert.ok(await act('p').isChecked());assert.ok(!(await cat(2).isChecked()));
  await tap('save-scope');await fill('娱乐');await submit();assert.match(await l('.nl-form-error').innerText(),/已有同名/);await tap('back-filter');assert.ok(await act('p').isChecked());assert.ok(await cat(4).isChecked());await tap('save-scope');await fill('放松一下');await submit();
  const saved=(await db()).combos;assert.equal(saved.length,2);assert.deepEqual(saved[0],origin.combos[0]);assert.deepEqual(saved[1].ids,['p']);assert.deepEqual(saved[1].cats,['游戏']);assert.equal(await l('.nl-combo.on .nl-query-btn').innerText(),'放松一下');
  await tap('reset-filter');assert.equal(await total(),initial);assert.equal(await l('[data-act="scale:steps"]').getAttribute('aria-pressed'),'true');assert.equal(await action('weight:e').getAttribute('aria-pressed'),'true');assert.equal(await action('reset-filter').isDisabled(),true);assert.deepEqual((await db()).combos,saved);
  await tap('query:fun');await tap('new-combo');assert.equal(await l('dialog :checked').count(),0);assert.equal(await l('dialog [name=name]').inputValue(),'');assert.equal(await l('dialog [type=submit]').isDisabled(),true);
  await fill('阅读与独立游戏');await cat(1).check();await act('g').check();await submit();
  const x=(await db()).combos[2];assert.deepEqual(x.cats,['阅读']);assert.deepEqual(x.ids,['g']);await tap('filter');await act('trav').uncheck();assert.ok(await act('b').isChecked());await submit();
  assert.equal(await l('.nl-temporary').count(),1);assert.deepEqual((await db()).combos[2],x);await tap('reset-filter');
  await tap('query:'+x.id);await tap('filter');await submit();assert.equal(await l('.nl-combo.on .nl-query-btn').innerText(),'阅读与独立游戏');
  await tap('combo-menu:'+x.id);await tap('editset:'+x.id);await fill('新名字');await submit();assert.equal((await db()).combos[2].name,'新名字');await tap('combo-menu:'+x.id);await tap('delset:'+x.id);await submit();assert.deepEqual((await db()).combos,saved);assert.ok(await action('reset-filter').isDisabled());assert.equal(await total(),initial);
  await tap('page:activities');await tap('detail:p');await tap('onring:p');assert.ok(await action('reset-filter').isEnabled());await tap('reset-filter');assert.equal(await l('.nl-temporary').count(),0);
  assert.deepEqual((await db()).entries,origin.entries);assert.deepEqual((await db()).acts,origin.acts);
  console.log('PASS status counts, detail/progress, pause/resume/undo, prefill, cancel, temporary query, save as, duplicate name, create blank, full vs partial, reset preserves date/mode/weight/data, edit + delete');
  await p.reload();await tap('page:ring');assert.equal(await l('.nl-combo').count(),2);
  const legacy={...origin,acts:origin.acts.filter(a=>a.id!=='gtr'&&a.id!=='trav')};delete legacy.historyExamples;
  await p.evaluate(db=>localStorage.setItem('nianlun:demo-v1',JSON.stringify({db})),legacy);await p.reload();await tap('page:activities');assert.equal(await l('.nl-act-row').count(),5);await tap('page:ring');await tap('filter');await act('b').check();await submit();await tap('reset-filter');assert.deepEqual(await db(),legacy);
  assert.deepEqual(errors,[]);
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
