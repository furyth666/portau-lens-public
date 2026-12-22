/* Forecast conditional on the observed opening and subsequent draws. Plan
   paid exchanges up to the end of this turn. Never hand a dealer the deck. */
(()=>{
'use strict';
const R=globalThis.portauRules||(typeof require==='function'&&require('./rules.js'));
const F=globalThis.portauForecast||(typeof require==='function'&&require('./forecast.js'));
const D=globalThis.portauObservedDealer||(typeof require==='function'&&require('./observed-dealer.js'));
const id='sequence-dealer-v1';
const empty=()=>({win:0,draw:0,loss:0,delta:0,samples:0});
const compare=F.compareOutcomes;
function add(out,x,p){
 for(const k of ['win','draw','loss','delta'])out[k]+=x[k]*p;
 out.samples+=x.samples;
}
// Near the end, enumerate responses under each dealer profile instead of
// sampling coins. A profile remains hidden. Its probability is updated only
// when a visible move would distinguish it. A divergent draw, reshuffle or
// excessive tree discards the whole search and uses weighted rollouts.
function endgame(s,rows,limit){
 const prefix=rows[0].draws.slice(),memo=new Map(),stop=Symbol('limit');
 const divergence=prefix.findIndex((r,i)=>rows.some(row=>row.draws[i]!==r));
 if(divergence>=0)prefix.length=divergence;
 const margin=s.mine-s.theirs;
 const mask=h=>h.reduce((m,r)=>m|1<<r,0);
 function after(g,a,weights){
  const last=g.board.length===12&&(a.kind==='play'||a.kind==='wild');
  const needed=last||a.kind==='steal'?0:a.kind==='pass'?4:1;
  if(g.deck.length<needed)throw stop;
  const next={...g,board:g.board.slice(),jokers:g.jokers.slice(),hands:g.hands.map(h=>h.slice()),
   scores:g.scores.slice(),deck:g.deck.slice(),discard:[]};
  R.apply(next,a);
  if(last){
   const d=next.scores[0]-next.scores[1];
   return {win:+(d>0),draw:+(d===0),loss:+(d<0),delta:d-margin,samples:0};
  }
  return visit(next,weights);
 }
 function visit(g,weights,root=false){
  const k=[g.seat,g.trades,mask(g.eligible),mask(g.board),mask(g.jokers),g.deck.length,
   ...g.scores,...g.hands[0],...g.hands[1],...weights].join('.');
  if(memo.has(k))return memo.get(k);
  if(--limit<0)throw stop;
  const visible=R.observe(g);
  let value;
  if(g.seat===1){
   const {best,discard}=D.choices(visible);
   const p=D.profiles.map(profile=>discard?D.probability(best,g.trades,profile):0);
   value=empty();
   for(const action of [best,discard]){
    if(!action)continue;
    const mass=weights.map((w,i)=>w*(action===best?1-p[i]:p[i]));
    const chance=mass.reduce((a,b)=>a+b,0);
    if(chance)add(value,after(g,action,mass.map(v=>v/chance)),chance);
   }
  }else{
   if(s.canTrade===false)visible.canTrade=false;
   const legal=R.legal(visible);
   if(!root&&g.board.length===12){
    const close=legal.find(a=>(a.kind==='play'||a.kind==='wild')&&visible.mine+a.points>visible.theirs);
    if(close){
     const result={...close,...after(g,close,weights)};
     memo.set(k,result);return result;
    }
   }
   const seen=new Set(),actions=[];
   for(const a of legal){
    const tag=a.kind+a.rank;
    if(a.kind!=='trade'&&seen.has(tag))continue;
    seen.add(tag);
    const child=after(g,a,weights),score=empty();
    add(score,child,1);
    if(root&&a.kind==='trade')score.follow=[{draw:g.deck.at(-1),probability:1,kind:child.kind,rank:child.rank,slot:child.slot}];
    if(root&&g.board.length===12&&(a.kind==='play'||a.kind==='wild'))
     Object.assign(score,{exact:true,end:[s.mine+a.points,s.theirs],line:[{kind:a.kind,rank:a.rank,points:a.points}]});
    actions.push({...a,...score,enumerated:true});
   }
   actions.sort(compare);
   if(root)return actions;
   value=actions[0];
  }
  memo.set(k,value);
  return value;
 }
 try{return visit(R.start(s,prefix.reverse(),null),D.profiles.map(()=>1/D.profiles.length),true)}
 catch(error){if(error!==stop)throw error;return null}
}
function forecast(s,info,{rounds=6,endgameLimit=2400}={}){
 if(!Number.isInteger(rounds)||rounds<1||!Number.isInteger(endgameLimit)||endgameLimit<0)throw Error('Invalid rollout or endgame budget');
 if(info?.status!=='matched'||!info.playerTurn||!info.candidates?.length||s.board.length>=13||
    R.profile(s.rules)!==R.client)return null;
 const rows=info.candidates.map(({draws,weight},i)=>({draws,weight,i,discard:R.unseen(s,draws)}));
 if(rows.some(r=>!r.discard||r.draws.length!==47-info.offset||!r.draws.length||!(r.weight>0)))return null;
 const options={...s,tradeSlots:(s.tradeSlots||[]).filter(i=>i<info.eligible&&!s.freshSlots?.includes(i)),freshSlots:[]};
 if(s.board.length>=10&&endgameLimit){
  const actions=endgame(options,rows,endgameLimit);
  if(actions)return actions;
 }
 const margin=s.mine-s.theirs,cache=new Map();
 const model=globalThis.portauWeights;
 const mode=model&&(!model.format||model.format==='margin32-v1'&&model.rules_version===R.client.id)?2:1;
 // Use the same dealer coins for competing actions. The no-paid scenario
 // is deterministic until the initial stock runs out. Profiles have equal
 // weight regardless of the number of trials and the number of seed matches.
 const coins=F.rng(0x41b35^s.board.reduce((m,r)=>m|1<<r,0));
 const scenarios=D.policies.flatMap((dealer,i)=>{
  const n=i===0&&rows[0].draws.length>=24?1:rounds;
  return Array.from({length:n},()=>({dealer,seed:coins()*4294967296|0,weight:1/(n*D.policies.length)}));
 });
 function finish(state,group,a,total){
  const out=empty();
  if(state.board.length===12&&(a.kind==='play'||a.kind==='wild')){
   const end=[state.mine+a.points,state.theirs],d=end[0]-end[1];
   return {...out,win:+(d>0),draw:+(d===0),loss:+(d<0),delta:d-margin,
    exact:true,end,line:[{kind:a.kind,rank:a.rank,points:a.points}]};
  }
  for(const row of group){
   const deck=row.draws.slice().reverse(),start={...state,knownDiscard:row.discard};
   for(const {dealer,seed,weight} of scenarios){
    const result=F.run(start,deck.slice(),a,mode,F.rng(seed),dealer,s.canTrade!==false);
    if(!result)return null;
    const d=result[0]-result[1],p=weight*row.weight/total;
    out.win+=p*+(d>0);out.draw+=p*+(d===0);out.loss+=p*+(d<0);
    out.delta+=p*(d-margin);out.samples++;
   }
  }
  return out;
 }
 function plan(state,group){
  // The order of removing a subset of original cards doesn't change the
  // surviving hand or the observed draw prefix. Reuse that subtree.
  const k=[group.map(x=>x.i).join(','),state.me.join(','),state.mine,state.tradeSlots.join(',')].join('|');
  if(cache.has(k))return cache.get(k);
  const seen=new Set(),actions=[],total=group.reduce((n,r)=>n+r.weight,0);
  for(const a of R.legal(state)){
   if(a.kind!=='trade'){
    const key=a.kind+a.rank;
    if(seen.has(key))continue;
    seen.add(key);
    const score=finish(state,group,a,total);
    if(!score)return null;
    actions.push({...a,...score});
    continue;
   }
   if(!group[0].draws.length)continue;
   // The next choice can depend on the rank just revealed. It cannot
   // depend on which of two still indistinguishable decks is the true one.
   const branches=new Map();
   for(const row of group){
    const draw=row.draws[0];
    if(!branches.has(draw))branches.set(draw,[]);
    branches.get(draw).push({...row,draws:row.draws.slice(1),discard:[...row.discard,a.rank]});
   }
   const score=empty(),follow=[];
   for(const [draw,next] of branches){
    const g=R.start(state,[draw],null);
    R.apply(g,a);
    const after=R.observe(g);
    after.deckCount=next[0].draws.length;
    const best=plan(after,next)?.[0];
    if(!best)return null;
    const p=next.reduce((n,r)=>n+r.weight,0)/total;
    add(score,best,p);
    follow.push({draw,probability:p,kind:best.kind,rank:best.rank,slot:best.slot});
   }
   actions.push({...a,...score,follow});
  }
  cache.set(k,actions.sort(compare));
  return actions;
 }
 return plan(options,rows);
}
const api={id,forecast};
globalThis.portauSequencePolicy=api;
if(typeof module!=='undefined')module.exports=api;
})();
