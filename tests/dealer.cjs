'use strict';
const assert=require('node:assert/strict');
const dealer=require('../dist/observed-dealer.js');
const counts=dealer.policies.map(()=>0);
dealer.policies=dealer.policies.map((act,i)=>(...args)=>{
 counts[i]++;
 return act(...args);
});
require('../dist/model.js');
const {forecastPortau,expectedReward,compareOutcomes}=require('../dist/forecast.js');
const state={board:[1,2,3,4,5,6,7,8,9],jokers:[],me:[10,12,0,2],opp:[11,13,3,4],mine:16,theirs:18};
const actions=forecastPortau(state);
assert.ok(actions.length>1);
assert.ok(counts.every(n=>n>0));
assert.ok(actions.every(a=>a.samples===128 && a.win+a.draw+a.loss===1));

// The higher win rate does not compensate for the extra losses.
const risky={win:.60,draw:0,loss:.40},safe={win:.55,draw:.40,loss:.05};
assert.equal(Math.round(expectedReward(risky)),2000);
assert.equal(expectedReward(safe),5000);
assert.ok(compareOutcomes(safe,risky)<0);
assert.ok(compareOutcomes({win:.50,draw:.50,loss:0},safe)<0);
assert.equal(compareOutcomes({...safe,delta:1,points:2},{...safe,delta:20,points:7}),0);
assert.ok(compareOutcomes({...safe,exact:true},safe)<0);

const choices=forecastPortau({board:[1,2,4,6,7,9,11,12,13],jokers:[],me:[1,6,3,0],
 opp:[12,8,0,13],mine:17,theirs:18,canTrade:true,tradeSlots:[0,1,2,3]});
const trade=choices.find(a=>a.kind==='trade'&&a.rank===3);
assert.equal(choices[0].kind,'wild');
assert.equal(choices[0].rank,8);
assert.ok(choices[0].win<trade.win&&expectedReward(choices[0])>expectedReward(trade));
