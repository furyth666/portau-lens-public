'use strict';
// Integration test for a freshly unpacked portable release. No access to the
// user's WebView2 profile, game, or screen. DevTools is local to the test run.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {setTimeout: wait} = require('node:timers/promises');

async function connect(dir, child, profile) {
  const file = path.join(dir,profile,'EBWebView','DevToolsActivePort');
  for(let retry=0; retry<200; retry++){
    if(child.exitCode !== null) throw Error('App exited during startup: '+child.exitCode);
    if(fs.existsSync(file)){
      const port = Number(fs.readFileSync(file,'utf8').split('\n')[0]);
      if(port) {
        const base = '127.0.0.1:'+port;
        const pages = await fetch('http://'+base+'/json/list').then(r=>r.json()).catch(()=>[]);
        const page = pages.find(p=>p.url === 'https://tauri.localhost/' && p.title.startsWith('Portau Lens ·'));
        if(page && page.webSocketDebuggerUrl.startsWith('ws://'+base+'/devtools/page/')){
          const socket = new WebSocket(page.webSocketDebuggerUrl);
          await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});
          return socket;
        }
      }
    }
    await wait(150);
  }
  throw Error('WebView2 did not load the embedded page');
}

async function verify(){
  const exe = fs.realpathSync(process.argv[2]);
  const nested = process.argv.includes('--blocked-storage');
  const recovery = nested || process.argv.includes('--blocked-profile');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'portau-window-'));
  const blocked = path.join(dir, 'WebView2', 'EBWebView',
    ...(nested ? ['Default','Local Storage','leveldb'] : []));
  if (recovery) {
    fs.mkdirSync(path.dirname(blocked),{recursive:true});
    fs.writeFileSync(blocked, 'keep me');
  }
  const env = {...process.env, PORTAU_DATA_DIR:dir, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=0 --remote-debugging-address=127.0.0.1'};
  for(const key of Object.keys(env)){
    if(/^(path|webview2_user_data_folder|webview2_browser_executable_folder)$/i.test(key))delete env[key];
  }
  const system=process.env.SystemRoot||process.env.WINDIR;
  env.PATH = [path.join(system,'System32'),system].join(';');
  let child,socket,seq=0,previousUrl;
  async function launch(){
    child=spawn(exe,[],{cwd:path.dirname(exe),env,windowsHide:true});
    await once(child,'spawn');
    socket=await connect(dir,child,recovery?'WebView2-Recovery':'WebView2');
    assert.notEqual(socket.url,previousUrl,'restart must create a new page');
    previousUrl=socket.url;
  }
  async function shutdown(){
    if(socket && socket.readyState===WebSocket.OPEN){
      const closed=new Promise(resolve=>socket.addEventListener('close',resolve,{once:true}));
      socket.close();
      await Promise.race([closed,wait(1000)]);
    }
    socket=null;
    if(child?.pid && child.exitCode===null && !child.signalCode){
      const stopped=once(child,'exit');
      child.kill();
      await stopped;
    }
    await wait(1500);
  }
  try {
    await launch();
    if(recovery){
      assert.equal(fs.readFileSync(blocked,'utf8'),'keep me');
      assert.match(fs.readFileSync(path.join(dir,'startup-error.log'),'utf8'),/EBWebView/);
    }
    const evaluate = expression=>new Promise((resolve,reject)=>{
      const id = ++seq;
      const timer = setTimeout(()=>reject(Error('Timed out during evaluation '+id)),18000);
      socket.onmessage = ({data})=>{
        const msg=JSON.parse(data);
        if(msg.id !== id)return;
        clearTimeout(timer);
        if(msg.error||msg.result.exceptionDetails)reject(Error(JSON.stringify(msg.error||msg.result.exceptionDetails)));
        else resolve(msg.result.result.value);
      };
      socket.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:true}}));
    });
    const fixture=process.env.PORTAU_TEST_LATE ? fs.readFileSync(process.env.PORTAU_TEST_LATE).toString('base64') : null;
    const result=await evaluate('('+exercise.toString()+')('+JSON.stringify(fixture)+')');
    console.log(recovery ? 'WebView2 recovery' : 'WebView2 normal',result);
    assert.deepEqual(result.scores,{player:21,dealer:24});
    if(fixture)assert.match(result.move,/打出\s*5/);
    assert.equal(result.float,result.move);
    assert.deepEqual(result.modes,['hybrid','cnn','classic','hybrid']);
    assert.equal(result.stopped,true);
    assert.equal(result.restored,true);
    assert.equal(result.picker,'function');
    assert.equal(result.cnnUsed,true);
    assert.equal(result.optIn,false);
    for(const sub of ['dealer-turns','live-samples'])assert(!fs.existsSync(path.join(dir,sub)));
    const readLog="(()=>{const key=Object.keys(localStorage).find(k=>k.startsWith('portau.lens.match.'));return key&&[key,localStorage.getItem(key)]})()";
    const before=await evaluate(readLog);
    assert(before && JSON.parse(before[1]).entries.length>0);
    if(fixture){
      const entry=JSON.parse(before[1]).entries[0];
      assert.equal(entry.recognizer,'hybrid');
      assert.equal(entry.recognized.recognizer,'hybrid');
      assert.equal(entry.recognized.cnn.length,8);
      assert(entry.recognized.cnn.every(card=>typeof card.source==='string'&&card.source));
    }
    // Allow the browser to flush its write batch. A reload in the same browser
    // can pass with an in-memory database, so restart the whole application.
    await wait(1800);
    await shutdown();
    await launch();
    assert.deepEqual(await evaluate(readLog),before,'match must survive restart');
    if(recovery)assert.equal(fs.readFileSync(blocked,'utf8'),'keep me');
    console.log('PASS log persisted across a full restart',nested?'nested storage':recovery?'blocked profile':'normal');
  }finally{
    await shutdown();
    await fs.promises.rm(dir,{recursive:true,force:true,maxRetries:8,retryDelay:100});
  }
}

