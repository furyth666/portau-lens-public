'use strict';
const assert=require('node:assert/strict');
const S=require('../dist/sequence.js'),P=require('../dist/sequence-policy.js');
const R=require('../dist/rules.js'),F=require('../dist/forecast.js'),D=require('../dist/observed-dealer.js');
const {deal,screen}=require('./deal.cjs');
require('../dist/model.js');
const row=g=>screen(g,0);
const input=g=>{
 const s=R.observe(g);delete s.deckCount;delete s.knownDiscard;
 return s;
};
const contains=(g,result)=>{
 assert.equal(result.status,'matched');
 assert.equal(result.offset,47-g.deck.length);
 assert(result.candidates.some(c=>c.draws.length===g.deck.length&&c.draws.every((r,i)=>r===g.deck.at(-i-1))));
};
const act=(g,kind,rank,slot)=>{
 const a=R.legal(R.observe(g)).find(a=>a.kind===kind&&(rank===undefined||a.rank===rank)&&(slot===undefined||a.slot===slot));
 assert(a,kind+' '+rank+' '+slot);R.apply(g,a);
};
// The referee performs all 56 swaps directly, including a seed that goes
// to zero and deals with one or more skipped jokers ahead of the starter.
for(const seed of [0,1,7,9,86,129,240,999999,...Array.from({length:2048},(_,i)=>(i*17231)%1000000)]){
 const g=deal(seed),r=S.infer([row(g)]);
 contains(g,r);
 assert.deepEqual(r.candidates,S.lookup(g.board[0],g.hands[1],g.hands[0]));
}
assert.equal(S.infer([row(deal(7))]).preview[0].rank,0);
assert.deepEqual(S.infer([row(deal(129))]).candidates.map(c=>c.weight),[8,2,1]);
{
 const g=deal(357392),start=row(g),tracker=S.createTracker();
 const prior=tracker.observe(start);
 assert.equal(prior.preview[0].probability,293/294);
 assert.equal(prior.preview[0].rank,0);
 assert.equal(g.deck.at(-1),5); // The less frequent candidate actually occurred.
 assert.deepEqual(tracker.observe({...start,recommendation:{kind:'play',rank:4},actor:'opp'}),prior);
 prior.candidates[0].draws[0]=13;
 assert.equal(S.infer([start]).candidates[0].draws[0],0);
 act(g,'play',2);
 const later=row(g),wrong=structuredClone(later);
 wrong.state.me[3]=8;
 assert.equal(tracker.observe(wrong).status,'conflict');
 assert.equal(tracker.observe({...later,uncertain:['me3']}).status,'incomplete');
 const now=tracker.observe(later);
 contains(g,now);assert.equal(now.candidates.length,1);assert.equal(now.total,1);
 assert.equal(now.playerTurn,false);
 assert.deepEqual(now,S.infer([start,wrong,later]));
 contains(g,S.infer([later]));
 act(g,'play',5);
 contains(g,S.infer([row(g)]));
 assert.equal(S.infer([row(g)]).origin,2);
 const second=row(g);
 assert.deepEqual(tracker.observe(second),S.infer([start,second]));
 act(g,'trade',4);act(g,'trade',6);
 const traded=tracker.observe(row(g));contains(g,traded);assert.equal(traded.eligible,2);
 assert.equal(traded.offset,4);
 const bad=row(g);bad.state.board.pop();
 assert.equal(tracker.observe(bad).status,'conflict');
 act(g,'play',11);contains(g,tracker.observe(row(g)));
}
{
 const g=deal(1),start=row(g);
 act(g,'wild',11);
 const wild=row(g);contains(g,S.infer([wild]));
 act(g,'steal',11);
 const after=S.infer([start,wild,row(g)]);
 contains(g,after);assert.equal(after.offset,1);assert.equal(after.playerTurn,true);
 assert.deepEqual(after,S.infer([start,row(g)]));
 assert.equal(S.infer([start,{...row(g),uncertain:['b11']}]).status,'incomplete');
 assert.equal(S.infer([start,{...row(g),scores:{player:null,dealer:0}}]).status,'incomplete');
 assert.equal(S.infer([start,{...row(g),scores:{player:99,dealer:0}}]).status,'conflict');
 const other=deal(86);
 assert.deepEqual(S.infer([start,row(g),row(other)]),S.infer([row(other)]));
 const bad=row(other);bad.state.me=[1,2,3,4];bad.state.opp=[5,6,7,8];
 assert.equal(S.infer([start,bad]).status,'unmatched');
 assert.equal(S.infer([start,{state:{...start.state,me:[0,0,0,0],opp:[0,1,2,3]},scores:start.scores}]).status,'incomplete');
}
// A blocked dealer may exchange zero to four cards before redrawing.
{
 const counts=D.policies.map(policy=>{
  const g=R.start({me:[1,2,3,4],opp:[5,6,7,8],board:[1,2,3,4],jokers:[],mine:10,theirs:10,
   tradeSlots:[0,1,2,3]},[0,0,0,0,4,3,2,1],null);
  while(g.seat===0)R.apply(g,policy(R.observe(g),()=>0,g.trades));
  assert.deepEqual(g.hands[0],[1,2,3,4,0,0,0,0].slice(10-g.scores[0],14-g.scores[0]));
  return 10-g.scores[0];
 });
 assert.deepEqual(counts.sort(),[0,1,2,3,4]);
}
// All dealer profiles and both starting seats. Repeated observations and
// skipping a transition must not consume a spurious card or lose a swap.
let passes=0,trades=0,retrievals=0,skipped=0;
for(let seed=101;seed<181;seed++){
 const g=deal(seed),rand=F.rng(seed*19043);
 const t=seed%2,tracker=S.createTracker(),sparse=S.createTracker();
 let prev=tracker.observe(screen(g,t));
 sparse.observe(screen(g,t));
 for(let i=0;i<120&&g.board.length<13;i++){
  const a=D.policies[seed%D.policies.length](R.observe(g),rand,g.trades);
  const consumed=a.kind==='pass'?4:a.kind==='steal'?0:1;
  passes+=+(a.kind==='pass');trades+=+(a.kind==='trade');retrievals+=+(a.kind==='steal');
  R.apply(g,a);
  const next=tracker.observe(screen(g,t));
  if(g.board.length===13){assert.equal(next.status,'finished');break}
  if(g.deck.length===0){assert.equal(next.status,'exhausted');break}
  contains(g,next);assert.equal(next.offset,prev.offset+consumed);
  assert.equal(next.playerTurn,g.seat===t);
  if(next.playerTurn)assert.equal(next.eligible,g.eligible.length);
  assert.deepEqual(tracker.observe(screen(g,t)),next);
  if(i%2){contains(g,sparse.observe(screen(g,t)));skipped++}
  prev=next;
 }
}
assert(passes>20&&trades>50&&retrievals>10&&skipped>300);
{
 // Only the player's turn is captured. The last two gaps each hide four
 // dealer exchanges, followed by a placement and a full redraw respectively.
 const g=deal(6294),tracker=S.createTracker();
 tracker.observe(row(g));
 for(const gap of [
  [['play',5],['play',7]],[['wild',6],['play',9]],[['play',8],['play',13]],
  [['trade',3]],[['play',12],['play',4]],
  [['play',11],['trade',12],['trade',8],['trade',13],['trade',9],['play',3]],
  [['play',1],['trade',9],['trade',13],['trade',10],['trade',4],['pass']]
 ]){
  for(const a of gap)act(g,...a);
  contains(g,tracker.observe(row(g)));
 }
 assert.equal(g.deck.length,23);
}
console.log('PASS seeded openings, low-weight correction, early reconstruction and cursor replay',{passes,trades,retrievals,skipped});

