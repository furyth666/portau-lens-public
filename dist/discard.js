/* Visible-card bookkeeping. No decisions, log annotations or predicted
   exchanges are evidence of a discard. Replaying edits is deterministic. */
(()=>{
'use strict';
const R=globalThis.portauRules||(typeof require==='function'&&require('./rules.js'));
const S=globalThis.portauSequence||(typeof require==='function'&&require('./sequence.js'));
const same=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
const subset=(a,b)=>a.every(r=>b.includes(r));
const state=f=>({board:f.board,jokers:f.jokers,me:f.hands[0],opp:f.hands[1]});
const opening=f=>f.board.length===1&&!f.jokers.length&&f.scores.every(n=>!n);
const sorted=h=>h.slice().sort((a,b)=>a-b);
// An open rank (including one under a joker) could never have been
// discarded in a forced redraw. Neither could a wild card. Every one
// missing from today's hands and board must be in the live stock or have
// cost a point. Bound total payments by the maximum possible score on
// this board, allowing any starter and placement order.
const gainCache=new Uint8Array(8192);
function maxGain(board){
 if(board.length<2)return 0;
 const key=board.reduce((m,r)=>m|1<<(r-1),0);
 if(gainCache[key])return gainCache[key];
 let best=0;
 for(const r of board){
  const prior=board.filter(x=>x!==r);
  best=Math.max(best,maxGain(prior)+R.points(prior,r));
 }
 return gainCache[key]=best;
}
function minimumStock(f){
 const live=r=>!f.board.includes(r)||f.jokers.includes(r);
 const unseen=4*(14-f.board.length+f.jokers.length)-f.jokers.length-
  f.hands[0].filter(live).length-f.hands[1].filter(live).length;
 const paid=Math.max(0,maxGain(f.board)-f.scores[0]-f.scores[1]);
 return Math.max(0,unseen-paid);
}
// Multiset subtraction, clipping negative multiplicities at zero.
function minus(h,remove){
 const left=h.slice();
 for(const r of remove){
  const i=left.indexOf(r);
  if(i>=0)left.splice(i,1);
 }
 return left;
}
function snapshot(f,known,count,source,recycled=false){
 const rest=R.unseen(state(f),known);
 if(!rest||count!==null&&(known.length>count||count>48-f.board.length))
  return snapshot(f,[],null,'unknown',recycled);
 return {known:sorted(known),count,deckCount:count===null?null:48-f.board.length-count,
  complete:count===known.length,source,recycled};
}
// The same unseen card may occur several times. For multiple viable
// continuations only the minimum per-rank multiplicity is guaranteed.
function fromStock(f,rows){
 let known=null,count=null;
 for(const {draws} of rows){
  const pile=R.unseen(state(f),draws);
  if(!pile||count!==null&&count!==pile.length)return null;
  count=pile.length;
  known=known===null?pile:minus(known,minus(known,pile));
 }
 return known&&snapshot(f,known,count,'sequence');
}
// A verified single action (or several original-card exchanges) preserves
// the order of surviving cards. A replacement can have the same rank.
function transition(a,b){
 const added=b.board.filter(r=>!a.board.includes(r));
 const taken=a.jokers.filter(r=>!b.jokers.includes(r));
 if(!subset(a.board,b.board)||added.length+taken.length>1||
    b.jokers.some(r=>!a.jokers.includes(r)&&!added.includes(r)))return null;
 for(const t of [0,1]){
  if(!same(a.hands[1-t],b.hands[1-t])||a.scores[1-t]!==b.scores[1-t])continue;
  const h=a.hands[t],next=b.hands[t],paid=a.scores[t]-b.scores[t];
  if(added.length||taken.length){
   const r=added[0]||taken[0],card=b.jokers.includes(r)?0:r;
   if(added.length?paid!==-R.points(a.board,r):paid!==0||next[3]!==0)continue;
   if(h.some((x,i)=>x===card&&same(h.filter((_,j)=>j!==i),next.slice(0,3))))
    return {seat:t,draws:added.length,discard:[],cost:0};
  }else if(paid>0&&paid<=4){
   let n=0;
   const discard=[];
   for(const r of h){
    if(n<4-paid&&next[n]===r)n++;
    else discard.push(r);
   }
   if(n===4-paid)return {seat:t,draws:paid,discard,cost:paid};
  }else if(!paid&&!same(h,next)&&h.every(r=>a.board.includes(r)&&!a.jokers.includes(r))){
   return {seat:t,draws:4,discard:h.slice(),cost:0};
  }
 }
 return null;
}
function createTracker({ordered=true}={}){
 let seq=ordered?S.createTracker():null,previous=null,pile=null;
 let eligible=4,playerTurn=true,lower=0;
 function current(info){
  const result={...info,pile:pile&&{...pile,known:pile.known.slice()}};
  if(pile?.recycled){
   Object.assign(result,{status:'recycled',preview:[],playerTurn,eligible});
  }
  return result;
 }
 function observe(row){
  const finished=row?.state?.board?.length===13&&!row.uncertain?.length;
  const f=S.frame(row);
  if(finished){
   previous=pile=null;lower=0;
   if(ordered)seq=S.createTracker();
   return {status:'finished',pile:null};
  }
  if(!f)return {status:'incomplete',pile:null};
  if(opening(f)&&pile?.recycled&&ordered)seq=S.createTracker();
  const info=seq?.observe(row)||{status:'missing'};
  if(info.status==='matched'||info.status==='exhausted'){
   const exact=fromStock(f,info.candidates);
   if(exact){
    pile=exact;previous=f;eligible=info.eligible;playerTurn=info.playerTurn;
    lower=pile.deckCount;
    return current(info);
   }
  }
  if(previous&&S.sameFrame(previous,f))return current(info);
  if(!previous||opening(f)||!subset(previous.board,f.board)){
   pile=opening(f)?snapshot(f,[],0,'visible'):snapshot(f,[],null,'unknown');
   eligible=4;playerTurn=true;lower=pile.deckCount??minimumStock(f);
  }else{
   const step=transition(previous,f);
   if(step&&pile.deckCount===null&&lower<step.draws){
    // Starting midgame can hide a previous refill. Without proof that
    // the draw fits, withhold the discard instead of excluding it twice.
    pile=snapshot(f,[],null,'unknown',pile.recycled);
    lower=minimumStock(f);
    eligible=4;playerTurn=true;
   }else if(step){
    const crossing=pile.deckCount!==null&&step.draws>pile.deckCount;
    // A full redraw discards all four *before* taking the first card.
    // The new pile is empty even if only part of that draw crossed.
    if(crossing){
     // Several single-card exchanges may have been captured together.
     // Only the exchanges *after* the first shuffled draw remain in
     // the pile. Their order is unknown, so keep guaranteed duplicates.
     const before=1+pile.deckCount,after=Math.max(0,step.cost-before);
     const known=step.discard.filter((r,i,h)=>after&&h.slice(0,i).filter(x=>x===r).length>=before);
     pile=snapshot(f,known,after,'visible',true);
     lower=pile.deckCount;
     seq=null; // no inferred order beyond the first shuffle
    }else{
     const count=pile.count===null?null:pile.count+step.discard.length;
     pile=snapshot(f,pile.known.concat(step.discard),count,count===null?'partial':'visible',pile.recycled);
     lower=pile.deckCount??Math.max(lower-step.draws,minimumStock(f));
    }
    playerTurn=step.cost?step.seat===0:step.seat===1;
    eligible=step.cost&&playerTurn?Math.max(0,eligible-step.cost):4;
   }else if(f.board.length===previous.board.length&&f.jokers.length===previous.jokers.length&&
            same(previous.scores,f.scores)){
    // A correction, a transient misread or an unexplained hand reorder.
    // Withhold information on this frame and keep the last good anchor.
    return {...info,pile:null};
   }else{
    // More than one action was missed. Keep only the minimum extra cards
    // that left the visible hands *and* board. Never count a placement or
    // a joker retrieval as a discard. Near a possible refill, abstain.
    const disappeared=minus(R.unseen(state(f)),R.unseen(state(previous)));
    // Even without a new board slot, each player may have made up to
    // four exchanges and redrawn four. Never retain pre-shuffle cards
    // across an ambiguous boundary. A later stock match can recover.
    const turns=Math.max(2,f.board.length-previous.board.length+1);
    // Carry a lower bound through successive gaps, including *after*
    // the first shuffle, when there is no longer a sequence to match.
    lower-=8*turns;
    const refillUnclear=lower<0;
    pile=snapshot(f,refillUnclear?[]:pile.known.concat(disappeared),null,refillUnclear?'unknown':'partial',pile.recycled);
    lower=Math.max(lower,minimumStock(f));
    eligible=4;playerTurn=true;
   }
  }
  previous=f;
  return current(info);
 }
 return {observe};
}
function infer(entries,options){
 const tracker=createTracker(options);
 let result={status:'missing',pile:null};
 for(const row of entries)result=tracker.observe(row);
 return result;
}
// Animation frames may already contain the new slot but not the score or refill.
const lastComplete=entries=>entries.findLast(row=>S.frame(row));
function reviewScan(entries,row,ordered=true){
 const prev=lastComplete(entries),a=S.frame(prev),b=S.frame(row);
 const result={prev,state:row.state,conflict:false};
 if(!a||!b||opening(b)||b.board.length===13)return result;
 const tracker=ordered?S.createTracker():null;
 let anchored=false;
 if(tracker){
  for(const entry of entries){
   const status=tracker.observe(entry).status;
   if(status==='matched')anchored=true;
   if(['exhausted','finished','unmatched'].includes(status))anchored=false;
  }
 }
 if(anchored){
  const status=tracker.observe(row).status;
  if(status==='matched'||status==='exhausted')return result;
  result.conflict=status==='conflict'||status==='gap';
 }
 // A real retrieval removes the matching card and puts a joker in the hand.
 // Only restore a missing mark if the unchanged position or a legal single
 // action explains the entire frame, including both hands and scores.
 const missing=a.jokers.filter(rank=>b.board.includes(rank)&&!b.jokers.includes(rank));
 if(missing.length&&!transition(a,b)){
  const fixed={...row.state,jokers:[...b.jokers,...missing].sort((x,y)=>x-y)};
  const candidate={...row,state:fixed},f=S.frame(candidate);
  if(f&&(S.sameFrame(a,f)||transition(a,f))&&
     (!anchored||tracker.observe(candidate).status==='matched'))return {...result,state:fixed,conflict:false};
 }
 return result;
}
function attach(s,pile){
 const out={...s};
 delete out.knownDiscard;delete out.deckCount;
 if(!pile||!Array.isArray(pile.known))return out;
 const rest=R.unseen(out,pile.known);
 if(!rest)return out;
 out.knownDiscard=pile.known.slice();
 if(Number.isInteger(pile.deckCount)&&pile.deckCount>=0&&pile.deckCount<=rest.length)
  out.deckCount=pile.deckCount;
 return out;
}
const api={createTracker,infer,attach,lastComplete,reviewScan,fromStock,transition,minimumStock};
globalThis.portauDiscard=api;
if(typeof module!=='undefined')module.exports=api;
})();
