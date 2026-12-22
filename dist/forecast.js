/* Portau decision model. A value network estimates the remaining score swing
   immediately after a play, before the refill. The dealer policy sees only visible cards. */
(()=>{
'use strict';
const rules=globalThis.portauRules||(typeof require==='function'&&require('./rules.js'));
const dealerPolicies=(globalThis.portauObservedDealer||(typeof require==='function'&&require('./observed-dealer.js'))).policies;
const FULL=8191,bit=r=>1<<(r-1),rank=p=>32-Math.clz32(p);
const count=new Uint8Array(8192),p7=new Uint16Array(8192),p4=new Uint16Array(8192),p2=new Uint16Array(8192);
for(let b=0;b<=FULL;b++){
 count[b]=count[b>>1]+(b&1);
 for(let p=1;p<=4096;p*=2){
   if(b&p)continue;
   const l=b&(p-1),r=b&~(2*p-1);
   if(!l||!r)p2[b]|=p;
   else if(2*Math.clz32(p)===Math.clz32(l)+Math.clz32(r&-r))p7[b]|=p;
   else p4[b]|=p;
 }
}
const pts=(b,p)=>p7[b]&p?7:p4[b]&p?4:2;
function mask(h){let x=0;for(const r of h)if(r)x|=bit(r);return x}
const wilds=h=>{let n=0;for(const r of h)if(r===0)n++;return n};
function moves(b,w,h){
 const m=mask(h),wild=wilds(h),out=[];
 let u=(m&((FULL^b)|w))|(wild?(FULL^b):0);
 while(u){
  const p=u&-u,r=rank(p);u^=p;
  if(w&p){out.push({rank:r,kind:'steal',points:0});continue}
  if(m&p)out.push({rank:r,kind:'play',points:pts(b,p)});
  if(wild)out.push({rank:r,kind:'wild',points:pts(b,p)});
 }
 return out;
}
function rng(seed){
 let t=seed|0||1573;return ()=>{t^=t<<13;t^=t>>>17;t^=t<<5;return (t>>>0)/4294967296}
}
function shuffle(arr,rand){
 for(let i=arr.length-1;i>0;--i){let j=rand()*(i+1)|0,tmp=arr[i];arr[i]=arr[j];arr[j]=tmp}
 return arr;
}
function pool(s){
 const d=rules.unseen({...s,me:s.me.filter(r=>r!=null),opp:s.opp.filter(r=>r!=null)},s.knownDiscard||[]);
 if(!d)throw Error('Inconsistent visible cards or discards');
 return d;
}
// Unidentified discards must stay out of the live stock, but never vanish
// from the simulation. Pair this same partition across all candidate actions.
function partition(s,unseen,random){
 const cards=shuffle(unseen.slice(),random),n=s.deckCount??cards.length;
 if(!Number.isInteger(n)||n<0||n>cards.length)throw Error('Invalid draw pile size');
 if(n===cards.length)return {state:s,deck:cards};
 const discard=[...(s.knownDiscard||[]),...cards.splice(n)];
 return {state:{...s,knownDiscard:discard},deck:cards};
}
const peak=(b,a)=>p7[b]&a?7:p4[b]&a?4:p2[b]&a?2:0;
const features=new Float32Array(32),z1=new Float32Array(32),z2=new Float32Array(16),z3=new Float32Array(1);
function encode(b,w,m,j,o,k,refill,f){
 const u=FULL^b,us=j?u:m&u,them=k?u:o&u;
 const size=13-count[b],a=p7[b],c=p4[b],d=p2[b];
 f[0]=size;f[1]=size%2;f[2]=peak(b,them);f[3]=count[them&a];f[4]=count[them&c];f[5]=count[them&d];
 f[6]=peak(b,us);f[7]=count[us&a];f[8]=count[us&c];f[9]=count[us&d];
 f[10]=k;f[11]=j;f[12]=count[w&o];f[13]=count[w&m];f[14]=count[o&u];f[15]=count[m&u];f[16]=count[m&o&u];
 f[17]=count[a];f[18]=count[c];f[19]=count[d];f[20]=refill;
 let worst=100,got=0,paid=0,up=0,no=0,seven=0;
 for(let t=them;t;t&=t-1){
  const p=t&-t,next=b|p,now=pts(b,p),response=peak(next,us),diff=response-now;
  if(diff<worst||diff===worst&&paid<now){worst=diff;got=response;paid=now}
  if(!response)no++;
  if(response===7)seven++;
  up=Math.max(up,response);
 }
 f[21]=them?worst:peak(b,us);f[22]=got;f[23]=paid;f[24]=no;f[25]=seven;f[26]=up;
 f[27]=count[w];f[28]=count[them&us&a];f[29]=count[u&(u>>1)];
 f[30]=size===1?1:0;f[31]=size===2?1:0;
 return f;
}
function value(f){
 const model=globalThis.portauWeights,ls=model.layers;
 for(let i=0;i<32;i++)z1[i]=(f[i]-model.mean[i])/model.scale[i];
 for(let l=0;l<3;l++){
   const {weights,bias}=ls[l],out=l===0?features:l===1?z2:z3,n=out.length,src=l===0?z1:l===1?features:z2;
   out.set(bias);
   for(let i=0;i<src.length;i++){
    const x=src[i];if(!x)continue;
    for(let j=0,off=i*n;j<n;j++)out[j]+=x*weights[off+j];
   }
   if(l<2)for(let j=0;j<n;j++)if(out[j]<0)out[j]=0;
 }
 return z3[0];
}
function estimate(b,w,m,j,o,k,p,kind,mode,save){
 const after=b|p;if(after===FULL)return 0;
 const a=kind==='steal'?w^p:kind==='wild'?w|p:w,ours=kind==='wild'?m:m&~p;
 const nw=j+(kind==='steal'?1:kind==='wild'?-1:0);
 const f=encode(after,a,ours,nw,o,k,kind==='steal'?0:1,save||features);
 if(f[0]===1&&f[2]>0)return -f[2];
 if(mode===2&&globalThis.portauWeights)return value(f);
 const delta=f[21]*.60-.37*f[2]+.12*f[6];
 return delta+.33*(f[15]-f[14])+.9*(nw-k)+.11*(f[13]-f[12])-.22*(kind==='wild');
}
function pick(b,w,h,v,mode){
 const m=mask(h),j=wilds(h),o=mask(v),k=wilds(v),u=FULL^b;
 let a=m&(u|w),c=j?u:0,high=-Infinity,r=0,style='',score=0;
 if(!(a|c))return null;
 if((u&(u-1))===0&&(u&(a|c)))return {rank:rank(u),kind:a&u?'play':'wild',points:pts(b,u)};
 while(a||c){
  const p=a?a&-a:c&-c,kind=a?(w&p?'steal':'play'):'wild';
  if(a)a^=p;else c^=p;
  const now=kind==='steal'?0:pts(b,p);
  let q=now+estimate(b,w,m,j,o,k,p,kind,mode);
  if(q>high){high=q;r=rank(p);score=now;style=kind}
 }
 return {rank:r,kind:style,points:score};
}
const placeable=(b,h)=>wilds(h)||mask(h)&~b;
// Slot identity matters when the same rank appears twice. A blocked card can
// still be played, including to retrieve a joker. Do not infer discardability
// from rank, occupancy, or the player's score.
function tradeCandidates(s){
 return s.me.flatMap((r,i)=>Number.isInteger(r)?[i]:[]);
}
// Enumerate all instance mappings compatible with the observed score cost.
// A new rank is certain only when no surviving old instance could occupy it.
function mappedSlots(prev,state,scores,carry){
 if(!prev?.state||!prev.scores)return [];
 const old=prev.state;
 const equalBag=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
 if(!equalBag(old.board,state.board)||!equalBag(old.opp,state.opp)||!equalBag(old.jokers,state.jokers)||
    prev.scores.dealer!==scores.dealer||![prev.scores.player,scores.player].every(Number.isInteger))return [];
 const cost=prev.scores.player-scores.player,held=new Set(prev.fresh_slots||[]);
 if(cost<0||cost>old.me.length||old.me.length!==state.me.length)return [];
 const possibleOld=new Set(),neverConfirmed=new Set();
 let mappings=0;
 function visit(i,used,fresh,oldSlots,confirmed){
  if(fresh>cost)return;
  if(i===state.me.length){
   if(fresh!==cost)return;
   // Previously locked cards cannot have been traded away.
   for(const j of held)if(!(used&(1<<j)))return;
   for(let k=0;k<state.me.length;k++)if(!confirmed.includes(k))neverConfirmed.add(k);
   mappings++;oldSlots.forEach(k=>possibleOld.add(k));return;
  }
  visit(i+1,used,fresh+1,oldSlots,confirmed);
  for(let j=0;j<old.me.length;j++){
   if((used&(1<<j))||old.me[j]!==state.me[i])continue;
   if(cost&&prev.actual_action?.kind==='trade'&&prev.actual_action.slot===j)continue;
   visit(i+1,used|(1<<j),fresh,held.has(j)?oldSlots:[...oldSlots,i],prev.trade_slots?.includes(j)&&!held.has(j)?[...confirmed,i]:confirmed);
  }
 }
 visit(0,0,0,[],[]);
 if(carry&&(!cost||prev.actual_action?.kind!=='trade'))return [];
 return mappings?state.me.flatMap((_,i)=>(carry?neverConfirmed:possibleOld).has(i)?[]:[i]):[];
}
const freshSlots=(prev,state,scores)=>mappedSlots(prev,state,scores,false);
const confirmedSlots=(prev,state,scores)=>mappedSlots(prev,state,scores,true);
// A paid redraw forms a separated right-hand group in client screenshots.
function handSplit(boxes){
 if(boxes?.length!==4)return null;
 const spacing=boxes.slice(1).map((b,i)=>(b[0]-boxes[i][0])/((b[2]+boxes[i][2])/2));
 const sorted=[...spacing].sort((a,b)=>a-b);
 if(sorted[0]<.78||sorted[2]<1.32||sorted[2]<sorted[1]*1.30)return null;
 return spacing.indexOf(sorted[2])+1;
}
function exchangeState(prev,state,scores,split,actor){
 const slots=tradeCandidates(state);
 const fallback={fresh:freshSlots(prev,state,scores),eligible:confirmedSlots(prev,state,scores)};
 if(slots.length!==4)return fallback;
 if(![scores.player,scores.dealer].every(Number.isInteger))return split!=null?{fresh:slots.slice(split),eligible:[]}:fallback;
 const bag=a=>JSON.stringify([...a].sort((a,b)=>a-b));
 const prior=prev?.state,ps=prev?.scores;
 if(!prior||![ps?.player,ps?.dealer].every(Number.isInteger))return split!=null?{fresh:slots.slice(split),eligible:[]}:fallback;
 const cost=ps.player-scores.player;
 const same=bag(prior.board)===bag(state.board)&&bag(prior.jokers)===bag(state.jokers)&&
   bag(prior.opp)===bag(state.opp)&&ps.dealer===scores.dealer;
 if(split!==null&&same&&cost>=0&&cost<=4-split){
   // Validate that the old prefix survived. An ambiguous or missing transition
   // may lock the visible suffix but must not promote the prefix to eligible.
   const remaining=[...prior.me];
   const survived=state.me.slice(0,split).every(r=>{
    const at=remaining.indexOf(r);if(at<0)return false;remaining.splice(at,1);return true;
   });
   const priorFresh=prev.fresh_slots||[];
   const verified=cost>0&&cost+priorFresh.length===4-split||
     cost===0&&priorFresh.length===4-split&&bag(prior.me)===bag(state.me);
   return {fresh:slots.slice(split),eligible:verified&&survived?slots.slice(0,split):fallback.eligible.filter(i=>i<split)};
 }
 if(split!=null)return {fresh:slots.slice(split),eligible:[]};
 // A dealer redraw ends the turn without adding a tile.
 if(actor==='me'&&prev.actor==='opp'&&cost===0&&bag(prior.me)===bag(state.me)&&
    bag(prior.board)===bag(state.board)&&bag(prior.jokers)===bag(state.jokers)&&
    prior.opp.length===4&&prior.opp.every(r=>r&&prior.board.includes(r)&&!prior.jokers.includes(r))&&
    state.opp.length===4&&state.opp.every(Number.isInteger)&&ps.dealer>=scores.dealer&&ps.dealer-scores.dealer<=4)
   return {fresh:[],eligible:slots};
 if(same&&cost===0&&JSON.stringify(prior.me)===JSON.stringify(state.me))
   return {fresh:prev.fresh_slots||[],eligible:prev.trade_slots||[]};
 // Dealer scored by filling a slot: their turn ended. A new player turn
 // starts with four exchangeable cards, including the previous turn's draws.
 if(state.board.length>prior.board.length&&scores.dealer>ps.dealer&&scores.player>=ps.player&&
    prior.board.every(r=>state.board.includes(r))&&state.board.length-prior.board.length<=2)
   return {fresh:[],eligible:slots};
 return fallback;
}
globalThis.portauTrades={tradeCandidates,freshSlots,confirmedSlots,exchangeState,handSplit};
function run(s,deck,first,playerMode,rand,dealerPolicy,allowPlayerTrades=true){
 const g=rules.start(s,deck,rand);
 for(let step=0;g.board.length<13;step++){
  if(step>=200||(!g.deck.length&&!g.rules.recycle&&g.hands.every(h=>!moves(mask(g.board),mask(g.jokers),h).length)))return null;
  const t=g.seat,h=g.hands[t],v=g.hands[1-t],b=mask(g.board),w=mask(g.jokers);
  let a=first;first=null;
  if(!a&&t===1){
   a=dealerPolicy(rules.observe(g),rand,g.trades);
  }else if(!a){
   a=pick(b,w,h,v,playerMode);
   // In the last gap, redraw yields a known finish. Try an eligible
   // original card while paying can still produce a win or a tie.
   const gap=FULL^b,one=count[gap]===1;
   if(one&&allowPlayerTrades&&!placeable(b,h)&&placeable(b,v)&&g.eligible.length&&g.scores[t]>0&&
      g.scores[t]<=g.scores[1-t]+pts(b,gap)&&g.scores[t]-1+pts(b,gap)>=g.scores[1-t]&&
      (deck.length||g.rules.recycle)){
    const slot=g.eligible.find(i=>!g.jokers.includes(h[i]))??g.eligible[0];
    a={kind:'trade',slot,rank:h[slot],points:-1};
   }
   a??={kind:'pass'};
  }
  rules.apply(g,a);
 }
 return g.scores;
}
// A win pays +10000, a draw 0 and a loss -10000, regardless of margin.
const expectedReward=a=>10000*(a.win-a.loss);
function compareOutcomes(a,b){
 const diff=expectedReward(b)-expectedReward(a);
 if(Math.abs(diff)>1e-6)return diff;
 if(Math.abs(a.loss-b.loss)>1e-10)return a.loss-b.loss;
 // Prefer a known finish over an equally rated continuation.
 return Number(!!b.exact)-Number(!!a.exact);
}
function forecastPortau(s,opts={}){
 const b=mask(s.board),w=mask(s.jokers),n=13-count[b],trials=opts.samples||128;
 const model=globalThis.portauWeights;
 const trained=opts.model!==false&&model&&(!model.format||model.format==='margin32-v1'&&model.rules_version===rules.profile(s.rules).id);
 if(trained&&(model.mean?.length!==32||model.scale?.length!==32||model.layers?.length!==3||
   model.layers.some((l,i)=>l.weights?.length!==[1024,512,16][i]||l.bias?.length!==[32,16,1][i])))throw Error('Incompatible margin32 weights');
 if(!n)return [];
 const other=mask(s.opp),oj=wilds(s.opp);
 const roots=rules.legal(s);
 // Only identical non-exchange placements have equivalent continuations here.
 const seen=new Set();
 for(let i=0;i<roots.length;){
  const a=roots[i],key=a.kind+':'+a.rank;
  if(a.kind!=='trade'&&seen.has(key))roots.splice(i,1);
  else{seen.add(key);i++}
 }
 const d=pool(s),seed=(b*65537+mask(s.me)*19+other*991+w*17+117)|0;
 const j=wilds(s.me);
 for(const a of roots){
  a.win=a.draw=a.loss=a.delta=0;a.samples=trials;
  a.ml=a.rank&&a.kind!=='trade'?a.points+estimate(b,w,mask(s.me),j,other,oj,bit(a.rank),a.kind,trained?2:1):null;
 }
 const r=rng(seed);
 for(let i=0;i<trials;i++){
  const {state,deck}=partition(s,d,r),x=r()*4294967296|0;
  const dealerPolicy=dealerPolicies[i%dealerPolicies.length];
  for(const a of roots){
   const result=run(state,deck.slice(),a,trained?2:1,rng(x),dealerPolicy,s.canTrade!==false);
   if(!result){a.unresolved=(a.unresolved||0)+1;continue}
   const [mine,theirs]=result;
   a.win+=+(mine>theirs);a.draw+=+(mine===theirs);a.loss+=+(mine<theirs);a.delta+=mine-theirs-(s.mine-s.theirs);
  }
 }
 for(const a of roots){
   for(const key of ['win','loss','draw','delta'])a[key]/=trials;
   if(n===1&&(a.kind==='play'||a.kind==='wild')){
    a.exact=true;a.line=[{kind:a.kind,rank:a.rank,points:a.points}];a.end=[s.mine+a.points,s.theirs];
   }
 }
 return roots.sort(compareOutcomes);
}
globalThis.forecastPortau=forecastPortau;
const api={rng,pool,partition,run,forecastPortau,expectedReward,compareOutcomes};
globalThis.portauForecast=api;
if(typeof module!=='undefined')module.exports=api;
})();