function checkActions(s,info){
 const copy=structuredClone({s,info});
 const actions=P.forecast(s,info);
 assert(actions.length);
 assert.deepEqual({s,info},copy);
 const legal=R.legal(s);
 for(const a of actions){
  assert(legal.some(x=>x.kind===a.kind&&x.rank===a.rank&&x.slot===a.slot));
  assert(Math.abs(a.win+a.draw+a.loss-1)<1e-9);
  assert(Number.isFinite(a.delta));
 }
 return actions;
}
{
 const g=deal(240),s=input(g),info=S.infer([row(g)]);
 const actions=checkActions(s,info);
 const single=info.candidates.map(c=>P.forecast(s,{...info,candidates:[c]}));
 for(const a of actions){
  const parts=single.map(x=>x.find(v=>v.kind===a.kind&&v.rank===a.rank));
  for(const k of ['win','draw','loss','delta'])
   assert(Math.abs(a[k]-(parts[0][k]*293+parts[1][k])/294)<1e-9);
 }
 assert.equal(P.forecast(s,{status:'missing'}),null);
 assert.equal(P.forecast(s,{...info,playerTurn:false}),null);
 assert.equal(P.forecast({...s,rules:R.web.id},info),null);
 assert.equal(P.forecast({...s,me:[13,13,13,13]},info),null);
 assert.equal(P.forecast(s,{...info,offset:2}),null);
}
{
 // An eligible paid redraw followed by a second redraw is the only win.
 // Newly acquired cards are playable but may never be traded a second time.
 const s={board:[1,2,3,4,5,6,7,8,9,10,12,13],jokers:[],mine:20,theirs:24,
  me:[2,3,4,5],opp:[11,1,6,8],tradeSlots:[0,1,2,3],canTrade:true,freshSlots:[2,3]};
 const draws=[7,11,12,3,2,0,6,9,10,3];
 const info={status:'matched',playerTurn:true,eligible:4,offset:47-draws.length,candidates:[{draws,weight:1}]};
 const actions=checkActions(s,info);
 assert.equal(actions[0].kind,'trade');assert.equal(actions[0].follow[0].kind,'trade');
 assert.equal(actions[0].follow[0].draw,7);
 assert(Math.abs(actions[0].win-1)<1e-9);assert(Math.abs(actions[0].delta-5)<1e-9);
 assert.deepEqual(actions.filter(a=>a.kind==='trade').map(a=>a.slot),[0,1]);
 assert.equal(actions.find(a=>a.kind==='pass').win,0);
 assert.deepEqual(checkActions({...s,canTrade:false},info).map(a=>a.kind),['pass']);
 assert.equal(checkActions(s,{...info,eligible:1}).filter(a=>a.kind==='trade').length,1);
 const ready=checkActions({...s,me:[11,2,3,4]},info)[0];
 assert(ready.exact);assert.deepEqual(ready.end,[27,24]);
 // Two hidden continuations have different optimal second actions. They
 // are only separated if the first draw reveals which deck is in use.
 const branch=checkActions(s,{...info,candidates:[{draws,weight:3},{draws:[11,7,...draws.slice(2)],weight:1}]})[0];
 assert.deepEqual(branch.follow.map(x=>[x.draw,x.kind,x.probability]),[[7,'trade',.75],[11,'play',.25]]);
 assert(Math.abs(branch.delta-5.25)<1e-9);
}
{
 // The only winning path after reclaiming the joker requires the dealer
 // to trade away all four cards, including the K. Only the frequent
 // profile permits that event and its conditional chance is 0.6^4.
 const s={board:[1,2,3,4,5,6,7,8,9,10,11,12],jokers:[2],me:[3,2,10,0],opp:[13,1,3,2],
  mine:26,theirs:31,tradeSlots:[],canTrade:false};
 const draws=[1,6,8,12,6,10,2,9,9,12,1,13,9,6,11];
 const info={status:'matched',playerTurn:true,eligible:0,offset:47-draws.length,candidates:[{draws,weight:1}]};
 const best=checkActions(s,info)[0];
 assert(best.enumerated);assert.equal(best.kind,'steal');
 assert(Math.abs(best.win-.6**4/D.profiles.length)<1e-10);
 // Two points behind, filling K guarantees a draw. Retrieving the joker
 // still offers a small chance to win but has negative expected reward.
 const [close,gamble]=checkActions({...s,mine:29},info);
 assert(close.enumerated&&close.exact&&close.kind==='wild'&&close.draw===1);
 assert(gamble.kind==='steal'&&gamble.win>0&&gamble.loss>gamble.win);
 assert.deepEqual(P.forecast(s,info,{endgameLimit:1}),P.forecast(s,info,{endgameLimit:0}));
 assert.throws(()=>P.forecast(s,info,{rounds:0}));
 const divergent={...info,candidates:[...info.candidates,{draws:[6,1,...draws.slice(2)],weight:3}]};
 assert.deepEqual(P.forecast(s,divergent),P.forecast(s,divergent,{endgameLimit:0}));
}
console.log('PASS weighted continuations, eligibility, multiple exchanges, shared prefixes and endgame branches');
