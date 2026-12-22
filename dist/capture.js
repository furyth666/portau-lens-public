/* Capture only after explicit selection. Compare recognized observations so
   animation outside the table cannot create a second log entry. */
function installCapture({useCNN=()=>false,opponentName=()=>'庄家',blocked,recognize,accept,stale,stopped,matchId}){
 const el=id=>document.getElementById(id);
 const start=el('captureStart'),status=el('captureStatus'),dialog=el('sourcePicker');
 const desktop=window.portauDesktop;
 const originals=el('saveOriginals');
 if(desktop){
  el('liveOptions').hidden=el('liveHelp').hidden=false;
  originals.checked=false;
  start.title='选择共享窗口。默认不保留原图，可在推演设置中开启。';
  originals.onchange=()=>{
   el('livePrivacy').hidden=!originals.checked;
   start.title=originals.checked?'已开启本机保存，清空面板不会删除原图':'选择共享窗口。默认不保留原图，可在推演设置中开启。';
   el('dealerSampleStatus').textContent=el('autoSampleStatus').textContent='';
  };
 }
 const video=document.createElement('video'),canvas=document.createElement('canvas');
 const native=document.createElement('canvas');
 // Portrait coordinates are measured in frame heights. Keeping the original
 // height lets the identical classifier read only the narrow left HUD strip.
 const portrait=document.createElement('canvas');
 const portraitCtx=portrait.getContext('2d',{willReadFrequently:true});
 let nextScan=0,seenActor=null,pendingActor=null,pendingSince=0;
 let waiting=null;
 function show(isWaiting,message){
  if(waiting!==isWaiting){stale(isWaiting);waiting=isWaiting}
  if(status.textContent!==message)status.textContent=message;
 }
 const actorText={me:'我方回合',get opp(){return '等待'+opponentName()+'行动'},unknown:'请核对行动方'};
 function copyNative(){
  if(native.width!==video.videoWidth||native.height!==video.videoHeight){
   native.width=video.videoWidth;native.height=video.videoHeight;
  }
  nativeCtx.drawImage(video,0,0);
 }
 const nativeCtx=native.getContext('2d');
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 video.muted=true;video.playsInline=true;
 let stream=null,starting=false,timer=0,deadline=0,generation=0,previous='',last='',lastFrame=-1;
 let dealerSaved=false,retryAfter=0,episodeId=null;
 let cleanSince=null;
 function saveDealerFrame(actor,id){
  if(!desktop||!originals.checked||actor!=='opp'||dealerSaved||Date.now()<retryAfter)return;
  dealerSaved=true;
  const frameId=episodeId??=crypto.randomUUID();
  const metadata={schema:'portau-turn-frame-v1',frame_id:frameId,captured_at:new Date().toISOString(),
   match_id:matchId(),detected_actor:actor,reviewed_actor:null,source_width:native.width,source_height:native.height};
  // toBlob snapshots this canvas now, before the next video tick can replace it.
  native.toBlob(async blob=>{
   try{
    if(!blob)throw Error('原图编码失败');
    const png=await blob.arrayBuffer();
    if(id!==generation||!originals.checked){if(episodeId===frameId)dealerSaved=false;return}
    const dir=await desktop.saveLiveLabel({id:frameId,metadata,png});
    if(id===generation&&originals.checked)el('dealerSampleStatus').textContent=opponentName()+'回合原图已保存 · '+dir;
   }catch(err){
    if(id!==generation)return;
    if(episodeId===frameId){dealerSaved=false;retryAfter=Date.now()+5000}
    el('dealerSampleStatus').textContent=opponentName()+'回合原图保存失败，'+err.message;
   }
  },'image/png');
 }
 function releaseStream(source){
  for(const track of source.getTracks()){
   track.onended=track.onmute=track.onunmute=null;
   track.stop();
  }
 }
 function stop(message='实时识别已停止'){
  cleanSince=null;dealerSaved=false;retryAfter=0;episodeId=null;
  seenActor=null;pendingActor=null;waiting=null;nextScan=0;generation++;starting=false;
  clearTimeout(timer);clearTimeout(deadline);
  if(stream)releaseStream(stream);
  stream=null;
  for(const c of [canvas,native,portrait])c.width=c.height=1;
  video.srcObject=null;previous='';last='';lastFrame=-1;start.disabled=false;start.textContent='实时抓取';start.ariaPressed='false';status.textContent=message;
  stale(false);stopped();
 }
 async function tick(id){
  if(id!==generation)return;
  try{
   if(!blocked()&&video.readyState>=2&&video.currentTime!==lastFrame&&!stream.getVideoTracks()[0]?.muted){
    lastFrame=video.currentTime;
    const scale=Math.min(1,3840/video.videoWidth,2160/video.videoHeight);
    const w=Math.round(video.videoWidth*scale),h=Math.round(video.videoHeight*scale);
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    const pw=Math.min(video.videoWidth,Math.ceil(video.videoHeight*.29)),ph=video.videoHeight;
    if(portrait.width!==pw||portrait.height!==ph){portrait.width=pw;portrait.height=ph}
    portraitCtx.drawImage(video,0,0,pw,ph,0,0,pw,ph);
    const scanDue=performance.now()>=nextScan;
    if(scanDue)copyNative();
    const fallback=readPortauActor(portraitCtx.getImageData(0,0,pw,ph));
    const actor=useCNN()?await captionActor(portrait,fallback):fallback;
    if(id!==generation)return;

    if(actor!==seenActor){
     const now=performance.now();
     if(pendingActor!==actor){pendingActor=actor;pendingSince=now;return}
     // Brief gaps in the portrait effect occur even on an unchanged table.
     // A prolonged gap still suppresses advice and allows manual confirmation.
     if(actor==='unknown'&&seenActor!==null&&now-pendingSince<1200){
      if(now-pendingSince>=450)show(true,'头像暂不可见，等待确认行动方');
      return;
     }
     seenActor=actor;pendingActor=null;previous='';nextScan=0;cleanSince=null;
     if(actor==='me'){dealerSaved=false;episodeId=null;retryAfter=0}
     show(true,actorText[actor]+' · 正在确认牌面');
     return;
    }
    if(pendingActor!==null){pendingActor=null;nextScan=0}
    if(!scanDue)return;
    ctx.drawImage(native,0,0,w,h);
    const pixels=ctx.getImageData(0,0,w,h);
    let obs;
    try{obs=await recognize(pixels,actor)}catch(err){
     if(id!==generation)return;
     cleanSince=null;previous='';show(true,'等待牌桌：'+err.message);
     nextScan=performance.now()+650;return;
    }
    if(id!==generation)return;
    if(obs.placementGlow){
     cleanSince=null;previous='';nextScan=performance.now()+180;
     show(true,actorText[actor]+' · 等待放牌特效结束');return;
    }
    nextScan=performance.now()+650;
    const key=JSON.stringify([obs.state,obs.score,obs.uncertain,obs.split,obs.actor]);
    if(!obs.state.board.length||obs.state.me.every(r=>r===null)||obs.state.opp.every(r=>r===null)){
     cleanSince=null;previous='';show(true,'等待完整游戏牌桌');
    }else if(previous!==key){previous=key;cleanSince=performance.now();nextScan=0;show(true,actorText[actor]+' · 正在确认牌面稳定')}
    else{
     if(performance.now()-cleanSince<200){nextScan=0;return}
     if(key!==last){
      const accepted=accept(canvas,obs,native,performance.now()-cleanSince>=600);
      if(accepted==='retry'){
       nextScan=0;show(true,'牌序与画面不符，正在复核');return;
      }
      if(!accepted)throw Error('日志未能保存，请停止抓取后检查存储');
      last=key;
     }
     saveDealerFrame(obs.actor,id);
     show(false,actorText[obs.actor]);
    }
   }
  }catch(err){if(id===generation)stop('抓取停止：'+err.message);return}
  finally{if(id===generation)timer=setTimeout(()=>tick(id),100)}
 }
 function pending(message){
  starting=true;
  start.disabled=false;start.textContent='取消抓取';start.ariaPressed='true';
  status.textContent=message;
  const id=++generation;
  clearTimeout(deadline);
  deadline=setTimeout(()=>{
   if(id===generation&&starting)stop('等待共享超时，请关闭选择器后重试，或导入截图');
  },60000);
  return id;
 }
 async function begin(sourceId){
  const id=pending('请选择共享窗口，或点「取消抓取」');
  try{
   if(!navigator.mediaDevices?.getDisplayMedia)throw Error('请使用桌面版或 localhost 页面');
   if(sourceId){
    await desktop.select(sourceId);
    if(id!==generation)return;
   }
   const acquired=await navigator.mediaDevices.getDisplayMedia({video:{width:{ideal:3840},height:{ideal:2160},frameRate:{ideal:8,max:8}},audio:false});
   // The system picker can resolve after cancellation or after another start.
   if(id!==generation){releaseStream(acquired);return}
   stream=acquired;
   const track=stream.getVideoTracks()[0];
   if(!track||track.readyState==='ended')throw Error('共享窗口已关闭');
   track.onended=()=>{if(stream===acquired)stop('共享窗口已关闭')};
   track.onmute=()=>{if(stream===acquired){previous='';show(true,'共享画面已暂停，请恢复游戏窗口')}};
   track.onunmute=()=>{if(stream===acquired)rescan()};
   status.textContent='正在连接共享画面';
   video.srcObject=stream;await video.play();
   if(id!==generation)return;
   clearTimeout(deadline);starting=false;start.textContent='停止抓取';
   show(true,'正在确认牌桌');tick(id);
  }catch(err){
   if(id===generation)stop(err.name==='NotAllowedError'?'已取消共享或未获授权':'未开始抓取：'+err.message);
  }
 }
 start.onclick=async()=>{
  if(starting||stream){stop(starting?'已取消抓取，请关闭仍打开的共享选择器':undefined);return}
  if(!desktop?.sources){await begin();return}
  const id=pending('正在列出共享窗口');
  try{
   const items=await desktop.sources(),select=el('sourceList');
   if(id!==generation)return;
   clearTimeout(deadline);starting=false;start.textContent='实时抓取';start.ariaPressed='false';status.textContent='';
   select.replaceChildren();
   for(const item of items)select.add(new Option(item.name,item.id));
   const game=items.find(item=>/warframe/i.test(item.name));if(game)select.value=game.id;
   dialog.showModal();
  }catch(err){if(id===generation)stop('无法列出窗口：'+err.message)}
 };
 el('sourceConfirm').onclick=async()=>{
  const id=el('sourceList').value;if(!id||starting||stream)return;
  dialog.close();await begin(id);
 };
 const pin=el('pin');pin.hidden=!desktop;
 pin.onclick=async()=>{
  if(pin.disabled)return;
  pin.disabled=true;
  try{
   const pinned=await desktop.pin(pin.getAttribute('aria-pressed')!=='true');
   pin.setAttribute('aria-pressed',String(pinned));
   if(status.textContent.startsWith('置顶操作失败'))status.textContent='';
  }catch(err){status.textContent='置顶操作失败，'+err.message}
  finally{pin.disabled=false}
 };
 window.addEventListener('pagehide',()=>stop());
 function rescan(){
  if(starting)return true;
  if(!stream)return false;
  clearTimeout(timer);
  previous='';seenActor=null;pendingActor=null;lastFrame=-1;nextScan=0;cleanSince=null;
  show(true,'正在重新识别牌面');
  tick(++generation);
  return true;
 }
 return {stopCapture:()=>{if(starting||stream)stop()},rescan};
}
