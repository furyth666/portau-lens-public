'use strict';
// Run on the desktop and a loopback HTTP server with isolated storage.
// Accept a resources/app directory as the optional argument for a packaged build.
const {app,BrowserWindow,ipcMain}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createServer}=require('./serve.cjs');
const root=path.resolve(process.argv[2]||path.join(__dirname,'..'));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'portau-public-ui-'));
app.setPath('userData',tmp);
app.commandLine.appendSwitch('force-device-scale-factor','1');

async function exercise(url){
 const desktop=!url;
 const {deal,screen}=require('../tests/deal.cjs'),R=require('../dist/rules.js');
 const win=new BrowserWindow({show:false,width:1250,height:920,useContentSize:true,
  webPreferences:{backgroundThrottling:false,sandbox:true,contextIsolation:true,
    ...(desktop?{preload:path.join(root,'desktop/preload.cjs')}:{})}});
 const wc=win.webContents,errors=[];
 const run=code=>wc.executeJavaScript(code,true);
 const load=()=>desktop?win.loadFile(path.join(root,'dist/index.html')):win.loadURL(url);
 const wait=()=>run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
 const click=q=>run('document.querySelector('+JSON.stringify(q)+').click()');
 const text=id=>run('document.getElementById('+JSON.stringify(id)+').textContent');
 const read=()=>run("JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith('portau.lens.match.'))))");
 const edit=(id,value,event='input')=>run("(()=>{const el=document.getElementById('"+id+"');el.value='"+value+"';el.dispatchEvent(new Event('"+event+"'))})()");
 async function card(seat,index,rank){
  await click('#'+seat+' [data-idx="'+index+'"]');await click('#rankgrid [data-val="'+rank+'"]');
 }
 async function resize(width,height){
  win.setContentSize(width,height);await wait();
  assert(await run("document.documentElement.scrollWidth<=innerWidth+1"),'overflow at '+width);
 }
 wc.on('console-message',event=>{if(event.level==='error')errors.push(event.message)});
 await load();
 assert(await run("document.querySelector('footer').textContent.includes('0.8.4')"));
 assert.equal(await run("document.querySelector('#policySelect').value"),'sequence-dealer-v1');
 const selected=()=>run("Array.from(document.querySelectorAll('#recognitionMode [aria-pressed=true]'),b=>b.dataset.recognizer)");
 assert.deepEqual(await selected(),['hybrid']);
 for(const name of ['cnn','classic','hybrid']){
  await click('[data-recognizer='+name+']');
  assert.deepEqual(await selected(),[name]);
  assert.equal(await run("localStorage.getItem('portau.recognizer')"),name);
  await load();
  assert.deepEqual(await selected(),[name],'saved recognizer on reload');
 }
 console.log('PASS',desktop?'desktop':'web','hybrid default and saved recognizer preferences');
 for(const id of ['captureStart','pin','compact','liveOptions','liveHelp'])
  assert.equal(await run("document.getElementById('"+id+"').hidden"),!desktop,id);
 await click('#board [data-rank="1"]');
 for(const [i,r] of [2,4,6,11,5,7,7,12].entries())await card(i<4?'me':'opp',i%4,r);
 await edit('mine',0);await edit('theirs',0);
 const first=(await read()).entries[0];
 assert.equal(first.policy_version,'sequence-dealer-v1');
 assert.equal(first.sequence.count,2);assert.equal(first.sequence.drawn,0);
 assert.deepEqual(await run("Array.from(document.querySelector('#policySelect').options,o=>o.value)"),
  ['sequence-dealer-v1','observed-dealer-mix-v1']);
 assert.equal(first.discard_history.count,0);
 assert.equal(first.discard_history.deck_count,47);
 assert((await text('discardStatus')).includes('牌库剩 47 张'));
 assert.equal(await run("document.querySelector('#sequenceCards li').textContent"),'✦?');
 assert.equal(await run("document.querySelectorAll('#sequenceList .stockLine span').length"),94);
 await click('#sequenceDetails summary');
 for(const w of [1024,600,375]){
  await resize(w,840);
  assert(await run("['sequenceList','sequenceCards','policyControl','discardPanel'].every(id=>{const x=document.getElementById(id);return x.scrollWidth<=x.clientWidth+1})"));
 }
 await resize(1250,920);await click('#sequenceDetails summary');
 await click('#depth [data-value="3"]');
 assert(await run("document.querySelector('#discardPanel').hidden"));
 assert(await run("document.querySelector('#sequencePanel').hidden"));
 await click('#depth [data-value="0"]');
 await edit('policySelect','observed-dealer-mix-v1','change');
 assert.equal((await read()).entries[0].recommendation.samples,128);
 await load();
 assert.equal(await run("document.querySelector('#policySelect').value"),'observed-dealer-mix-v1');
 await edit('policySelect','sequence-dealer-v1','change');
 assert.deepEqual((await read()).entries[0].recommendation,first.recommendation);
 await click('#nextEntry');
 await click('#board [data-rank="2"]');await click('#board [data-rank="5"]');
 for(const [i,r] of [4,6,11,5,7,7,12,4].entries())await card(i<4?'me':'opp',i%4,r);
 await edit('mine',2);await edit('theirs',2);
 const game=await read(),second=game.entries.at(-1);
 assert.equal(game.entries.length,2);
 assert.equal(second.sequence.drawn,2);assert.equal(second.sequence.count,1);
 assert.equal(second.sequence.next.rank,12);assert.equal(second.sequence.origin,0);
 await click('#tradeSlots input');
 assert((await read()).entries.at(-1).candidates.some(a=>a.kind==='trade'));
 if(desktop){
  await click('#compact');await resize(454,206);
  assert((await text('floatSequence')).includes('Q'));
  assert(await run("document.querySelector('.float-opacity').getBoundingClientRect().bottom<=innerHeight"));
  await click('#expandPanel');await resize(1250,920);
 }
 await load();
 assert((await text('sequenceStatus')).includes('已抽 2 张'));
 await card('me',3,8);
 const wrong=(await read()).entries.at(-1);
 assert.equal(wrong.policy_version,'observed-dealer-mix-v1');
 assert.equal(wrong.sequence.status,'conflict');
 assert.equal(await text('sequenceCards'),'');
 assert((await text('sequenceStatus')).includes('随机模拟'));
 await card('me',3,5);
 assert.equal((await read()).entries.at(-1).sequence.drawn,2);
 await click('#nextEntry');
 for(const [i,r] of [6,11,5,12].entries())await card('me',i,r);
 await edit('mine',1);
 const row=async()=>(await read()).entries.at(-1);
 assert.equal((await row()).sequence.drawn,3);
 assert.deepEqual((await row()).discard_history,{observed:[4],complete:true,count:1,deck_count:44,source:'sequence',recycled:false});
 assert((await text('discardStatus')).includes('弃牌堆 · 1 张'));
 await click('#discardStatus');
 assert.equal(await run("document.querySelector('.discardRanks').textContent"),'4');
 await click('#logs');
 assert((await text('journalBox')).includes('弃牌堆　1 张'));
 await click('#journalBox .close');
 await load();
 assert((await text('discardStatus')).includes('牌库剩 44 张'));
 await card('me',3,9);
 assert.equal((await row()).policy_version,'observed-dealer-mix-v1');
 assert.deepEqual((await row()).discard_history.observed,[4]);
 assert.equal((await row()).discard_history.deck_count,44);
 await card('me',3,12);
 await edit('policySelect','observed-dealer-mix-v1','change');
 assert.deepEqual((await row()).discard_history.observed,[4]);
 assert.equal((await row()).discard_history.source,'partial');
 await edit('policySelect','sequence-dealer-v1','change');
 assert.equal((await row()).discard_history.source,'sequence');
 assert.equal((await read()).entries.length,3);
 await click('#clear');
 assert(await run("document.getElementById('discardPanel').hidden"));
 assert(await run("document.getElementById('sequencePanel').hidden"));
 assert.equal(await text('sequenceCards'),'');
 // An optional local, complete 0-0 opening fixture exercises actual CNN inference.
 if(process.env.PORTAU_TEST_OPENING){
  const data=fs.readFileSync(process.env.PORTAU_TEST_OPENING).toString('base64');
  await run("(async()=>{const blob=await(await fetch('data:image/webp;base64,"+data+"')).blob();"+
   "const dt=new DataTransfer();dt.items.add(new File([blob],'opening.webp',{type:'image/webp'}));"+
   "const el=document.getElementById('uploadFile');el.files=dt.files;el.dispatchEvent(new Event('change'))})()");
  for(const recognizer of ['hybrid','cnn','classic']){
   if(recognizer!=='hybrid')await click('[data-recognizer='+recognizer+']');
   for(let i=0;i<120;i++){
    if(await run("document.querySelector('#mode').textContent==='截图识别'&&!document.querySelector('[data-recognizer]:disabled')"))break;
    await new Promise(r=>setTimeout(r,100));
   }
   assert.equal(await text('mode'),'截图识别',await text('notice'));
   const current=(await read()).entries.at(-1);
   assert.equal(current.recognizer,recognizer,await text('notice'));
   // Rescanning changes the effective mode, preserving the first observation.
   assert.equal(current.recognized.recognizer,'hybrid');
   assert.equal(current.recognized.cnn.length,8);
   assert(current.recognized.cnn.every(card=>typeof card.source==='string'&&card.source));
   assert.equal(current.sequence?.status,'matched',await text('notice'));
   assert.equal(current.sequence.drawn,0);
   assert(current.recommendation);
   console.log('PASS screenshot',recognizer,current.sequence.count,current.recommendation.kind,current.recommendation.rank);
  }
 }
 // Only the empty draw after a retrieval should recycle the stock.
 const g=deal(21),history=[];
 for(let i=0;i<=50;i++){
  history.push({...screen(g,0),index:i+1,actor:g.seat?'opp':'me',uncertain:[],candidates:[],
   trade_enabled:true,trade_slots:g.eligible.slice(),fresh_slots:[0,1,2,3].filter(j=>!g.eligible.includes(j))});
  if(i>=48){
   const game={schema_version:1,match_id:'refill',entries:history};
   await run("(()=>{localStorage.clear();localStorage.setItem('portau.lens.match.v1.refill',"+
    JSON.stringify(JSON.stringify(game))+")})()");
   await load();await edit('policySelect','sequence-dealer-v1','change');
   const r=await row();
   assert.equal(r.sequence.status,i===48?'exhausted':'recycled');
   assert.equal(r.sequence.next,undefined);
   assert.equal(r.discard_history.complete,true);
   assert.equal(r.discard_history.count,g.discard.length);
   assert.equal(r.discard_history.deck_count,g.deck.length);
   assert.equal(r.policy_version,'observed-dealer-mix-v1');
   assert.equal(r.recommendation.samples,128);
   assert.equal(await text('sequenceCards'),'');
   assert((await text('sequenceStatus')).includes('随机模拟'));
   assert(!(await text('result')).match(/预计补到|预计换到|NaN|undefined/));
   if(i===48){
    await click('#discardStatus');
    await resize(375,840);
    assert(await run("document.querySelector('#discardPanel').scrollWidth<=document.querySelector('#discardPanel').clientWidth+1"));
    await resize(1250,920);
   }
  }
  const moves=R.legal(R.observe(g));
  R.apply(g,moves.find(a=>a.kind==='trade')||moves[0]);
 }
 console.log('PASS',desktop?'desktop':'web','discard history, tracker correction, exhausted stock, recycle and random fallback');
 assert.deepEqual(errors,[]);
 assert(!win.isVisible());
 console.log('PASS',desktop?'desktop':'web','opening, alternatives, skipped draws, trading, reload, correction and mode-specific controls');
 win.destroy();
}
// Keep Electron running when switching between isolated test windows.
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 ipcMain.handle('compact',(_event,flag)=>flag);
 const server=createServer();
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 try{
  await exercise();
  await exercise('http://127.0.0.1:'+server.address().port+'/');
 }finally{server.close()}
 app.quit();
}).catch(err=>{console.error(err);app.exit(1)});