async function exercise(fixture){
  const el=id=>document.getElementById(id);
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  for(let i=0;i<100 && document.readyState!=='complete';i++)await sleep(50);
  const media=navigator.mediaDevices;
  const picker=typeof media?.getDisplayMedia;
  const group=el('recognitionMode');
  const selected=()=>!group.hidden && Array.from(group.querySelectorAll('[aria-pressed="true"]'),b=>b.dataset.recognizer).join();
  const modes=[selected()];
  for(const name of ['cnn','classic','hybrid']){
    group.querySelector('[data-recognizer="'+name+'"]').click();
    modes.push(selected());
    if(localStorage.getItem('portau.recognizer')!==name)throw Error('Recognizer not saved: '+name);
  }
  // A clean checkout has no game images. Exercise the offline WASM worker
  // and manual journal when the external integration fixture is absent.
  if(!fixture){
    const cnnUsed=(await inferCNN(new Uint8Array(8*64*64*3))).length===8;
    document.querySelector('#board [data-rank="1"]').click();
    for(const [i,r] of [2,4,6,11,5,7,7,12].entries()){
      document.querySelector((i<4?'#me':'#opp')+' [data-idx="'+(i%4)+'"]').click();
      document.querySelector('#rankgrid [data-val="'+r+'"]').click();
    }
    for(const [id,score] of [['mine',21],['theirs',24]]){
      el(id).value=String(score);el(id).dispatchEvent(new Event('input'));
    }
    const key=Object.keys(localStorage).find(k=>k.startsWith('portau.lens.match.'));
    const scores=JSON.parse(localStorage.getItem(key)).entries[0].scores;
    return checkPanel(scores,cnnUsed,null);
  }
  const image=new Image();
  image.src='data:image/webp;base64,'+fixture;
  await image.decode();
  const canvas=document.createElement('canvas');
  canvas.width=image.width;canvas.height=image.height;
  const draw=()=>canvas.getContext('2d').drawImage(image,0,0);
  draw();
  const stream=canvas.captureStream(4);
  media.getDisplayMedia=async()=>stream;
  const timer=setInterval(draw,200);
  el('captureStart').click();
  for(let i=0;i<90 && el('mode').textContent!=='实时识别';i++)await sleep(120);
  clearInterval(timer);
  const key=Object.keys(localStorage).find(k=>k.startsWith('portau.lens.match.'));
  if(!key)throw Error(el('captureStatus').textContent+' / '+el('mode').textContent);
  const entry=JSON.parse(localStorage.getItem(key)).entries[0];
  const scores=entry.scores;
  const cnnUsed=entry.recognized?.cnn?.length===8;
  el('captureStart').click();
  return checkPanel(scores,cnnUsed,stream);
  async function checkPanel(scores,cnnUsed,source){
  const optIn=el('saveOriginals').checked;
  const move=document.querySelector('#result .bigmove, #result h3')?.textContent;
  const stopped=source?source.getTracks().every(t=>t.readyState==='ended'):!el('captureStart').disabled;
  const before=[outerWidth,outerHeight];
  await el('compact').onclick();
  const reduced=()=>outerWidth<before[0] && outerHeight<before[1];
  for(let i=0;i<30&&!reduced();i++)await sleep(50);
  const small=reduced();
  const float=el('floatMove').textContent;
  await el('expandPanel').onclick();
  const original=()=>outerWidth===before[0] && outerHeight===before[1];
  for(let i=0;i<30&&!original();i++)await sleep(50);
  return {scores,move,float,modes,cnnUsed,optIn,picker,stopped,restored:small&&original()};
  }
}
verify().catch(e=>{console.error(e);process.exitCode=1});
