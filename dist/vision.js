/* Local layout registration and rank classification. No data leaves the tab. */
(()=>{
'use strict';
const layouts=[
 {name:"标准",step:135.55,table:529,tw:102,th:113,shear:6.65,
  opp:[ [725,298,103,102,-10,0],[882,298,102,102,-4,0],[1041,298,102,102,4,0],[1199,298,103,102,10,0]],
  me:[[710,888,163,205,10,-19],[877,875,165,206,2,-6],[1042,872,165,206,-9,6],[1210,887,165,206,-15,18]]},
 {name:"紧凑",step:145.5,table:601,tw:110,th:122,shear:10.8,
  opp:[[758,431,98,96,-13,0],[893,431,99,96,-5,0],[1028,431,99,96,5,0],[1161,431,99,96,13,0]],
  me:[[795,888,125,169,0,-12],[901,880,125,169,-4,-4],[1010,878,125,169,-6,4],[1115,887,126,169,-11,11]]}
];
const slot=(l,i)=>[960+(i-6)*l.step,l.table,l.tw,l.th,(i-6)*l.shear,0];
const point=(box,u,v)=>[box[0]+u*box[2]+v*box[4],box[1]+v*box[3]+u*box[5]];
const unit=a=>{
 let m=0,s=0;for(const x of a)m+=x;m/=a.length;
 for(let i=0;i<a.length;i++){a[i]-=m;s+=a[i]*a[i]}
 s=Math.sqrt(s)||1;for(let i=0;i<a.length;i++)a[i]/=s;return a;
};
function feature(read,box,face,du=0,dv=0,scale=1) {
 // Optical density in a rectified patch. Pool samples before normalizing.
 const N=face?13:16,M=face?16:15;
 const out=new Float32Array(N*M);
 const [cx,cy,w,h,s,t]=box;
 const pitch=(face?.84:.49)*scale/N,step=(face?.94:.305)*scale/M;
 for(let j=0;j<M*3;j++){
  const v=(j/3+.16667-M/2)*step+(face?0:-.16)+dv;
  for(let i=0;i<N*3;i++){
   const u=(i/3+.16667-N/2)*pitch+du;
   out[(j/3|0)*N+(i/3|0)]+=read(cx+w*u+s*v,cy+h*v+t*u);
  }
 }
 return unit(out);
}
// Rectified top-left J/Q/K letters from the labeled board in late-21-24.
const courtLetters=[
 '0000000000000011 0000134543222222 0000257a96321111 0002558cc8531111 000247aab9631111 0002469ab9941111 00013479cb511111 00111358ed511111 00001488ff611111 0000027fff622211 0010017ee7222211 0000038dc6222111 00236aadb4000010 003479b933000010 0024566532211110 0033456754432000',
 '0000000000111111 0000012445443111 0002576678885222 00159976899a8532 0166bb6457aa7442 006cb552358a9731 006cb5223368cb40 005aa522237ddd50 02776642126dd732 00667643336cd732 0047898779ccc732 0155788789cb6322 0025544469cb5221 000331247aa95221 0001111246643322 0002233566643221',
 '0000000000000111 0000244331134431 0000269966688973 000277bc879aa742 00017dd766bc7421 00007dd88dc62221 0004accccca52211 00027beedaa53211 000048dfdb732111 00026dffdb964222 00015dfb9baa6332 00114bd98aa86433 00049b9976799620 0004788744889520 0035567632333222 0014566443333222',
].map(rows=>unit(Float32Array.from(rows.replaceAll(' ',''),c=>parseInt(c,16))));
// Normalized stroke masks for the three corner letters, with a white margin.
const letters=[
 (x,y)=>(y<.12&&y>=0&&x>.16&&x<=1)||(x>.54&&x<.82&&y>=0&&y<.78)||
    (y>=.7&&Math.abs(Math.hypot((x-.39)*.73,y-.72)-.20)<.09),
 (x,y)=>Math.abs(Math.hypot((x-.5)*1.65,(y-.45)*2)-.74)<.18||
    (y>.62&&y<=1&&Math.abs(x-y+.12)<.14),
 (x,y)=>(x>=0&&x<.24&&y>=0&&y<=1)||(y>=0&&y<.63&&Math.abs(x-.92+y*1.52)<.17)||
    (y>.38&&y<=1&&Math.abs(x-.40-(y-.4)*.91)<.16)
].map(stroke=>{
 const a=Float32Array.from({length:13*17},(_,k)=>+stroke((k%13-1)/10,((k/13|0)-1)/14));
 const n=Math.hypot(...a);return a.map(x=>x/n);
});
// Use a bright percentile of the lower hand as a local paper reference.
// The upper quartile avoids lettering, shadows and isolated highlights.
function handBrightness(width,height,data){
 const bins=new Uint32Array(256);
 let samples=0;
 const left=Math.max(0,Math.floor(width/2-height*.28));
 for(let y=Math.floor(height*.70);y<height*.90;y+=5){
   for(let x=left;x<width-left;x+=5){
     const k=4*(y*width+x);
     bins[(data[k]+2*data[k+1]+data[k+2])>>2]++;
     samples++;
   }
 }
 let remaining=samples*.25;
 for(let value=255;value>0;value--){
   remaining-=bins[value];
   if(remaining<=0)return value;
 }
 return 0;
}
// A long turn caption can cross the hand indefinitely. Its white strokes
// have a dark shadow down and to the right. Require the same rows in the
// gap to the left of the hand and over the card, away from the corner labels.
function captionOver(pix,[cx,cy,w,h],left){
 const shift=Math.max(1,Math.round(h*.018));
 function strokes(x,y){
   let hits=0;
   for(let i=0;i<48;i++){
     const xx=x+w*((i+.5)/48-.5)*.72;
     const v=pix(xx,y);
     if(v<170&&pix(xx+shift,y+shift)-v>55)hits++;
   }
   return hits;
 }
 let rows=0;
 for(let i=-30;i<20;i++){
   const y=cy+i*h/80;
   if(strokes(left-w,y)>=7&&strokes(cx,y)>=7&&++rows>=4)return true;
 }
 return false;
}
// The corner glyphs use the same font as the centre digits. Drop the
// surrounding margin of the 16x15 template so the card edge stays out.
function digitCore(v){
 return unit(v.filter((_,i)=>i>=16&&i<224&&i%16>=3&&i%16<=12));
}
let cornerDigits;
function coveredDigit(pix,box,models){
 if(!cornerDigits)cornerDigits=models.filter(t=>!t.face).map(t=>({rank:t.rank,v:digitCore(t.v)}));
 const [cx,cy,w,h,s,t]=box;
 function corner(side){
   const scores=Array(11).fill(0);
   for(const scale of [.58*side,.63*side])for(let j=-6;j<=6;j++)for(let i=-7;i<=7;i++){
     const u=side*(-.423+i*.009),v=side*(-.404+j*.009);
     const b=[cx+w*u+s*v,cy+h*v+t*u,w*.85*scale,h*scale,s*scale,t*scale];
     const patch=digitCore(feature(pix,b,false,0,.16));
     for(const ref of cornerDigits){
       let dot=0;
       for(let k=0;k<patch.length;k++)dot+=ref.v[k]*patch[k];
       scores[ref.rank]=Math.max(scores[ref.rank],dot);
     }
   }
   return scores;
 }
 const first=corner(1),rank=first.indexOf(Math.max(...first));
 if(first[rank]<.70)return null;
 const last=corner(-1);
 if(last[rank]<.70||rank!==last.indexOf(Math.max(...last)))return null;
 const mean=first.map((x,i)=>(x+last[i])/2);
 const value=mean[rank],gap=value-Math.max(...mean.filter((_,i)=>i!==rank));
 return value>=.79&&gap>=.10?{rank,value,gap,cornerVerified:true}:null;
}
function engine({width:W,height:H,data},grayscale=false){
 const threshold=grayscale?Math.max(45,handBrightness(W,H,data)*.68):0;
 const ink=new Uint8Array(W*H),paper=new Uint8Array(W*H);
 for(let i=0,j=0;j<W*H;i+=4,j++){
   const r=data[i],g=data[i+1],b=data[i+2],m=Math.min(r,g,b),v=Math.max(r,g,b);
   ink[j]=255-m;
   // Game lighting can tint the card stock rose while the score HUD stays white.
   const rose=r===v&&g>=r*.65&&b>=g&&b-g<=24&&r-g<=65;
   paper[j]=grayscale?((r+2*g+b)>4*threshold):m>69&&((m>=v*.69&&g>v*.76)||rose);
 }
 function pix(x,y){const k=Math.floor(y)*W+Math.floor(x);return x<0||y<0||x>=W||y>=H?0:ink[k]}
 const white=(x,y)=>x>=0&&x<W&&y>=0&&y<H?paper[(y|0)*W+(x|0)]:0;
 function boardPaper(x,y){
   if(x<0||x>=W||y<0||y>=H)return 0;
   const k=(y|0)*W+(x|0);
   if(paper[k])return 1;
   const i=k*4,r=data[i],g=data[i+1],b=data[i+2];
   return +(r>=75&&r>=b*.43&&g>=135&&b>=150&&g>=b*.78&&g>r);
 }
 function inside(box,n=10,sample=white){
   let count=0;
   for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const u=((i+.5)/n-.5)*.89,v=((j+.5)/n-.5)*.91;
    count+=sample(box[0]+u*box[2]+v*box[4],box[1]+v*box[3]+u*box[5]);
   }
   return count/(n*n);
 }
 function align(){
   let top=-Infinity,best=null;
   for(const l of layouts){
    const hand=l.opp.concat(l.me);
    const marks=[];
    for(let j=0;j<8;j++){
     const b=hand[j];
     for(const u of [-.39,-.24,.04,.28,.39]){
       for(const v of [-.46,-.34,.1,.36,.46])marks.push([...point(b,u,v),1]);
       for(const v of [-.54,.54])marks.push([...point(b,u,v),-1.15]);
     }
     for(const v of [-.42,.14,.41]) for(const u of [-.55,.55]) {
       if(j<4||(j===4&&u<0)||(j===7&&u>0))marks.push([...point(b,u,v),-.75]);
     }
    }
    function attempt(x,y,sx,sy,prior){
      let q=0;
      for(const p of marks)q+=white(x+(p[0]-960)*sx,y+(p[1]-540)*sy)*p[2];
      q=q/200-prior;
      if(q>top){top=q;best={x,y,sx,sy,l,quality:q}}
    }
    const xx=W/1920,yy=H/1080,fit=Math.min(xx,yy);
    // A desktop screenshot can include the assistant beside a left-aligned
    // game window. Use the same hand-edge score to verify that layout.
    if(W/H>1.95){
      for(const z of [.94,.96,.98,1])for(const dx of [-12,0,12])for(let dy=-30;dy<=40;dy+=5){
        const scale=yy*z;
        attempt((960+dx)*scale,H/2+dy*yy,scale,scale,.025);
      }
    }
    for(const [a,b] of [[fit,fit],[xx,yy],[yy,yy],[xx,xx]]){
     if(a>xx*1.25||b>yy*1.28)continue;
     for(const z of [1,.97,1.03,.93,1.07,.88,.82,.75,.68,1.12]){
      for(const dx of [0,-14,14,-30,30])for(let dy=-70;dy<=70;dy+=10){
       attempt(W/2+dx*a,H/2+dy*b,a*z,b*z,Math.abs(z-1)*.16+(Math.abs(dx)+Math.abs(dy))*.00062+(a===b?0:.015))
      }
     }
    }
   }
   const {l,x,y,sx,sy}=best;
   function map([px,py,w,h,s,t]){return [x+(px-960)*sx,y+(py-540)*sy,w*sx,h*sy,s*sx,t*sy]}
   return {name:l.name,quality:top,opp:l.opp.map(map),me:l.me.map(map),board:Array.from({length:13},(_,i)=>map(slot(l,i)))}
 }
 function refine(box,seat,k){
   // Re-centre on card edges while keeping the predicted position as a prior.
   let best=box,max=-1e6;
   for(let j=-4;j<=4;j++)for(let i=-4;i<=4;i++){
     const b=box.slice();b[0]+=i*b[2]*.025;b[1]+=j*b[3]*.024;
     let q=-.44*(Math.abs(i)+Math.abs(j));
     for(const u of [-.39,-.26,-.09,.13,.33]){
       for(const v of [-.471,.471]){q+=white(...point(b,u,v))-white(...point(b,u,v*1.125))}
     }
     for(const v of [-.34,-.12,.13,.36]){
      if(seat==='opp'||k===0)q+=white(...point(b,-.46,v))-white(...point(b,-.54,v));
      if(seat==='opp'||k===3)q+=white(...point(b,.46,v))-white(...point(b,.54,v));
     }
     if(q>max){best=b;max=q}
   }
   return best;
 }
 function read(box,base,board=false,coarse=false){
   const ranks=new Array(14).fill(-1);
   for(const face of [true,false]){
    if(board&&!face)continue;
    const set=base.filter(t=>t.face===face);
    const shifts=coarse?[0]:face?[-.037,0,.037]:[-.064,-.032,0,.032,.064];
    for(const du of shifts)for(const dv of (coarse?[0]:[-.036,-.018,0,.018,.036])){
     const f=feature(pix,box,face,du,dv);
     for(const t of set){
       let sim=0;for(let i=0;i<f.length;i++)sim+=f[i]*t.v[i];
       sim-=.32*(Math.abs(du)+Math.abs(dv));
       if(sim>ranks[t.rank])ranks[t.rank]=sim;
     }
    }
   }
   const rank=ranks.indexOf(Math.max(...ranks)),value=ranks[rank];
   let second=-1;for(let i=0;i<14;i++)if(i!==rank)second=Math.max(second,ranks[i]);
   return {rank,value,gap:value-second};
 }

 // Court artwork changes with the suit. Verify ambiguous J/Q/K pictures by
 // comparing the coloured corner labels in opposite orientations.
 function courtCorner(box,side){
   const [cx,cy,w,h,s,t]=box;
   // Sample chroma in rectified coordinates once; search translations and sizes
   // on this small patch, including the rotated corner when the hand overlaps.
   const n=54, pitch=.008, mask=new Float32Array(n*n);
   for(let j=0;j<n;j++)for(let i=0;i<n;i++){
     const u=side*(-.64+i*pitch),v=side*(-.66+j*pitch);
     const x=Math.floor(cx+u*w+v*s),y=Math.floor(cy+v*h+u*t);
     if(x<0||x>=W||y<0||y>=H)continue;
     const k=(y*W+x)*4,r=data[k],g=data[k+1],b=data[k+2];
     mask[j*n+i]=Math.max(0,Math.min(90,Math.max(Math.min(r-g,r-b),Math.min(b-r,g-r+12))-12));
   }
   const q=[0,0,0], patch=new Float32Array(256);
   for(const step of [1,1.25,1.5,1.75]){
     for(let y=3;y+15*step<n-1;y+=2)for(let x=3;x+15*step<n-1;x+=2){
       let sum=0,squares=0;
       for(let j=0,k=0;j<16;j++){
         const row=Math.round(y+j*step)*n;
         for(let i=0;i<16;i++,k++){
           const v=mask[row+Math.round(x+i*step)];
           patch[k]=v;sum+=v;squares+=v*v;
         }
       }
       const norm=Math.sqrt(Math.max(0,squares-sum*sum/256));
       if(norm<140)continue;
       for(let rank=0;rank<3;rank++){
         const letter=courtLetters[rank];
         let dot=0;for(let k=0;k<256;k++)dot+=patch[k]*letter[k];
         q[rank]=Math.max(q[rank],dot/norm);
       }
     }
   }
   return q;
 }
 function strokeCorner(box,side){
   const [cx,cy,w,h,s,t]=box;
   const pitch=.0105, nx=35,ny=37;
   const mask=new Float32Array(nx*ny);
   for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
     const u=side*(-.432+(i-17)*pitch),v=side*(-.407+(j-18)*pitch);
     const x=Math.floor(cx+u*w+v*s),y=Math.floor(cy+v*h+u*t);
     if(x<0||x>=W||y<0||y>=H)continue;
     const k=(y*W+x)*4,r=data[k],g=data[k+1],b=data[k+2];
     // Ignore neutral artwork and dark background pixels.
     const color=Math.max(Math.min(r-g,r-b+6,r-98),Math.min(b-r,g-r+12,b-100));
     const contrast=Math.min(1,Math.max(0,(204-(r+g+b)/3)/55));
     mask[j*nx+i]=Math.min(1,Math.max(0,(color-8)/34))*contrast;
   }
   const q=[0,0,0];
   for(let j=0;j<=ny-17;j++)for(let i=0;i<=nx-13;i++){
     let volume=0;
     const dot=[0,0,0];
     for(let v=0,n=0;v<17;v++)for(let u=0;u<13;u++,n++){
       const x=mask[(j+v)*nx+i+u];
       if(x===0)continue;
       volume+=x*x;
       for(let f=0;f<3;f++)dot[f]+=x*letters[f][n];
     }
     if(volume<12)continue;
     for(let f=0;f<3;f++)q[f]=Math.max(q[f],dot[f]/Math.sqrt(volume+6));
   }
   return q;
 }
 function strokeCheck(c){
   if((c.value>.76&&c.gap>.09)||c.rank<11||c.value<.48||c.light<.5||c.box[2]<54)return c;
   const first=strokeCorner(c.box,1),last=strokeCorner(c.box,-1);
   const q=first.map((x,i)=>.5*(x+last[i]));
   const peak=Math.max(...q),winner=q.indexOf(peak);
   const gap=peak-Math.max(...q.filter((_,i)=>i!==winner));
   if(((peak>.69&&gap>.067)||(peak>.65&&gap>.09))&&Math.min(first[winner],last[winner])>.61&&
      first[winner]===Math.max(...first)&&last[winner]===Math.max(...last)){
     c.rank=11+winner;c.gap=gap;c.value=peak;
   }
   return c;
 }
 function courtCheck(c){
   if(c.rank<11||c.value<.48||c.light<.5||c.box[2]<54)return c;
   const first=courtCorner(c.box,1),last=courtCorner(c.box,-1);
   const combined=first.map((v,i)=>(v+last[i])/2);
   const peak=Math.max(...combined),winner=combined.indexOf(peak);
   const margin=peak-Math.max(...combined.filter((_,i)=>i!==winner));
   const agree=first[winner]===Math.max(...first)&&last[winner]===Math.max(...last);
   if(agree&&peak>=.72&&margin>=.09&&Math.min(first[winner],last[winner])>=.62){
     if(c.rank!==11+winner){c.rank=11+winner;c.value=peak;c.gap=margin}
     return c;
   }
   const fallback=strokeCheck(c);
   // A distinct, legible corner disagreeing with the picture merits review.
   fallback.cornerDoubt=[first,last].some(q=>{
     const v=Math.max(...q),i=q.indexOf(v);
     return i+11!==fallback.rank&&v>=.78&&v-Math.max(...q.filter((_,j)=>i!==j))>=.10;
   });
   return fallback;
 }
 // Neighbouring cards slide away from a selected card. Register each card
 // independently, bounding the search so a duplicate cannot jump slots.
 function locateHandCard(box,seat,i,models,left){
   const b=refine(box,seat,i);
   // The long turn label reaches the two leftmost player cards. Use the
   // edge fit first, before a corrupted centre can shift the search box.
   const covered=seat==='me'&&i<2&&captionOver(pix,b,left);
   function verifyCorners(card){
     card.covered=true;
     const numeric=card.rank>=1&&card.rank<=10;
     // Clear full-face artwork takes precedence over digit-only templates.
     if(!numeric&&card.value>=.60&&card.gap>=.066)return;
     const digit=card.light>=.50&&coveredDigit(pix,card.box,models);
     if(digit)Object.assign(card,digit);
     else if(numeric)card.cornerDoubt=true;
   }
   const first={box:b,light:inside(b),...read(b,models)};
   if(covered)verifyCorners(first);
   if(first.cornerVerified||(first.value>=.78&&first.gap>.085&&first.light>.53))return courtCheck(first);
   const merit=c=>c.value+.14*Math.min(.25,c.gap)+.13*Math.min(c.light,.81)
     -.05*Math.abs(c.box[0]-box[0])/box[2]-.045*Math.abs(c.box[1]-box[1])/box[3];
   const candidates=[];
   const radius=seat==='me'?10:6;
   for(let y=seat==='me'?-9:-5;y<=4;y++){
     for(let x=-radius;x<=radius;x++){
       const t=box.slice();
       t[0]+=x*t[2]*.04;t[1]+=y*t[3]*.032;
       const light=inside(t,9);
       if(light<.44)continue;
       const probe={box:t,light,...read(t,models,false,true)};
       probe.score=merit(probe);
       candidates.push(probe);
     }
   }
   candidates.sort((a,b)=>b.score-a.score);
   let best=first;
   for(const {box:t} of candidates.slice(0,5)){
     const c={box:t,light:inside(t),...read(t,models)};
     if(merit(c)>merit(best)+.005)best=c;
   }
   if(covered&&best!==first)verifyCorners(best);
   return courtCheck(best);
 }
 // The printed K on an empty slot also has light pixels. A physical card
 // has a paper rim just inside its perimeter and a darker exterior.
 function courtSlot(box,rank,base){
   // Cyan placement glow can hide nearly all neutral paper in a single
   // screenshot. Use the same tint-aware mask for screening and rim fitting.
   if(rank<=10&&inside(box,20,boardPaper)<=.24)return null;
   let best=null;
   for(const dx of (rank>=11||rank<=3?[-.48,-.36,-.24,-.16,-.08,0,.08,.16,.24,.36,.48]:[-.24,-.16,-.08,0,.08,.16,.24]))for(const dy of [-.10,0,.10]){
     const b=box.slice();b[0]+=dx*b[2];b[1]+=dy*b[3];
     let rim=0,outside=0;
     for(const u of [-.36,-.24,-.12,0,.12,.24,.36])for(const side of [-1,1]){
       for(const [v,w] of [[u,side*.44],[side*.44,u]])rim+=boardPaper(...point(b,v,w));
       for(const [v,w] of [[u,side*.56],[side*.56,u]])outside+=boardPaper(...point(b,v,w));
     }
     const contrast=(rim-outside)/56;
     if(contrast<.32)continue;
     const coverage=inside(b,20,boardPaper);
     if(coverage<.45)continue;
     const merit=contrast+.25*coverage;
     if(!best||merit>best.merit)best={box:b,light:coverage,merit};
   }
   if(!best)return null;
   const g=read(best.box,base,true);
   return {box:best.box,rank,taken:true,joker:g.rank===0,light:best.light,match:g,
     unsure:g.value<.60||g.gap<.07};
 }
 return {pix,inside,align,read,refine,locateHandCard,courtSlot};
}
let models,handModels;
function signature(pix,box,du=0,dv=0){
 return btoa(String.fromCharCode(...feature(pix,box,true,du,dv).map(v=>128+Math.round(512*v)).map(v=>Math.min(255,Math.max(0,v)))));
}
const vectors=new Map();
function vector(code){
 if(!vectors.has(code)){
   if(vectors.size>512)vectors.clear();
   vectors.set(code,unit(Float32Array.from(atob(code),c=>c.charCodeAt(0)-128)));
 }
 return vectors.get(code);
}
function remembered(rank,code,refs){
 const scores=new Map(),v=vector(code);
 for(const ref of refs){
   if(ref.raw!==rank||ref.code.length!==code.length)continue;
   const w=vector(ref.code);let dot=0;
   for(let i=0;i<v.length;i++)dot+=v[i]*w[i];
   scores.set(ref.rank,Math.max(scores.get(ref.rank)??-1,dot));
 }
 const order=[...scores].sort((a,b)=>b[1]-a[1]);
 return order.length&&order[0][1]>=.94&&order[0][1]-(order[1]?.[1]??0)>=.035?order[0][0]:null;
}
// Portrait ornaments are anchored to the left HUD in units of frame height.
function portraitActor({data,width,height}){
 const [rg,gg,bg]=hudGains({data,width,height});
 // Window captures may retain a light title bar above the game HUD.
 let top=0;
 for(let y=0;y<height*.06;y++){
   const light=[.11,.16,.20].every(f=>{
     const k=4*(y*width+Math.floor(f*height));
     return Math.min(data[k]*rg,data[k+1]*gg,data[k+2]*bg)>215;
   });
   if(!light)break;
   top=y+1;
 }
 if(top<height*.009||top>=height*.06)top=0;
 const hudHeight=height-top;
 function glow(cx,red,scale,n){
   // The upper and lower HUDs scale from their respective screen edges.
   const size=hudHeight*scale;
   const centerY=red?top+.223*size:height-.207*size;
   // At 4K a 15-point grid skips four pixels per step and can miss the
   // thin illuminated trim. Sample the same area more densely on large HUDs.
   const mid=(n-1)/2,step=.03/n;
   let hits=0;
   for(let j=0;j<n;j++)for(let i=0;i<n;i++){
     const x=Math.floor((cx+(i-mid)*step)*size),y=Math.floor(centerY+(j-mid)*step*size);
     if(x<0||x>=width||y<0||y>=height)continue;
     const k=4*(y*width+x),r=Math.min(255,data[k]*rg),g=Math.min(255,data[k+1]*gg),b=Math.min(255,data[k+2]*bg);
     if(red?(r>155&&r-g>42&&r-b>28):(g>155&&b>180&&g-r>32))hits++;
   }
   return hits/(n*n);
 }
 function lit(red,n){
   // Both ornaments and the frame must agree at the same HUD scale.
   return [1,.75,.95,.90,.85,.80].some(scale=>
     glow(.060,red,scale,n)>=.14&&glow(.252,red,scale,n)>=.14&&
     Math.max(glow(.097,red,scale,n),glow(.215,red,scale,n))>=.055);
 }
 let me=lit(false,15),opp=lit(true,15);
 // Preserve positive and conflicting observations. Only resample a missing
 // signal, and keep the same two-ornament and frame thresholds on retry.
 if(!me&&!opp&&hudHeight>=1440){
   me=lit(false,31);opp=lit(true,31);
 }
 return me===opp?'unknown':me?'me':'opp';
}
// A placement sends a diffuse cyan plume above one slot. Sample above the
// card face to exclude its artwork and compare with the rest of the row.
function placementGlow({data,width,height},board){
 const coverage=board.map(({box:[x,y,w,h,s,t]})=>{
   let hits=0,total=0;
   for(let j=0;j<16;j++)for(let i=0;i<16;i++){
     const u=(i+.5)/16*.8-.4,v=(j+.5)/16*.45-.99;
     const xx=Math.floor(x+u*w+v*s),yy=Math.floor(y+v*h+u*t);
     if(xx<0||yy<0||xx>=width||yy>=height)continue;
     const k=4*(yy*width+xx),r=data[k],g=data[k+1],b=data[k+2];
     if(g>45&&g-r>20&&b-r>36&&b>=g*.98)hits++;
     total++;
   }
   return hits/Math.max(1,total);
 }).sort((a,b)=>a-b);
 return coverage[12]>=.46&&coverage[12]-coverage[6]>=.28;
}
function scan(img,personal=[]) {
 if(!models)models=globalThis.portauModel.map(([rank,face,encoded])=>{
  const buf=atob(encoded);return {rank,face:!!face,v:unit(Float32Array.from(buf,c=>c.charCodeAt(0)-128))};
 });
 let detector=engine(img);
 let a=detector.align();
 if(a.quality<.50){
   const gray=engine(img,true);
   const candidate=gray.align();
   if(candidate.quality>a.quality){detector=gray;a=candidate}
 }
 const {pix,inside,read,locateHandCard,courtSlot}=detector;
 const refs=[...(globalThis.portauCourtRefs||[]),...personal];
 // Reviewed court artwork also helps register a displaced card before
 // its rank is known. Personal corrections still apply after registration.
 if(!handModels)handModels=models.concat((globalThis.portauCourtRefs||[]).map(
   ref=>({rank:ref.rank,face:true,v:vector(ref.code)})));
 const quality=a.quality;
 if(quality<.36)throw new Error('未找到完整牌桌，请使用未裁剪、无遮挡的对局截图。');
 let seen=0;
 const hand=seat=>a[seat].map((box,i)=>{
    const {box:b,light,...g}=locateHandCard(box,seat,i,handModels,a.me[0][0]);
    if(light>.32&&g.value>.38)seen++;
    const unknown=light<.25||g.value<.34;
    // A paid exchange spreads the hand, weakening whole-layout alignment
    // even when individual cards have been independently located.
    const strongLocal=light>=.50&&g.value>=.78&&g.gap>=.10;
    const weakLayout=quality<.50||(quality<.57&&!strongLocal);
    const unsure=!!g.cornerDoubt||unknown||g.value<.6||g.gap<.066||weakLayout||light<.44;
    const rawRank=unknown?null:g.rank;
    const code=rawRank>=11?signature(pix,b):null;
    let match=null;
    if(code&&quality>=.50&&light>=(quality<.57?.52:.44)){
      match=personal.findLast(r=>r.raw===rawRank&&r.code===code)?.rank??remembered(rawRank,code,refs);
      if(match===null){
        const votes=new Map();
        for(const dx of [-.04,-.02,0,.02,.04])for(const dy of [-.04,-.02,0,.02,.04]){
          if(!dx&&!dy)continue;
          const r=remembered(rawRank,signature(pix,b,dx,dy),refs);
          if(r!==null)votes.set(r,(votes.get(r)||0)+1);
        }
        if(votes.size===1){const [r,n]=[...votes][0];if(n>=2)match=r}
      }
    }
    return {box:b,...g,rawRank,rawUnsure:unsure,code,rank:match??rawRank,unsure:match==null&&unsure,light};
 });
 const me=hand('me'),opp=hand('opp');
 if(seen<4)throw new Error('无法确认双方手牌，请在发牌动画结束后重新截图。');
 const board=a.board.map((b,i)=>{
   let light=inside(b,20);
   if(i>=10&&light<.65){
     const faces=models.filter(t=>t.face&&(t.rank===0||t.rank===i+1));
     for(const ref of globalThis.portauCourtRefs||[]){
       if(ref.rank===i+1)faces.push({rank:i+1,face:true,v:vector(ref.code)});
     }
     const card=courtSlot(b,i+1,faces);
     if(card)return card;
   }
   // Perspective and camera movement can displace an outer card from its slot centre.
   // Require both paper and matching face artwork before accepting a shifted box.
   if(light>.42&&light<.59){
     let best=b,bestLight=light;
     for(const dx of [-.16,0,.16])for(const dy of [-.10,0,.10]){
       const box=b.slice();box[0]+=dx*b[2];box[1]+=dy*b[3];
       const coverage=inside(box,20);
       if(coverage>bestLight){best=box;bestLight=coverage}
     }
     if(bestLight>=.59){
       const match=read(best,models,true);
       if((match.rank===i+1||match.rank===0)&&match.value>.65){b=best;light=bestLight}
     }
   }
   if(i<10&&light<.59){
     const card=courtSlot(b,i+1,models);
     if(card?.joker&&card.match.value>.70&&card.match.gap>.08)return card;
     // The face-only match above has no A–10 templates. Require a strong
     // digit matching this slot before recovering a regular card.
     if(card&&card.light>.80){
       const digit=read(card.box,models);
       if(digit.rank===i+1&&digit.value>.75&&digit.gap>.10)
         return {...card,joker:false,match:digit,unsure:false};
     }
   }
   const taken=light>.49;
   const g=taken?read(b,models,true):null;
   // Antialiasing can shift the layout fit while an angled card stays put.
   // Recheck the paper rim before classifying a marginal joker match.
   if(g?.rank===0&&g.value>.36&&g.value<.75){
     const card=courtSlot(b,i+1,models);
     if(card?.joker&&card.match.value>.75)return card;
   }
   const joker=g&&g.rank===0&&g.value>.60;
   return {box:b,rank:i+1,taken,joker:!!joker,light,match:g,unsure:(light>.42&&light<.59)||(g&&g.rank===0&&g.value>.5&&g.value<.71)};
 });
 // Hand spacing can weaken the global alignment even when two separated
 // pieces of face artwork independently confirm the table row.
 if(quality<.53){
   const anchors=board.filter(c=>c.match?.value>=.85&&c.match.gap>=.10&&
     (c.match.rank===c.rank||c.joker));
   if(quality<.50||anchors.length<2||anchors.at(-1).rank-anchors[0].rank<5){
     for(const card of board)card.unsure=true;
   }
 }
 return {quality,name:a.name,me,opp,board,placementGlow:placementGlow(img,board),actor:portraitActor(img)};
}
const hudGains=typeof module==='undefined'?globalThis.portauHudGains:require('./hud.js');
globalThis.readPortauActor=portraitActor;
globalThis.scanPortau=scan;
if(typeof module!=='undefined')module.exports={portraitActor,signature,remembered,layouts,slot,engine,feature,scan};
})();
