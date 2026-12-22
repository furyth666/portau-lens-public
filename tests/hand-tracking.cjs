'use strict';
const assert=require('node:assert/strict');
require('../dist/forecast');
const {handSplit,exchangeState}=portauTrades;
const boxes=xs=>xs.map(x=>[x,0,330,410,0,0]);
assert.equal(handSplit(boxes([1342,1675,2005,2486])),3);
assert.equal(handSplit(boxes([1342,1675,2163,2486])),2);
assert.equal(handSplit(boxes([1428,1754,2084,2412])),null);
const state={me:[11,5,13,13],opp:[2,4,6,8],board:[3,10],jokers:[]};
const before={state:{...state,me:[11,7,5,13]},scores:{player:6,dealer:2},fresh_slots:[],trade_slots:[0,1,2,3]};
let info=exchangeState(before,state,{player:5,dealer:2},3);
assert.deepEqual(info,{fresh:[3],eligible:[0,1,2]});
info=exchangeState({...before,state,scores:{player:5,dealer:2},fresh_slots:[3]}, {...state,me:[11,13,13,7]}, {player:4,dealer:2},2);
assert.deepEqual(info,{fresh:[2,3],eligible:[0,1]});
assert.deepEqual(exchangeState(null,state,{player:5,dealer:2},3),{fresh:[3],eligible:[]});
assert.deepEqual(exchangeState(before,{...state,me:[9,5,13,13]},{player:5,dealer:2},3).eligible,[]);
console.log('PASS client paid draws, duplicate ranks, right-hand gap, missing and conflicting history');

// A half-dealt frame already shows the new slot but not the score.
const D=require('../dist/discard.js');
const {deal,screen}=require('./deal.cjs');
const prior={state:{board:[1,5,9],jokers:[5],me:[2,5,4,8],opp:[3,6,7,11]},scores:{player:8,dealer:3}};
const moving={state:{...prior.state,board:[1,3,5,9],opp:[null,6,7,11]},scores:prior.scores,uncertain:['opp0']};
const next={state:{...moving.state,opp:[6,7,11,12],jokers:[]},scores:{player:8,dealer:10}};
const reviewed=D.reviewScan([prior,moving],next);
assert.equal(reviewed.prev,prior);
assert.deepEqual(exchangeState(reviewed.prev,reviewed.state,next.scores,null).eligible,[0,1,2,3]);
assert.deepEqual(reviewed.state.jokers,[5]);
assert.deepEqual(next.state.jokers,[]);
const retrieved={...next,state:{...next.state,me:[2,4,8,0]}};
assert.deepEqual(D.reviewScan([{...next,state:reviewed.state}],retrieved).state.jokers,[]);

// A contradictory score must trigger a recheck without losing the opening.
const start=screen(deal(7),0);
const wrong={...start,scores:{player:1,dealer:0}};
assert.equal(D.reviewScan([start],wrong).conflict,true);
assert.equal(D.reviewScan([start],start).conflict,false);

{
 const state={me:[3,5,6,8],opp:[1,2,4,7],board:[1,2,4,7],jokers:[]};
 const prev={state,scores:{player:8,dealer:6},actor:'opp',fresh_slots:[3]};
 const next={...state,opp:[9,3,5,10]};
 for(const dealer of [6,3]){
  const scores={player:8,dealer};
  assert.deepEqual(exchangeState(prev,next,scores,null,'me'),{fresh:[],eligible:[0,1,2,3]});
  assert.deepEqual(exchangeState(prev,next,scores,null,'opp').eligible,[]);
  assert.deepEqual(exchangeState(prev,next,scores,3,'me').eligible,[]);
 }
}
