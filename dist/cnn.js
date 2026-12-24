let inferenceWorker=null;
const requests=[];
function inferCNN(pixels){
 if(!inferenceWorker){
  inferenceWorker=new Worker('cnn-worker.js');
  inferenceWorker.onmessage=e=>requests.shift().resolve(e.data);
  inferenceWorker.onerror=()=>{
   inferenceWorker.terminate();
   inferenceWorker=null;
   for(const job of requests.splice(0))job.reject(Error('CNN 加载失败，请切换到传统识别。'));
  };
 }
 return new Promise((resolve,reject)=>{
  inferenceWorker.postMessage(pixels,[pixels.buffer]);
  requests.push({resolve,reject});
 });
}
const turnCanvas=document.createElement('canvas');
turnCanvas.width=288;
turnCanvas.height=1000;
const turnContext=turnCanvas.getContext('2d',{willReadFrequently:true});
// A broken worker must not be restarted on every live HUD tick.
// Explicit CNN mode still surfaces its error immediately.
let retryHybridAt=0;
async function inferPortau(pixels,mode){
 if(mode==='hybrid'&&Date.now()<retryHybridAt)return null;
 try{
   const result=await inferCNN(pixels);
   retryHybridAt=0;
   return result;
 }catch(error){
   if(mode!=='hybrid')throw error;
   retryHybridAt=Date.now()+10000;
   return null;
 }
}
async function captionActor(source,fallback,mode){
 const height=source.videoHeight||source.height;
 turnContext.drawImage(source,0,0,Math.round(height*.29),height,0,0,288,1000);
 const image=turnContext.getImageData(0,0,288,1000);
 const actor=await inferPortau(new Uint8Array(image.data.buffer),mode);
 return actor??fallback;
}
function cropHands(img,cards){
 const pixels=new Uint8Array(8*64*64*3);
 const {width,height,data}=img;
 let k=0;
 for(const {box:[cx,cy,w,h,s,t]} of cards){
   for(let row=0;row<64;row++)for(let col=0;col<64;col++){
     const u=(col+.5)/64-.5,v=(row+.5)/64-.5;
     const x=Math.max(0,Math.min(width-2,cx+w*u+s*v-.5));
     const y=Math.max(0,Math.min(height-2,cy+h*v+t*u-.5));
     const i=Math.floor(x),j=Math.floor(y),dx=x-i,dy=y-j;
     for(let channel=0;channel<3;channel++){
       const a=4*(j*width+i)+channel,b=a+4*width;
       pixels[k++]=(data[a]*(1-dx)+data[a+4]*dx)*(1-dy)+(data[b]*(1-dx)+data[b+4]*dx)*dy;
     }
   }
 }
 return pixels;
}
// Template correlation and CNN probabilities have different scales.
// Use independent gates, never average the two scores.
function hybridHand(card,rank,confidence,quality){
 const template=card.rank;
 const visible=card.light>=.25;
 const clear=card.light>=.44&&quality>=.50;
 const reliable=clear&&confidence>=.80;
 const matched=Number.isInteger(template)&&!card.unsure&&!card.cornerDoubt;
 const strong=clear&&matched&&(card.cornerVerified||
   (card.light>=.50&&card.value>=.78&&card.gap>=.10));
 const agree=rank===template;
 if(strong&&!agree&&reliable){
   return {rank:card.cornerVerified?template:rank,unsure:true,source:'conflict'};
 }
 if(strong&&!reliable){
   return {rank:template,unsure:false,source:card.cornerVerified?'corners':'classic'};
 }
 // Agreement should never turn a clear classic read into a question mark.
 // Two uncertain readers can still make the same mistake on a blurry crop.
 if(clear&&matched&&agree)return {rank,unsure:false,source:'both'};
 if(reliable)return {rank,unsure:false,source:'cnn'};
 return {rank:visible?rank:null,unsure:true,source:'review'};
}
async function classifyHands(img,scan,mode='cnn'){
 const cards=scan.me.concat(scan.opp);
 const result=await inferPortau(cropHands(img,cards),mode);
 // Validate the whole batch before touching the classic result.
 if(!Array.isArray(result)||result.length!==cards.length||!result.every(pair=>
   Array.isArray(pair)&&Number.isInteger(pair[0])&&pair[0]>=0&&pair[0]<=13&&
   Number.isFinite(pair[1])&&pair[1]>=0&&pair[1]<=1)){
   if(mode==='hybrid')return null;
   throw Error('CNN 返回的手牌数据无效');
 }
 return cards.map((card,i)=>{
   const [rank,confidence]=result[i];
   const stats={template:card.rank,rank,confidence};
   if(mode==='hybrid'){
     const pick=hybridHand(card,rank,confidence,scan.quality);
     stats.source=pick.source;
     // Preserve the original court code only for a matching template, so
     // a manual correction cannot teach the template reader a CNN label.
     if(pick.rank!==card.rank||!card.code){
       card.code=null;
       card.rawRank=pick.rank;
       card.rawUnsure=pick.unsure;
     }else if(pick.unsure)card.rawUnsure=true;
     card.rank=pick.rank;
     card.unsure=pick.unsure;
     return stats;
   }
   // A caption can corrupt the entire CNN crop. Keep two independently
   // verified corners, flagging a confident disagreement for manual review.
   if(card.cornerVerified){
     if(confidence>=.80&&rank!==card.rank)card.unsure=card.rawUnsure=true;
     return stats;
   }
   // Jokers and court cards use whole-face templates, not digit corners.
   // Only corroborate a marginal CNN read with a strong, matching picture.
   const corroborated=card.covered&&!card.rawUnsure&&card.rawRank===rank&&(rank===0||rank>=11)&&
     card.value>=.80&&card.gap>=.12&&confidence>=.70;
   const visible=card.light>=.25;
   card.rank=card.rawRank=visible?rank:null;
   card.code=null;
   card.unsure=card.rawUnsure=!visible||card.light<.44||scan.quality<.50||(confidence<.80&&!corroborated);
   return stats;
 });
}
