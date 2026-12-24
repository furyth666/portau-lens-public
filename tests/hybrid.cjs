'use strict';
// Supply synthetic observations through the same worker API as the offline
// model. tests/cnn.cjs checks the WASM model independently.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const image={width:4,height:4,data:new Uint8Array(64)};
const canvas={drawImage(){},getImageData:()=>({data:new Uint8Array(288000*4)})};
const calls=[];
let response,now=100000;
class Worker {
 postMessage(pixels){
  calls.push(pixels.length);
  const data=response;
  queueMicrotask(()=>data instanceof Error?this.onerror(data):this.onmessage({data}));
 }
 terminate(){}
}
const context={Worker,document:{createElement:()=>({getContext:()=>canvas})},Date:{now:()=>now}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../dist/cnn.js'),'utf8'),context);

function card(rank,extra={}){
 return {box:[2,2,2,2,0,0],rank,rawRank:rank,light:.9,unsure:false,rawUnsure:false,...extra};
}
const strong={value:.91,gap:.18};
function frame(){
 return {
  quality:.75,
  me:[card(9,{cornerVerified:true}),card(2,strong),card(7,{value:.65,gap:.07}),card(0,strong)],
  opp:[card(12,{...strong,code:'Q'}),card(1,{unsure:true}),card(null,{light:.2}),card(5,{cornerDoubt:true,...strong})]
 };
}
const batch=[[4,.26],[8,.47],[7,.75],[0,.99],[11,.97],[3,.96],[5,.99],[4,.23]];
const classify=(scan,mode='hybrid')=>context.classifyHands(image,scan,mode);

async function check(){
 response=batch;
 const scan=frame(),stats=await classify(scan);
 assert.deepEqual(calls,[8*64*64*3]);
 const cards=scan.me.concat(scan.opp);
 assert.deepEqual(cards.map(c=>c.rank),[9,2,7,0,11,3,null,4]);
 assert.deepEqual(cards.map(c=>c.unsure),[false,false,false,false,true,false,true,true]);
 assert.deepEqual(Array.from(stats,c=>c.source),['corners','classic','both','both','conflict','cnn','review','review']);
 assert.equal(stats[1].template,2);
 assert.equal(stats[1].rank,8);
 assert.equal(scan.opp[0].rawUnsure,true);
 assert.equal(scan.opp[0].code,null);

 const uncertain=frame();
 uncertain.me[2]=card(7,{...strong,cornerDoubt:true,unsure:true,rawUnsure:true});
 uncertain.opp[3]=card(4,{value:.70,gap:.08});
 await classify(uncertain);
 assert.equal(uncertain.me[2].unsure,true);
 assert.equal(uncertain.opp[3].unsure,false);
 const dim=frame();
 dim.quality=.49;
 await classify(dim);
 assert(dim.me.concat(dim.opp).every(c=>c.unsure));

 // With text covering the face, keep verified corners even in CNN mode.
 const covered=frame();
 covered.me[1]=card(2,{cornerVerified:true});
 covered.me[3]=card(0,{...strong,covered:true});
 response=[[4,.26],[8,.98],[7,.75],[0,.72],...batch.slice(4)];
 await classify(covered,'cnn');
 assert.deepEqual(covered.me.map(c=>c.rank),[9,2,7,0]);
 assert.deepEqual(covered.me.map(c=>c.unsure),[false,true,true,false]);

 // Reject the complete batch before changing any card, even if only the
 // final confidence is malformed.
 const intact=frame();
 for(response of [batch.slice(0,7),[...batch.slice(0,7),[4,NaN]]]){
  assert.equal(await classify(intact),null);
  assert.deepEqual(intact,frame());
 }
 calls.length=0;
 response=Error('worker unavailable');
 assert.equal(await context.captionActor(image,'opp','hybrid'),'opp');
 assert.equal(await classify(intact),null);
 assert.deepEqual(calls,[288000*4],'avoid restarting the unavailable worker on each frame');
 assert.deepEqual(intact,frame());
 await assert.rejects(classify(frame(),'cnn'),/CNN/);
 now+=10001;
 response=batch;
 assert.equal((await classify(intact)).length,8);
 console.log('PASS hybrid decisions, covered hands, worker failure and recovery');
}
check().catch(err=>{console.error(err);process.exitCode=1});
