(()=>{
'use strict';
const $=s=>document.getElementById(s);
const symbols=['小丑','A','2','3','4','5','6','7','8','9','10','J','Q','K'];
const show=n=>n==null?'＋':symbols[n];
const svg=id=>'<svg aria-hidden="true"><use href="#'+id+'"/></svg>';
const signed=n=>n>0?'+'+n:n<0?'−'+Math.abs(n):'0';
const example=()=>({board:[1,2,3,6,7,8,9,10,11,12],jokers:[],me:[4,5,13,9],opp:[4,5,1,8]});
const empty=()=>({board:[],jokers:[],me:Array(4).fill(null),opp:Array(4).fill(null)});
let state=empty(), mode='等待牌桌', depth=0,markJoker=false, selected=0, expanded=false, candidates=[],revision=0,fromShot=false;
let doubts=new Set(), pending=false, focusHand=null;
let tradeSlots=[],freshSlots=[],liveActor='me',livePrior=null,observedTurn=null;
let personalCourts=[];
try{personalCourts=JSON.parse(localStorage.getItem('portau.court-memory.v1')||'[]').filter(r=>
 typeof r.code==='string'&&r.code.length===280&&Number.isInteger(r.rank)&&r.raw>=11).slice(-192)}catch{}
let handCodes=null,splitAt=null;
function clearTradeSlots(){tradeSlots=[];freshSlots=[];splitAt=null;handCodes=null}
function renderTrades(ready,mine,known){
 const slots=portauTrades.tradeCandidates(state);
 const visible=ready&&depth===0&&slots.length>0&&known&&mine>0;
 $('tradeBox').hidden=!visible;
 $('tradeSettings').hidden=!$('trade').checked;
 const options=$('tradeSlots');
 options.replaceChildren();
 const locked=i=>freshSlots.includes(i)||Number.isInteger(sequence?.eligible)&&i>=sequence.eligible;
 tradeSlots=tradeSlots.filter(i=>slots.includes(i)&&!locked(i)&&!doubts.has('me'+i));
 if(!visible)return;
 const allowed=$('trade').checked;
 $('tradeHint').textContent=splitAt!=null?'已检测到手牌间隔。右侧新牌本回合不能再换，左侧勾选项可参与单换。':slots.every(locked)?
   '这几张牌可能是本回合刚抽到的，暂不参与换牌。':
   '仅勾选游戏里能换的牌。未勾选的牌不会被换掉。';
 for(const i of slots){
   const label=node('label',options),input=node('input',label);
   input.type='checkbox';input.checked=allowed&&tradeSlots.includes(i);input.dataset.slot=i;
   const fresh=locked(i),doubt=doubts.has('me'+i);
   input.disabled=fresh||doubt;
   label.append('第 '+(i+1)+' 张 '+show(state.me[i])+(fresh?' · 疑似新抽':doubt?' · 待核对':''));
   input.onchange=()=>{
     if(input.checked)tradeSlots.push(i);else tradeSlots=tradeSlots.filter(x=>x!==i);
     refresh();$('tradeSlots').querySelector('[data-slot="'+i+'"]')?.focus({preventScroll:true});
   };
 }
}
function notice(msg,ok=false){$('notice').hidden=!msg;$('notice').className=ok?'ok':'';$('notice').textContent=msg}
function advise(){
 if(!fromShot)return;
 if(doubts.size)notice('有 '+doubts.size+' 处标记待核对。请对照截图核对带问号的位置，点手牌可确认或修改。');
 else if(!scores().known)notice('未能完整读取比分，请对照截图补全。补全后更新建议。');
 else notice('已读取牌局。请核对双方比分、手牌和桌面。',true);
}
function points(r){
 let lo=r-1,hi=r+1;
 while(lo>0&&!state.board.includes(lo))lo--;
 while(hi<14&&!state.board.includes(hi))hi++;
 return lo===0||hi===14?2:r-lo===hi-r?7:4;
}
function editor(){
 $('mode').textContent=mode;
 $('jokerMode').setAttribute('aria-pressed',markJoker);
 $('jokerMode').textContent=markJoker?'点选小丑位置':'标记小丑';
 $('board').innerHTML=symbols.slice(1).map((s,i)=>{
   const r=i+1,t=state.board.includes(r),wild=state.jokers.includes(r),d=doubts.has('b'+r);
   const score=t?0:points(r);
   const info=wild?'小丑':t?'已占':'空位，可得 '+score+' 分';
   return '<button data-rank="'+r+'" data-score="'+score+'" class="slot'+(t?' taken':'')+(wild?' joker':'')+(d?' unsure':'')+'" aria-label="'+s+' '+info+(d?'，请核对':'')+'" aria-pressed="'+t+'">'+s+'<small>'+(wild?'✦':t?svg('check'):'+'+score)+'</small></button>';
 }).join('');
 for(const seat of ['me','opp']){
  $(seat).innerHTML=state[seat].map((r,i)=>{
   const d=doubts.has(seat+i),n=(seat==='me'?'我方':'对手')+'第 '+(i+1)+' 张';
   const face=r===null?show(r):portauCardFace(r);
   return '<button aria-haspopup="dialog" class="handcard'+(r===null?' empty':'')+(d?' unsure':'')+(r===0?' joker':'')+'" data-idx="'+i+'" aria-label="'+n+' '+(r===null?'未指定':show(r))+(d?'，请核对':'')+'">'+face+'</button>';
  }).join('');
 }
}
const tradeName=m=>show(m.rank)+(Number.isInteger(m.slot)?'（第 '+(m.slot+1)+' 张）':'');
const moveName=m=>m.kind==='pass'?'整手重抽':m.kind==='trade'?'换掉 '+tradeName(m):m.kind==='steal'?show(m.rank)+' 换小丑':m.kind==='wild'?'小丑放 '+show(m.rank):show(m.rank);
function moveTitle(m){
 const r=show(m.rank);
 return m.kind==='trade'?'先换掉 '+tradeName(m):m.kind==='pass'?'整手重抽':m.kind==='steal'?'用 '+r+' 换小丑':m.kind==='wild'?'小丑放在 '+r:'打出 '+r;
}
function setScores(me,opp){
 $('mine').value=me??'';$('theirs').value=opp??'';
}
function scores(){
 const a=$('mine'),b=$('theirs');
 const known=a.value!==''&&b.value!==''&&a.validity.valid&&b.validity.valid;
 return {mine:known?a.valueAsNumber:0,theirs:known?b.valueAsNumber:0,known};
}
const pct=v=>Number((100*v).toFixed(1))+'%';
const average=d=>signed(Number(d.toFixed(1)));
const finalScore=m=>m.end[0]+' 比 '+m.end[1];
function invalidCounts(){
 const cards=[...state.me,...state.opp,...state.board.map(r=>state.jokers.includes(r)?0:r)];
 return cards.some(r=>r!==null&&cards.filter(x=>x===r).length>4);
}
const observedPolicy='observed-dealer-mix-v1',sequencePolicy=portauSequencePolicy.id;
const policyNames={[sequencePolicy]:'牌序优先',[observedPolicy]:'实战庄家','visible-search-v1':'明牌推演'};
const policyChoice=id=>id===observedPolicy?id:sequencePolicy;
let selectedPolicy=sequencePolicy,effectivePolicy=selectedPolicy,sequence=null,discardPile=null;
try{selectedPolicy=policyChoice(localStorage.getItem('portau.policy.v1'))}catch{}
$('policySelect').value=selectedPolicy;
$('policySelect').onchange=()=>{
 selectedPolicy=policyChoice($('policySelect').value);
 try{localStorage.setItem('portau.policy.v1',selectedPolicy)}catch{}
 refresh();
};
const sequenceMessage={
 missing:'缺少开局',unmatched:'开局未匹配，请核对手牌顺序',conflict:'补牌或比分不符，请核对牌面',
 gap:'跳过的行动过多或抽牌数不明',exhausted:'牌库已空，下次补牌时洗回弃牌',recycled:'弃牌已洗回，顺序未知',turn:'行动方与记录不符',unresolved:'推演未完成'
};
const cardFace=r=>r===0?'✦':show(r);
const previewFace=({rank,probability})=>cardFace(rank)+(probability<1?'?':'');
function renderDiscard(){
 const panel=$('discardPanel'),head=$('discardStatus'),body=$('discardList');
 head.textContent=body.textContent='';
 panel.hidden=!discardPile||$('result').hidden;
 if(!discardPile){panel.open=false;return}
 const {known,count,deckCount,complete,source}=discardPile;
 head.textContent='弃牌堆 · '+(count!==null?count+' 张':known.length?'已确认 '+known.length+' 张':'历史不完整')+
  (deckCount!==null?'　牌库剩 '+deckCount+' 张':'');
 const groups=new Map();
 for(const rank of known)groups.set(rank,(groups.get(rank)||0)+1);
 if(groups.size)node('div',body,[...groups].map(([r,n])=>show(r)+(n>1?' × '+n:'')).join('　'),'discardRanks');
 if(!complete)node('div',body,count===null?'此前弃牌可能有遗漏，仅排除已确认的牌。':
  (source==='sequence'?'候选牌序有分歧，':'换牌先后不明，')+'有 '+(count-known.length)+' 张弃牌点数未定。');
 else node('div',body,(source==='sequence'?'按候选牌序推算。':'按连续牌面推算。')+
  (count?'牌库抽空后，下次补牌时才洗回弃牌。':'当前没有弃牌。'));
}
function renderSequence(){
 const panel=$('sequencePanel'),cards=$('sequenceCards'),status=$('sequenceStatus'),details=$('sequenceDetails');
 cards.replaceChildren();status.replaceChildren();$('sequenceList').replaceChildren();
 panel.hidden=!sequence||$('result').hidden;
 const matched=sequence?.status==='matched';
 cards.hidden=details.hidden=!matched;
 if(!sequence){details.open=false;return}
 if(!matched){
  details.open=false;
  status.textContent=sequenceMessage[sequence.status]+(candidates.length?' · 已用随机模拟':' · 等待新画面');
  return;
 }
 const {preview,offset,candidates:rows,total,origin}=sequence;
 node('span',status,'公共牌库 · 已抽 '+offset+' 张');
 node('b',status,(origin?'还原开局 · ':'')+(rows.length===1?'唯一匹配':rows.length+' 种候选'));
 preview.forEach((entry,i)=>{
  const cell=node('li',cards,previewFace(entry),entry.probability<1?'uncertain':'');
  cell.title=(i?'第 '+(i+1)+' 张':'下一张')+' · '+show(entry.rank)+(entry.probability<1?' · 候选权重 '+pct(entry.probability):'');
  cell.setAttribute('aria-label',cell.title);
 });
 details.querySelector('summary').textContent='查看剩余 '+(47-offset)+' 张'+(preview.some(x=>x.probability<1)?' · ? 表示有分歧':'');
 const list=$('sequenceList');
 node('p',list,'双方按从左到右的顺序共用牌库。✦ 表示小丑。'+(rows.length>1?'预览显示权重最高的一组。':''));
 rows.forEach((r,i)=>{
  if(rows.length>1)node('b',list,'候选 '+(i+1)+' · 权重 '+pct(r.weight/total));
  const line=node('div',list,null,'stockLine');
  for(const rank of r.draws)node('span',line,cardFace(rank));
 });
}
function trackPosition(){
 discardPile=null;
 if(depth||pending||demoMode||manualWaiting||doubts.size||!scores().known||
    !state.board.length||state.board.length===13||invalidCounts()||![...state.me,...state.opp].every(Number.isInteger))return null;
 const prior=readHistory();
 // Corrections replace the last observation. Replay visible states, ignoring
 // all recorded recommendations and inference metadata, even after reload.
 const ordered=selectedPolicy===sequencePolicy;
 const {pile,...result}=portauDiscard.infer([...prior,{state:snapshotState(),scores:rawScores()}],{ordered});
 discardPile=pile;
 if(!ordered)return null;
 if(result.status==='incomplete'||result.status==='finished')return null;
 if(liveActor==='me'&&result.playerTurn===false)return {status:'turn'};
 return result;
}
function refresh(persist=true,confirmedTurn=false){
 for(const button of recognizerButtons)button.disabled=pending;
 $('policyControl').hidden=depth!==0;
 selected=0;expanded=false;editor();
 const {mine,theirs,known}=scores(),margin=mine-theirs;
 $('gap').className=!known||!margin?'':margin<0?'down':'up';
 $('gap').textContent=!known?'请填比分':!margin?'平分':(margin<0?'落后 ':'领先 ')+Math.abs(margin)+' 分';
 const ready=liveActor==='me'&&!pending&&!manualWaiting&&state.board.length>0&&state.board.length<13&&known&&!doubts.size&&state.me.length===4&&state.opp.length===4&&state.me.every(Number.isInteger)&&state.opp.every(Number.isInteger)&&!invalidCounts();
 sequence=trackPosition();
 // The dealer may have exchanged a playable card before redrawing.
 // Only restore slots on a new turn, never on checkbox refreshes.
 if(ready&&fromShot&&(appendEntry||confirmedTurn)&&splitAt==null&&sequence?.status==='matched'&&
    sequence.playerTurn&&sequence.eligible===4&&portauDiscard.lastComplete(readHistory())?.actor==='opp'){
  freshSlots=[];tradeSlots=portauTrades.tradeCandidates(state);
 }
 renderTrades(ready,mine,known);
 const input=portauDiscard.attach({...state,mine,theirs,canTrade:$('trade').checked,tradeSlots,freshSlots},discardPile);
 effectivePolicy=depth?'visible-search-v1':selectedPolicy;
 const ranked=ready&&sequence?.status==='matched'?portauSequencePolicy.forecast(input,sequence):null;
 if(!depth&&selectedPolicy===sequencePolicy&&!ranked&&(ready||sequence?.status!=='matched')){
  effectivePolicy=observedPolicy;
  if(ready&&sequence?.status==='matched')sequence={status:'unresolved'};
 }
 candidates=!ready?[]:depth?solvePortau({...state,depth}):ranked||forecastPortau(input,{samples:128});
 renderSequence();
 renderDiscard();
 draw();
 updateLogBar();
 if(persist)saveObservation();
}
function movesLine(line){
 if(!line?.length)return '';
 const cells=line.map((p,i)=>(i&&line.length<=3?'<i class="sep"></i>':'')+'<div class="step'+(i%2?' rival':'')+'"><span>'+(i%2?'对手':'我方')+'</span><strong>'+(p.kind==='pass'&&depth?'跳过':moveName(p))+'</strong><b>'+signed(p.points)+' 分</b></div>').join('');
 return '<div class="line'+(line.length>3?' long':'')+'">'+cells+'</div>';
}
function draw(){
 document.querySelector('.slot.best')?.classList.remove('best');
 const active=$('me').querySelector('.active');
 if(active){
   active.classList.remove('active');
   active.removeAttribute('aria-description');
 }
 const full=state.board.length===13,missing=!state.board.length||!state.me.some(r=>r!==null)||!state.opp.some(r=>r!==null);
 const unidentified=fromShot&&(state.me.some((r,k)=>r===null&&doubts.has('me'+k))||state.opp.some((r,k)=>r===null&&doubts.has('opp'+k)));
 const noMove=!candidates.length,live=depth===0;
 const {mine,theirs,known}=scores();
 const note=live&&!known?'比分未填全，补全后更新建议。':'';
 const warning=(doubts.size?'请先核对带问号的牌。':'')+note;
 const method=live?'按当前比分和明牌模拟到终局，考虑随机补牌。':'只看现有手牌，不计补牌和付费换牌。净分是本次推演中我方得分减去对手得分。';
 $('analysisNotes').hidden=true;
 $('choices').hidden=true;
 if(full||missing||noMove||unidentified||pending){
   const [title,desc]=pending?['正在识别','正在定位桌面和双方手牌…']:full?['牌局已结束',known?'我方 '+mine+' 分，对手 '+theirs+' 分。':'13 个牌位均已填满。']:unidentified?['请先补全手牌','点击带问号的空白手牌，选择截图中的点数。']:missing?['等待牌局','导入截图，或手动填写牌位、手牌和比分。']:liveActor!=='me'?[liveActor==='opp'?'等待庄家行动':'请确认行动方','轮到你且画面稳定时，可点「确认我方回合」。']:['请核对当前牌面',!known?'请填写双方比分。':invalidCounts()?'同点数牌或小丑超过四张，请检查手牌与桌面。':doubts.size?'请确认带问号的手牌和桌面位置。':'请补全双方各四张手牌。'];
   $('result').innerHTML=manualWaiting?'<div class="noact"><h3>请录入下一手</h3>按新画面更新手牌、桌面和比分。</div>':
    '<div class="noact"><h3>'+title+'</h3>'+desc+'</div>';
   if(full)$('method').textContent='';
   return;
 }
 const m=candidates[selected],exact=live&&m.exact&&Array.isArray(m.end),simulation=live&&!exact;
 const isPass=m.kind==='pass',isTrade=m.kind==='trade',rank=show(m.rank);
 // A wild move names the target on the board, but the card in hand is the joker.
 const handRank=m.kind==='wild'?0:m.rank;
 const idx=isPass?-1:Number.isInteger(m.slot)?m.slot:state.me.indexOf(handRank);
 if(idx>=0){
   const card=$('me').children[idx];
   card.classList.add('active');
   card.setAttribute('aria-description',selected?'当前走法使用的牌':'推荐走法使用的牌');
 }
 if(!isTrade&&!isPass)$('board').children[m.rank-1].classList.add('best');
 const locked=exact&&known&&!doubts.size&&candidates.every(p=>p.exact&&p.end?.[0]<p.end?.[1]);
 const single=state.board.length===12;
 const danger=locked||exact&&known&&m.end[0]<m.end[1];
 const passRisk=isPass&&known&&single&&mine<theirs+points(Array.from({length:13},(_,i)=>i+1).find(r=>!state.board.includes(r)))&&
    (state.opp.includes(0)||state.opp.some(r=>r!=null&&!state.board.includes(r)));
 const title=passRisk?'重抽后对手可收尾':locked?(single?'收尾仍落后':'对手可锁胜'):moveTitle(m);
 const faceClass=isPass?' redraw':handRank===0?' joker':'';
 const face=isPass?svg('redraw'):portauCardFace(handRank);
 const inferred=effectivePolicy===sequencePolicy;
 const secondLabel=exact?'本手打出后终局比分':simulation?(inferred?'模拟胜率':'样本胜率'):'推演净分';
 const secondValue=exact?finalScore(m):simulation?(doubts.size||!known?'待核对':pct(m.win)):signed(m.delta);
 const firstLabel=locked?'可出':isTrade?'换牌扣分':'本手得分';
 const firstValue=locked?(m.kind==='wild'?'✦ '+rank:rank):signed(m.points);
 const feature='<div class="feature'+(danger?' danger':'')+'"><div class="face'+faceClass+'" aria-hidden="true">'+face+'</div><div><div class="bigmove">'+title+'</div><div class="nums"><span>'+firstLabel+'<b>'+firstValue+'</b></span><span>'+secondLabel+'<b>'+secondValue+'</b></span></div></div></div>';
 const ties=candidates.filter(c=>c.delta===candidates[0].delta).length;
 let sub,reason='',detail='',explain=method;
 if(exact){
   const reply=m.line?.[1],margin=m.end[0]-m.end[1];
   const outcome=margin===0?'双方打平。':(margin<0?'我方落后 ':'我方领先 ')+Math.abs(margin)+' 分。';
   if(reply){
     const replyText=reply.kind==='wild'?'对手用小丑补 '+show(reply.rank):'对手打出 '+show(reply.rank);
     reason=moveTitle(m)+' 得 '+m.points+' 分，'+replyText+' 得 '+reply.points+' 分。'+outcome;
     if(locked&&candidates.every(p=>p.end[0]===m.end[0]&&p.end[1]===m.end[1])&&new Set(candidates.map(p=>p.rank)).size>1)reason+='两个空位先填哪个，结果都一样。';
   }else reason=moveTitle(m)+' 得 '+m.points+' 分，牌桌填满。'+outcome;
   sub=selected?'所选走法':'收尾顺序';detail=movesLine(m.line);
   explain='以我方在前，按现有手牌直接收尾计算。若对手另作选择，结果可能变化。';
 }else if(simulation){
   if(isTrade){
    const next=m.follow?.length===1?m.follow[0]:null;
    reason=next?'预计换到 '+show(next.draw)+'，再'+(next.kind==='trade'?moveName(next):moveTitle(next))+'。换后请核对新牌。':
     '花 1 分换掉这张牌。抽到新牌后，请重新截图再决定出哪张。';
   }
   else if(isPass){
     reason='当前没有可直接出的牌。整手重抽会结束本回合。';
     if(known&&state.board.length===12){
       const missingRank=Array.from({length:13},(_,i)=>i+1).find(r=>!state.board.includes(r)),p=points(missingRank);
       if(state.opp.includes(0)||state.opp.includes(missingRank)){
         const lose=mine<theirs+p;
         if(lose){
           const last=mine+p-theirs-1;
           reason='整手重抽后，对手可用现牌填 '+show(missingRank)+' 得 '+p+' 分，我方会输。';
           if(mine>0&&last>=0){
              reason+='若还有可换手牌，先考虑付费抽 '+show(missingRank)+' 或小丑。';
              if(last>0)reason+='前 '+Math.min(4,last)+' 次内抽到可反胜。';
              if(last<4)reason+='第 '+(last+1)+' 次抽到可平局。';
              reason+='请在下方勾选游戏里还能换的牌，再比较换牌。';
           }
         }
       }
     }
   }
   else if(m.kind==='steal')reason='取回小丑得 0 分，不从公共牌库补牌。下次出牌前请核对牌面。';
   else if(inferred){
    const next=sequence.preview[0];
    reason='预计补到 '+show(next.rank)+(next.probability<1?'（权重 '+pct(next.probability)+'）':'')+'，到终局分差平均变化 '+average(m.delta)+' 分。';
   }else reason='本手后还剩 '+(12-state.board.length)+' 个空位。模拟至终局，分差平均变化 '+average(m.delta)+' 分。';
   sub=m.enumerated?'残局分支推演':inferred?'按推算牌序模拟':(m.samples||'')+(m.samples?' 次模拟':'模拟结果');
   detail='<div class="outcome"><b>胜 '+pct(m.win)+'</b><b>平 '+pct(m.draw)+'</b><b>负 '+pct(m.loss)+'</b></div>';
   explain=(m.enumerated?'在匹配牌序的共同部分内，按五种庄家习惯逐步计算至终局。':inferred?'对所有匹配牌序按种子数加权，比较本回合的换牌组合与直接出牌。双方共用牌库。':'')+
    '模拟结果尚未用庄家实战校准。100% 也不保证实战获胜。';
 }else{
   sub=selected?'所选走法':doubts.size?'待核对的走法':ties>1?'并列最优 · '+ties+' 种':'推演路径';
   detail=movesLine(m.line);
 }
 const back=selected?'<button id="back" class="quiet">回到首选</button>':'';
 $('result').innerHTML=feature+(reason||warning?'<p class="reason">'+(warning?'<span class="down">'+warning+'</span>':'')+reason+'</p>':'')+'<div class="spread row"><h3>'+sub+'</h3>'+back+'</div>'+detail;
 if($('back'))$('back').onclick=()=>{selected=0;draw();$('advice').focus({preventScroll:true})};
 $('choices').hidden=false;
 $('netTitle').textContent=secondLabel;
 $('compare').innerHTML=candidates.slice(0,expanded?undefined:4).map((p,i)=>{
   const crown=!i&&!doubts.size&&(live?known&&p.win>0:p.delta>0);
   const last=live?(p.exact?finalScore(p):pct(p.win)):signed(p.delta);
   return '<tr data-number="'+i+'" class="'+(i===selected?'sel':'')+'"><td><button aria-pressed="'+(i===selected)+'">'+moveName(p)+(crown?svg('crown'):'')+'</button></td><td>'+signed(p.points)+'</td><td>'+last+'</td></tr>';
 }).join('');
 $('more').hidden=candidates.length<=4;
 $('more').textContent=expanded?'收起':'展开其余 '+(candidates.length-4)+' 种选择';
 $('analysisNotes').hidden=false;
 $('method').textContent=(candidates.limited?'分支较多，已完成 '+candidates.depth+' 步。':'')+explain;
}
function change(){demoMode=false;manualWaiting=false;mode=fromShot?'截图校对':'手动牌局';if(fromShot)advise();else notice('');refresh()}
for(const id of ['mine','theirs'])$(id).oninput=()=>{if(!demoMode)manualWaiting=false;tradeSlots=[];if(fromShot)advise();refresh()};
$('trade').onchange=()=>{tradeSlots=[];refresh()};
$('depth').onclick=e=>{
 const b=e.target.closest('button');if(!b)return;
 depth=Number(b.dataset.value);for(const t of $('depth').children)t.setAttribute('aria-pressed',t===b);
 refresh();
};
$('compare').onclick=e=>{
 const tr=e.target.closest('tr');if(!tr)return;
 selected=Number(tr.dataset.number);draw();
 $('compare').rows[selected].querySelector('button').focus({preventScroll:true});
};
$('more').onclick=()=>{expanded=!expanded;if(!expanded&&selected>=4)selected=0;draw()};
$('jokerMode').onclick=()=>{markJoker=!markJoker;editor();draw()};
$('board').onclick=e=>{
 const b=e.target.closest('button');if(!b)return;
 const r=Number(b.dataset.rank),occupied=state.board.includes(r);
 if(markJoker){
  if(!occupied)state.board.push(r);
  if(state.jokers.includes(r))state.jokers=state.jokers.filter(n=>n!==r);
  else state.jokers.push(r);
  markJoker=false;
 }else if(occupied){
  state.board=state.board.filter(n=>n!==r);state.jokers=state.jokers.filter(n=>n!==r);
 }else state.board.push(r);
 doubts.delete('b'+r);change();
 $('board').children[r-1].focus({preventScroll:true});
};
for(const seat of ['me','opp'])$(seat).onclick=e=>{
 const b=e.target.closest('button');if(!b)return;
 const k=Number(b.dataset.idx);focusHand={seat,k};
 $('pickTitle').textContent=(seat==='me'?'我方':'对手')+' · 第 '+(k+1)+' 张牌';
 $('rankgrid').innerHTML=[1,2,3,4,5,6,7,8,9,10,11,12,13,0,null].map(r=>'<button data-val="'+r+'" aria-pressed="'+(r===state[seat][k])+'" class="pick'+(r===state[seat][k]?' active':'')+(r===null||r===0?' word':'')+'">'+(r===null?'移除':show(r))+'</button>').join('');
 $('picker').showModal();
 $('rankgrid').querySelector('.active')?.focus({preventScroll:true});
};
$('rankgrid').onclick=e=>{
 const b=e.target.closest('button');if(!b)return;
 const {seat,k}=focusHand;

 state[seat][k]=b.dataset.val==='null'?null:Number(b.dataset.val);
 if(fromShot){
  const tracked=portauTrades.exchangeState(portauDiscard.lastComplete(readHistory()),state,rawScores(),splitAt,liveActor);
  freshSlots=splitAt!=null?[0,1,2,3].slice(splitAt):tracked.fresh;
  tradeSlots=tradeSlots.filter(i=>!freshSlots.includes(i));
  const code=handCodes?.[seat]?.[k],raw=original?.unassisted?.[seat]?.[k]??original?.state[seat][k],rank=state[seat][k];
  if(code&&raw>=11&&Number.isInteger(rank)){
   personalCourts=personalCourts.filter(r=>r.code!==code||r.raw!==raw);
   personalCourts.push({raw,rank,code});personalCourts=personalCourts.slice(-192);
   try{localStorage.setItem('portau.court-memory.v1',JSON.stringify(personalCourts))}catch{notice('当前窗口已记住校正，重启后可能需要重新确认。')}
  }
 }
 doubts.delete(seat+k);$('picker').close();change();$(seat).children[k].focus({preventScroll:true});
 saveLiveReview(seat,k);
};
$('openHelp').onclick=()=>$('helpBox').showModal();
document.querySelectorAll('dialog').forEach(el=>{
 el.querySelector('.close').onclick=()=>el.close();
 el.onclick=e=>{if(e.target===el){const b=el.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)el.close()}};
});
let sourceImage=null,liveFrame=null;
let saveQueue=Promise.resolve(),latestSave=0;
function saveLiveReview(seat,slot){
 const frame=liveFrame;
 if(!window.portauDesktop||!frame||!original||!$('saveOriginals').checked)return;
 frame.reviewed.add(seat+slot);
 const game=book.current(),raw=sourceImage;
 const metadata={schema:'portau-live-label-v1',kind:'game',frame_id:frame.id,captured_at:frame.time,
  match_id:game?.match_id??null,turn_id:observedTurn,entry:game?.entries.at(-1)?.index??null,
  source_width:raw.width,source_height:raw.height,recognized:original,reviewed:[...frame.reviewed],
  annotation:{state:snapshotState(),scores:rawScores(),uncertain:[...doubts]}};
 const output=$('autoSampleStatus'),sequence=++latestSave;
 output.textContent='正在保存实战校对样本…';
 saveQueue=saveQueue.then(async()=>{
  let png;
  if(!frame.saved){
   const blob=await new Promise(resolve=>raw.toBlob(resolve,'image/png'));
   if(!blob)throw Error('原图编码失败');
   png=await blob.arrayBuffer();
  }
  if(!$('saveOriginals').checked||frame!==liveFrame)return;
  const dir=await portauDesktop.saveLiveLabel({id:frame.id,png,metadata});
  frame.saved=true;
  if(sequence===latestSave)output.textContent='已自动保存 · '+dir;
 }).catch(err=>{output.textContent='样本保存失败：'+err.message});
}
function release(){
 liveFrame=null;sourceImage=null;handCodes=null;splitAt=null;$('sampleStatus').textContent='';
 for(const c of [$('shot'),$('big')]){c.width=1;c.height=1}
 $('preview').hidden=true;$('blank').hidden=false;
}
function reset(isExample){
 capture?.stopCapture();liveActor='me';livePrior=null;observedTurn=null;
 if(!flushEntry())return;
 clearTradeSlots();demoMode=isExample;appendEntry=true;manualWaiting=false;original=null;statusMessage();
 revision++;$('board').closest('.editor').inert=false;pending=false;fromShot=false;doubts.clear();markJoker=false;release();notice('');
 setScores(isExample?18:null,isExample?20:null);state=isExample?example():empty();mode=isExample?'示例牌局':'手动牌局';refresh()
}
$('demo').onclick=()=>reset(true);$('clear').onclick=()=>reset(false);
function enlarge(){
 const c=$('big'),s=$('shot');c.width=s.width;c.height=s.height;c.getContext('2d').drawImage(s,0,0);$('viewer').showModal();
}
$('zoomBtn').onclick=$('zoomShot').onclick=enlarge;
$('viewer').addEventListener('close',()=>{$('big').width=1;$('big').height=1});
$('blank').onclick=$('replace').onclick=()=>$('uploadFile').click();
$('uploadFile').onchange=e=>{const f=e.target.files[0];if(f)load(f);e.target.value=''};
document.addEventListener('paste',e=>{
 const f=Array.from(e.clipboardData?.items||[]).find(i=>i.type.startsWith('image/'))?.getAsFile();
 if(document.querySelector('dialog[open]'))return;
 if(f){e.preventDefault();load(f)}else if(e.target.tagName!=='INPUT')notice('剪贴板没有图片，请复制对局截图再粘贴。')
});
let dragging=0;
function drag(active){$('space').hidden=!active;$('drop').classList.toggle('drag',active)}
document.addEventListener('dragenter',e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();dragging++;drag(true)}});
document.addEventListener('dragover',e=>e.preventDefault());
document.addEventListener('dragleave',()=>{dragging=Math.max(0,dragging-1);if(!dragging)drag(false)});
document.addEventListener('drop',e=>{
 e.preventDefault();dragging=0;drag(false);const f=e.dataTransfer.files[0];if(f)load(f)
});
const recognizerButtons=$('recognitionMode').querySelectorAll('button');
let useCNN=true;
try{useCNN=localStorage.getItem('portau.recognizer')!=='classic'}catch{}
function renderRecognizer(){
 for(const button of recognizerButtons){
   button.setAttribute('aria-pressed',String((button.dataset.recognizer==='cnn')===useCNN));
 }

}
renderRecognizer();
async function recognize(img,actor){
 const x=scanPortau(img,personalCourts);
 let cnn=null;
 if(useCNN){
   x.actor=actor??await captionActor($('shot'),x.actor);
   cnn=await classifyHands(img,x);
 }else{
   x.actor=actor??x.actor;
 }
 let score={me:null,opp:null};
 try{score=readPortauScores(img)}catch{}
 const uncertain=[];
 for(const seat of ['me','opp'])x[seat].forEach((b,i)=>{if(b.unsure)uncertain.push(seat+i)});
 x.board.forEach(b=>{if(b.unsure)uncertain.push('b'+b.rank)});
 const rawHands={},codes={},rawUncertain=uncertain.filter(k=>k.startsWith('b'));
 for(const seat of ['me','opp']){
  rawHands[seat]=x[seat].map(b=>b.rawRank);codes[seat]=x[seat].map(b=>b.code);
  x[seat].forEach((card,i)=>{if(card.rawUnsure)rawUncertain.push(seat+i)});
 }
 const split=portauTrades.handSplit(x.me.map(b=>b.box));
 return {cnn,actor:x.actor,placementGlow:x.placementGlow,split,rawHands,codes,rawUncertain,boxes:{me:x.me.map(b=>b.box),opp:x.opp.map(b=>b.box),board:x.board.map(b=>b.box)},state:{board:x.board.filter(b=>b.taken).map(b=>b.rank),jokers:x.board.filter(b=>b.joker).map(b=>b.rank),
  me:x.me.map(b=>b.rank),opp:x.opp.map(b=>b.rank)},score,uncertain};
}
function readHistory(){
 const entries=book.current()?.entries||[];
 if(!appendEntry)entries.pop();
 return entries;
}
function reviewRead(obs,entries){
 return portauDiscard.reviewScan(entries,{state:obs.state,uncertain:obs.uncertain,
  scores:{player:obs.score.me,dealer:obs.score.opp}},!depth&&selectedPolicy===sequencePolicy);
}
function applyRead(obs,c,review=reviewRead(obs,readHistory())){
 state=review.state;doubts=new Set(obs.uncertain);setScores(obs.score.me,obs.score.opp);
 fromShot=true;mode='截图识别';
 const prev=review.prev;
 splitAt=obs.split;handCodes=obs.codes;
 const tracked=portauTrades.exchangeState(prev,state,rawScores(),splitAt,liveActor);
 freshSlots=tracked.fresh;tradeSlots=tracked.eligible;
 original={recognizer:obs.cnn?"cnn":"classic",cnn:obs.cnn,actor:obs.actor,state:snapshotState(obs.state),unassisted:obs.rawHands,unassisted_uncertain:obs.rawUncertain,scores:rawScores(),uncertain:[...doubts],width:c.width,height:c.height,boxes:obs.boxes};
 advise();
}
$('myTurn').onclick=()=>{liveActor='me';$('myTurn').hidden=true;refresh(true,true)};
$('captureStart').hidden=!window.portauDesktop;
const capture=window.portauDesktop && installCapture({
 useCNN:()=>useCNN,
 matchId:()=>book.current()?.match_id??null,
 stopped:()=>{liveFrame=null;livePrior=null;$('myTurn').hidden=true},

 blocked:()=>pending||!!document.querySelector('dialog[open]')||['mine','theirs'].includes(document.activeElement?.id),
 recognize,
 stale:waiting=>{$('result').hidden=waiting;$('choices').hidden=waiting||!candidates.length;$('sequencePanel').hidden=waiting||!sequence;$('discardPanel').hidden=waiting||!discardPile},
 accept:(canvas,obs,native,confirmed)=>{
  if(!flushEntry())return false;
  const entries=book.current()?.entries||[];
  const nextRound=isNextPortauRound(entries.at(-1),obs);
  const review=reviewRead(obs,nextRound?[]:entries);
  if(review.conflict&&!confirmed)return 'retry';
  if(nextRound){
   book.finish();livePrior=null;observedTurn=null;unsaved=null;
   statusMessage('已识别下一局开局，上一局已存入对局日志。');
  }
  clearTradeSlots();demoMode=false;appendEntry=true;manualWaiting=false;
  const c=$('shot');c.width=canvas.width;c.height=canvas.height;c.getContext('2d').drawImage(canvas,0,0);
  $('preview').hidden=false;$('blank').hidden=true;
  const raw=document.createElement('canvas');raw.width=native.width;raw.height=native.height;
  raw.getContext('2d').drawImage(native,0,0);sourceImage=raw;
  liveFrame={id:crypto.randomUUID(),time:new Date().toISOString(),reviewed:new Set(),saved:false};$('sampleStatus').textContent='';
  const actor=obs.actor;
  observedTurn=livePrior&&actor===liveActor&&obs.state.board.length===livePrior.state.board.length?observedTurn:crypto.randomUUID();
  liveActor=actor;livePrior=obs;$('myTurn').hidden=actor!=='unknown';
  applyRead(obs,c,review);mode='实时识别';refresh();return !unsaved;
 }
});
for(const button of recognizerButtons){
 button.onclick=async()=>{
   const next=button.dataset.recognizer==='cnn';
   if(next===useCNN||pending||!flushEntry())return;
   useCNN=next;
   try{localStorage.setItem('portau.recognizer',next?'cnn':'classic')}catch{}
   renderRecognizer();
   if(capture?.rescan())return;
   if(!sourceImage||$('preview').hidden)return;
   if(mode==='截图校对'||(original&&JSON.stringify(rawScores())!==JSON.stringify(original.scores))){
     notice('已保留手动校对，下次识别将使用所选模式。',true);
     return;
   }
   const id=++revision;
   const c=$('shot');
   pending=true;
   $('board').closest('.editor').inert=true;
   refresh(false);
   try{
     const obs=await recognize(c.getContext('2d').getImageData(0,0,c.width,c.height));
     if(id!==revision)return;
     liveActor=obs.actor;
     $('myTurn').hidden=liveActor!=='unknown';
     applyRead(obs,c);
   }catch(err){
     if(id===revision)notice('重新识别失败，已保留上次结果。'+err.message);
   }finally{
     if(id===revision){
       pending=false;
       $('board').closest('.editor').inert=false;
       refresh();
     }
   }
 };
}
async function load(file){
 capture?.stopCapture();liveActor='me';livePrior=null;observedTurn=null;
 if(!flushEntry())return;
 clearTradeSlots();demoMode=false;appendEntry=true;manualWaiting=false;original=null;statusMessage();
 const id=++revision;
 for(const d of document.querySelectorAll('dialog[open]'))d.close();
 release();setScores(null,null);state=empty();markJoker=false;doubts.clear();pending=true;mode='识别中';fromShot=false;notice('');refresh();
 $('board').closest('.editor').inert=true;
 try{
   if(!/^image\/(png|jpeg|webp|bmp|x-ms-bmp)$/i.test(file.type))throw Error('请使用 PNG、JPEG、WebP 或 BMP 格式的图片。');
   if(file.size>48*1024*1024)throw Error('图片超过 48 MB，请先压缩或另存为 JPEG。');
   const bmp=await createImageBitmap(file);
   if(id!==revision){bmp.close();return}
   sourceImage=file;
   const c=$('shot'),scale=Math.min(1,2160/bmp.height,3840/bmp.width);
   c.width=Math.round(bmp.width*scale);c.height=Math.round(bmp.height*scale);
   const ctx=c.getContext('2d',{willReadFrequently:true});ctx.imageSmoothingQuality='high';
   ctx.drawImage(bmp,0,0,c.width,c.height);bmp.close();
   $('preview').hidden=false;$('blank').hidden=true;
   await new Promise(r=>setTimeout(r,16));if(id!==revision)return;
   if(c.width<600||c.height<320||c.width/c.height<1.23)throw Error('请使用包含上下手牌和完整桌面的横向截图。');
   const obs=await recognize(ctx.getImageData(0,0,c.width,c.height));
   if(id!==revision)return;
   liveActor=obs.actor;$('myTurn').hidden=liveActor!=='unknown';
   applyRead(obs,c);
   if(!state.board.length)notice('未检测到已占牌位，请对照截图补全桌面。');
 }catch(err){
   if(id!==revision)return;
   mode='手动牌局';notice((err instanceof DOMException?'无法读取图片，请换用 PNG 或 JPEG。':err.message)+' 也可以手动录入。');
 }finally{
   if(id===revision){pending=false;$('board').closest('.editor').inert=false;refresh()}
 }
}
// One entry per recognized position. Corrections update its effective state;
// what the scanner saw, what we recommended and what was played stay distinct.
let book,temporary=false,demoMode=false,appendEntry=true,manualWaiting=false,original=null,unsaved=null;
const snapshotState=(source=state)=>({
 board:[...source.board].sort((a,b)=>a-b),jokers:[...source.jokers].sort((a,b)=>a-b),
 me:[...source.me],opp:[...source.opp]
});
function rawScores(){
 const read=id=>$(id).value!==''&&$(id).validity.valid?$(id).valueAsNumber:null;
 return {player:read('mine'),dealer:read('theirs')};
}
function statusMessage(msg='',bad=false){
 const extra=temporary?'浏览器存储不可用，本页只临时记录，请下载备份。':'';
 $('saveMsg').hidden=!msg&&!extra;
 $('saveMsg').textContent=[msg,extra].filter(Boolean).join(' ');
 $('saveMsg').className=bad||temporary?'error':'';
}
function updateLogBar(){
 const n=book.current()?.entries.length||0;
 $('logCount').textContent='· '+n+' 手';$('logCount').hidden=!n;
 $('nextEntry').hidden=pending||!n||demoMode||manualWaiting||appendEntry;
 $('newGame').disabled=pending;
 $('logs').disabled=pending;
}
function saveObservation(){
 if(pending||demoMode||manualWaiting)return;
 if(!fromShot&&!state.board.length&&![...state.me,...state.opp].some(x=>x!=null))return;
 const incomplete=fromShot&&['me','opp'].some(s=>state[s].some((x,i)=>x===null&&doubts.has(s+i)));
 const actions=incomplete?[]:candidates.map(({kind,rank,slot,points,win,draw,loss,delta,end,samples,enumerated})=>
     ({kind,rank,slot,points,win,draw,loss,delta,end,samples,enumerated}));
 const previous=book.current()?.entries;
 const prior=previous?.at(appendEntry?-1:-2);
 if(!observedTurn||mode!=='实时识别'){
  const sameTurn=prior&&prior.scores?.player>rawScores().player&&rawScores().player!==null&&
   prior.scores.dealer===rawScores().dealer&&JSON.stringify(prior.state.board)===JSON.stringify(snapshotState().board)&&
   JSON.stringify(prior.state.jokers)===JSON.stringify(snapshotState().jokers)&&JSON.stringify(prior.state.opp)===JSON.stringify(state.opp);
  observedTurn=(sameTurn&&prior.turn_id)||(!appendEntry&&previous?.at(-1)?.turn_id)||crypto.randomUUID();
 }
 const discard_history=discardPile?{observed:[...discardPile.known],complete:discardPile.complete,count:discardPile.count,
  deck_count:discardPile.deckCount,source:discardPile.source,recycled:discardPile.recycled}:{observed:[],complete:false};
 const row={discard_history,turn_id:observedTurn,actor:liveActor,state:snapshotState(),scores:rawScores(),source:original?'screenshot':'manual',
   recognizer:original?.recognizer??null,recognized:original,uncertain:[...doubts],mode:depth?'search':'simulation',depth:depth||null,
   rules_version:portauRules.client.id,policy_version:effectivePolicy,selected_policy:selectedPolicy,
   sequence:sequence?{status:sequence.status,drawn:sequence.offset,count:sequence.candidates?.length,origin:sequence.origin,
    next:sequence.preview?.[0]}:null,
   model_version:depth?'visible-search-v1':globalThis.portauWeights?.model_id||'margin32-b230e01',can_trade:actions.some(a=>a.kind==='trade'),
   trade_enabled:$('trade').checked,trade_slots:[...tradeSlots],fresh_slots:[...freshSlots],
   recommendation:actions[0]||null,candidates:actions,actual_action:null};
 unsaved={row,append:appendEntry};
 flushEntry();
}
function flushEntry(){
 if(!unsaved)return true;
 try{
   book.record(unsaved.row,unsaved.append);unsaved=null;appendEntry=false;
   statusMessage();updateLogBar();return true;
 }catch(e){
   statusMessage(e.name==='QuotaExceededError'?'存储空间不足。请先下载并删除旧日志，再重试。':'本手尚未保存。'+e.message,true);
   return false;
 }
}
function exportBundle(){
 return {schema_version:1,exported_at:new Date().toISOString(),
   matches:[book?.current(),...(book?.history()||[])].filter(Boolean)};
}
function openLogs(){
 const dlg=$('journalBox');
 if(!dlg.open)dlg.showModal();
 try{renderLogs()}catch(err){
   logMsg('详细列表未能显示，仍可复制原始日志。'+err.message,true);
 }
 $('exportText').value=JSON.stringify(exportBundle(),null,2);
}
async function copyLogs(){
 $('exportBox').open=true;
 const field=$('exportText');
 field.value=JSON.stringify(exportBundle(),null,2);
 try{
   await navigator.clipboard.writeText(field.value);
   $('copyNotice').textContent='已复制，请粘贴到 ChatGPT 对话中。';
 }catch{
   field.focus();field.select();
   let ok=false;try{ok=document.execCommand('copy')}catch{}
   $('copyNotice').textContent=ok?'已复制，请粘贴到 ChatGPT 对话中。':'已全选。按 Ctrl+C 或长按文本复制，再粘贴到 ChatGPT。';
 }
}
function downloadLog(value){
 const content=JSON.stringify(value,null,2);
 const blob=new Blob([content],{type:'application/json;charset=utf-8'});
 const link=document.createElement('a'),url=URL.createObjectURL(blob);
 link.href=url;
 const dt=new Date(value.started_at||Date.now());
 const date=new Date(dt.getTime()-dt.getTimezoneOffset()*60000).toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','-');
 link.download='Portau-'+date+'-'+(value.match_id?.slice(-8)||'all')+'.json';
 document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 if($('journalBox').open){
   $('exportText').value=content;$('exportBox').open=true;
   $('copyNotice').textContent='已请求下载。如果没有文件，请点击复制日志或全选下方文本。';
 }
}
function beginRound(){
 if(pending||!flushEntry())return;
 let saved;
 try{saved=book.finish()}catch(e){statusMessage('日志保存失败，已保留当前牌局。'+e.message,true);return}
 $('trade').checked=true;reset(false);
 try{localStorage.setItem('portau.lens.started','1')}catch{}
 if(!saved){statusMessage('已新开一局。导入第一张截图即可开始记录。');return}
 try{
   downloadLog(saved);
   statusMessage('上一局共 '+saved.entries.length+' 手，'+(temporary?'已请求下载。':'已存入对局日志，可重新下载。')+'新一局已开始。');
 }catch{statusMessage('上一局已归档。请在「对局日志」中手动下载。',true)}
}
function initJournal(){
 try{book=makePortauLog(localStorage)}catch{
   temporary=true;
   const ram=new Map();
   book=makePortauLog({length:0,getItem:k=>ram.get(k)??null,setItem:(k,v)=>ram.set(k,v),removeItem:k=>ram.delete(k)});
 }
 $('newGame').onclick=beginRound;
 $('nextEntry').onclick=()=>{
   if(!flushEntry())return;
   observedTurn=null;liveActor='me';clearTradeSlots();manualWaiting=true;appendEntry=true;original=null;fromShot=false;demoMode=false;
   doubts.clear();markJoker=false;mode='手动牌局';release();notice('已记下这手。修改牌面或比分即可记录下一手。',true);refresh();
 };
 $('logs').onclick=openLogs;
 $('rescue').onclick=copyLogs;
 $('copyJson').onclick=copyLogs;
 $('selectJson').onclick=()=>{$('exportBox').open=true;$('exportText').focus();$('exportText').select()};
 $('exportAll').onclick=()=>downloadLog(exportBundle());
 const active=book.current(),last=active?.entries.at(-1);
 if(last){
   demoMode=false;appendEntry=false;liveFrame=null;original=last.recognized;fromShot=!!original;
   liveActor=last.actor||'me';observedTurn=last.turn_id;$('myTurn').hidden=liveActor!=='unknown';
   state=last.state;setScores(last.scores.player,last.scores.dealer);doubts=new Set(last.uncertain);
   mode='继续对局';depth=last.depth||0;
   $('trade').checked=last.trade_enabled??last.can_trade??true;
   freshSlots=last.fresh_slots??portauTrades.freshSlots(active.entries.at(-2),state,last.scores);
   tradeSlots=last.trade_slots??[];
   for(const b of $('depth').children)b.setAttribute('aria-pressed',Number(b.dataset.value)===depth);
   refresh(!depth&&!!last.recommendation&&!!last.selected_policy&&last.selected_policy!==selectedPolicy);statusMessage('已恢复本局 '+active.entries.length+' 手，继续上传截图即可。');
 }else{
   refresh(false);
   statusMessage();
 }
}
function node(tag,parent,text,cls){
 const el=document.createElement(tag);
 if(cls)el.className=cls;
 if(text!=null)el.textContent=text;
 parent.append(el);return el;
}
function button(parent,label,fn,cls='chip'){
 const b=node('button',parent,label,cls);b.type='button';b.onclick=fn;return b;
}
function logMsg(text,error=false){
 $('logStatus').textContent=text;$('logStatus').className=error?'error':'';
}
const pair=s=>(s?.player??'—')+' 比 '+(s?.dealer??'—');
const ranksText=cards=>(cards||[]).map(x=>x==null?'—':show(x)).join(' · ');
function gameDetails(parent,m,open){
 const done=!!m.ended_at,n=m.entries.length,when=new Date(m.started_at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
 const details=node('details',parent);details.open=open;
 const result=m.final_scores?({win:'胜',loss:'负',draw:'平'}[m.outcome]+' '+pair(m.final_scores)):'待填终局';
 node('summary',details,(done?result:'进行中')+'　'+n+' 手　'+when);
 const inner=node('div',details,null,'logInner');
 const versions=m.policy_versions??[...new Set(m.entries.map(portauEntryPolicy).filter(Boolean))];
 node('p',inner,'本局策略　'+(versions.map(v=>policyNames[v]||v).join('、')||'未记录'));
 if(done){
  const form=node('form',inner,null,'scoreline');
  const boxes=['我方终分','对手终分'].map((key,i)=>{
   const label=node('label',form,key);
   const input=node('input',label);input.type='number';input.min=0;input.max=99;input.step=1;
   input.inputMode='numeric';input.placeholder='—';input.value=m.final_scores?.[i?'dealer':'player']??'';
   return input;
  });
  const save=node('button',form,'保存比分','chip');save.type='submit';
  form.onsubmit=e=>{
   e.preventDefault();
   const values=boxes.map(b=>b.value===''?null:b.valueAsNumber);
   try{book.setFinal(m.match_id,...values);renderLogs(m.match_id);logMsg('比分已更新。请重新下载以保留更改。')}
   catch(err){logMsg(err.message,true)}
  };
 }
 for(const [i,r] of m.entries.entries()){
   const block=node('div',inner,null,'logTurn');
   node('small',block,'策略　'+(policyNames[portauEntryPolicy(r)]||portauEntryPolicy(r)||'未记录'));
   if(r.sequence?.status==='matched')node('div',block,'推算牌序　已抽 '+r.sequence.drawn+' 张 · '+r.sequence.count+' 种候选');
   else if(sequenceMessage[r.sequence?.status])node('div',block,'牌序　'+sequenceMessage[r.sequence.status]);
   const pile=r.discard_history;
   if(pile?.source)node('div',block,'弃牌堆　'+(pile.count!==null?pile.count+' 张':'已确认 '+pile.observed.length+' 张')+
    (pile.deck_count!==null?' · 牌库剩 '+pile.deck_count+' 张':' · 历史不完整'));
   const title=node('div',block,null,'row spread');
   node('strong',title,'第 '+(i+1)+' 手　'+pair(r.scores));
   node('span',title,r.recommendation?'建议'+moveTitle(r.recommendation):'无建议');
   node('div',block,'我方　'+ranksText(r.state?.me)+'　 /　对手　'+ranksText(r.state?.opp));
   const ranks=(r.state?.board||[]).map(k=>show(k)+(r.state?.jokers?.includes(k)?'✦':''));
   node('div',block,'桌面　'+(ranks.join(' · ')||'—')+(r.uncertain?.length?'　有待核对的牌':''));
   if(r.fresh_slots?.length)node('div',block,'疑似本回合新抽　'+r.fresh_slots.map(i=>'第 '+(i+1)+' 张 '+show(r.state.me[i])).join('、'));
   const label=node('label',block,'实际出牌');
   const select=node('select',label);select.setAttribute('aria-label','第 '+(i+1)+' 手实际出牌');
   const list=[null,...(r.candidates||[])];
   if(r.state&&r.scores){
    const actions=portauRules.legal({...r.state,mine:r.scores.player,canTrade:true,tradeSlots:portauTrades.tradeCandidates(r.state),freshSlots:r.fresh_slots});
    for(const a of actions)if(!list.some(m=>m&&m.kind===a.kind&&m.rank===a.rank&&(a.kind!=='trade'||m.slot===a.slot)))list.push(a);
   }
   if(r.actual_action&&!list.some(a=>a&&a.kind===r.actual_action.kind&&a.rank===r.actual_action.rank&&a.slot===r.actual_action.slot))list.push(r.actual_action);
   list.forEach((a,k)=>{
     const opt=node('option',select,a?moveTitle(a):'未记录');opt.value=k;
     if(a&&r.actual_action?.kind===a.kind&&r.actual_action.rank===a.rank&&a.slot===r.actual_action.slot)opt.selected=true;
   });
   select.onchange=()=>{
     const a=list[Number(select.value)];
     try{
       book.action(m.match_id,i,a?{kind:a.kind,rank:a.rank,slot:a.slot,points:a.points}:null);
       logMsg('已更新实际出牌。');
     }catch(err){renderLogs(m.match_id);logMsg(err.message,true)}
   };
 }
 const ops=node('div',inner,null,'logOps');
 if(done)button(ops,'删除此局',()=>{
    if(!confirm('确定删除这局本地日志？删除后无法恢复。'))return;
    try{book.remove(m.match_id);renderLogs();logMsg('已删除这局。')}catch(err){logMsg(err.message,true)}
 },'quiet');
 button(ops,'下载本局 JSON',()=>{
   const latest=done?book.history().find(a=>a.match_id===m.match_id):book.current();
   if(latest)downloadLog(latest);
 });
}
function renderLogs(openId){
 $('exportText').value=JSON.stringify(exportBundle(),null,2);
 const history=book.history(),current=book.current(),all=[current,...history].filter(Boolean);
 const parent=$('records');parent.replaceChildren();logMsg('');
 if(!all.length)node('p',parent,'暂无对局。导入截图或手动录牌后，记录会显示在这里。','noact');
 all.forEach((m,i)=>gameDetails(parent,m,openId?m.match_id===openId:i===0));
 $('totalGames').textContent='已归档 '+history.length+' 局'+(current?' · 本局 '+current.entries.length+' 手':'');
 $('exportAll').disabled=!all.length;
 $('logIntro').textContent=(temporary?'此浏览器仅临时记录，请及时下载。':'记录保存在当前浏览器。')+'新开一局时自动下载上一局的 JSON 日志。可补填实际出牌和终局比分。';
}
$('saveSample').onclick=async()=>{
 const output=$('sampleStatus');
 try{
  if(!sourceImage)throw Error('请先导入原图');
  const kind=$('sampleKind').value,game=book.current(),annotation=kind==='game'?{state:snapshotState(),scores:rawScores(),uncertain:[...doubts]}:null;
  const raw=sourceImage,observation=original;
  const blob=raw instanceof Blob?raw:await new Promise(resolve=>raw.toBlob(resolve,'image/png'));
  const url=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob)});
  const payload=JSON.stringify({schema:'portau-image-v1',kind,match_id:game?.match_id??null,entry:game?.entries.at(-1)?.index??null,
   image:url,recognized:observation,annotation});
  if(window.portauDesktop){
   const file=await portauDesktop.saveSample(payload);output.textContent=file?'已保存到 '+file:'已取消保存';
  }else{
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([payload],{type:'application/json'}));
   a.download='Portau-sample-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
   output.textContent='已请求浏览器下载，请查看下载记录';
  }
 }catch(err){output.textContent='保存失败：'+err.message}
};
$('importLog').onclick=()=>$('importFile').click();
$('importFile').onchange=async e=>{
 const file=e.target.files[0];e.target.value='';if(!file)return;
 try{const hadActive=!!book.current();const n=book.restore(JSON.parse(await file.text()));if(book.current()&&!hadActive){location.reload();return}renderLogs();logMsg('已导入 '+n+' 局。刷新可继续未结束的对局。')}
 catch(err){logMsg('导入失败：'+err.message,true)}
};
// The desktop shells block external windows. Keep the official address usable.
if(window.portauDesktop){
 const rules=document.querySelector('footer a[target="_blank"]');
 if(rules){
  rules.textContent='复制官方规则链接';
  rules.onclick=async event=>{
   event.preventDefault();
   try{await navigator.clipboard.writeText(rules.href);rules.textContent='已复制规则链接'}
   catch{rules.textContent=rules.href;rules.style.overflowWrap='anywhere'}
  };
 }
}
const compact=$('compact');compact.hidden=!window.portauDesktop;
const opacityControl=$('floatOpacity');
try{
 const saved=Number(localStorage.getItem('portau.float.opacity'));
 if(saved>=35&&saved<=100)opacityControl.value=String(saved);
}catch{}
async function applyFloatOpacity(){
 $('floatPercent').textContent=opacityControl.value+'%';
 try{await window.portauDesktop?.floatOpacity(Number(opacityControl.value)/100);return true}
 catch(err){$('floatStatus').textContent='无法调整透明度，'+err.message;return false}
}
opacityControl.oninput=applyFloatOpacity;
opacityControl.onchange=()=>{
 try{localStorage.setItem('portau.float.opacity',opacityControl.value)}catch{}
};
async function floatMode(flag){
 const back=$('expandPanel');
 if(compact.disabled||back.disabled)return;
 compact.disabled=back.disabled=true;
 try{
  if(flag&&!await applyFloatOpacity())throw Error($('floatStatus').textContent);
  const enabled=await portauDesktop.compact(flag);
  document.body.classList.toggle('compact',enabled);$('floatPanel').hidden=!enabled;
  syncFloat();
 }catch(err){
  if(flag)statusMessage('无法打开悬浮建议，'+err.message,true);
  else $('floatStatus').textContent='无法返回牌桌，'+err.message;
 }finally{compact.disabled=back.disabled=false}
}
function syncFloat(){
 const result=$('result');
 $('floatMove').textContent=result.hidden?'等待稳定画面':result.querySelector('.bigmove,h3')?.textContent||'等待牌桌';
 const label=$('floatSequence');
 label.hidden=result.hidden||!sequence;
 label.textContent=label.hidden?'':sequence.status==='matched'?'公共牌库　'+sequence.preview.slice(0,6).map(previewFace).join('　'):
  (candidates.length?'随机模拟 · ':'')+sequenceMessage[sequence.status];
 $('floatStatus').textContent=result.hidden?$('captureStatus').textContent:
  (result.querySelector('.noact')?.innerText||$('captureStatus').textContent);
}
compact.onclick=()=>floatMode(true);$('expandPanel').onclick=()=>floatMode(false);
const observer=new MutationObserver(()=>{if(!$('floatPanel').hidden)syncFloat()});
for(const id of ['result','captureStatus'])observer.observe($(id),{attributes:true,subtree:true,childList:true,characterData:true});
initJournal();
if(selectedPolicy===sequencePolicy)globalThis.requestIdleCallback?.(()=>portauSequence.prepare());
})();
