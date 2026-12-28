// SPDX-License-Identifier: GPL-3.0-only
// Test the production pure recommendation functions with fictional units only.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../src/app.js'),'utf8');
const read=(a,b)=>{const start=source.indexOf(a),end=source.indexOf(b,start);assert(start>=0&&end>start);return source.slice(start,end)};
const ctx=vm.createContext({state:{formPolicy:{}},catalogue:{},evolutionGraph:{}});
vm.runInContext(read('const favoriteChecked=','const colorChoices=')+read('const validNum=','// Grand Large — version datée')+read('function saleCandidates(){','function saleCount(){')+read('function defaultPullLevel(i){','function fillOldPullLevels(){'),ctx);
const run=(code)=>vm.runInContext(code,ctx);
test('a different copy is reserved for each absent alternative',()=>{
 assert(run(`(()=>{
  const cat={'900001':['Base','STR','6','900001'],'900002':['Form A','PSY','6+','900001'],'900003':['Form B','DEX','6+','900001']};
  const graph={'900001':['900002','900003']};
  const i={num:'900001',level:'1',star:false,lock:false,max:false,favoriteStatus:'manual',name:'Base',family:'OPTC-900001',note:''};
  const items=[{...i,id:1,star:true,level:'150',potentialStatus:'na',llbStage:5,llbStatus:'done'},...Array.from({length:3},(_,n)=>({...i,id:n+2}))];
  const a=buildRecommendations(items,cat,graph,{}).rows[0], b=buildRecommendations(items,cat,graph,{'900003':'release'}).rows[0];
  return a.reserved.length===2&&new Set(a.reserved.map(x=>x.i.id)).size===2&&a.donors.length===1&&b.reserved.length===1&&b.donors.length===2;
 })()`))
});
test('N/A potential abilities still require a completed LLB, protected copies are excluded',()=>{
 assert(run(`(()=>{
  catalogue={'900001':['Fictional support','STR','5','900001']};
  const seed={num:'900001',level:'1',star:false,lock:false,max:false,favoriteStatus:'manual',name:'Fictional support',family:'OPTC-900001',note:''};
  const target={...seed,id:1,star:true,level:'99',potentialStatus:'na',llbStatus:'unknown'};
  state.items=[target,{...seed,id:2},{...seed,id:3,lock:true},{...seed,id:4,star:true}];
  target.powerTarget=true;
  const before=saleCandidates();
  target.llbStatus='done';
  const after=saleCandidates();
  return before.length===0&&after.length===1&&after[0].i.id===2&&after[0].ready;
 })()`))
});
test('level 1 is assumed for blank pulls only',()=>{
 assert(run(`(()=>{const a={kind:'Tirage',level:''},b={kind:'Tirage',level:'105',levelStatus:'manual'},c={kind:'Box',level:''};[a,b,c].forEach(defaultPullLevel);return a.level==='1'&&a.levelStatus==='assumed'&&b.level==='105'&&b.levelStatus==='manual'&&c.level==='';})()`))
});

test('rainbow evidence detects a visible gradient, not a solid gold frame',()=>{
 assert(run(`(()=>{
  function image(gradient) {
   const a=new Uint8ClampedArray(96*96*4);
   for(let y=0;y<96;y++)for(let x=0;x<96;x++){
    let j=(y*96+x)*4;a[j]=50;a[j+1]=60;a[j+2]=75;a[j+3]=255;
    if(y<5&&x>=30&&x<70){a[j]=245;a[j+1]=gradient?Math.round(215-(x-30)*3):190;a[j+2]=gradient?85:55;}
   }
   return a
  }
  return rainbowFrame(image(true))==='detected'&&rainbowFrame(image(false))==='not-detected'&&rainbowFrame(null)==='unreadable';
 })()`))
});
test('visual PA and LLB evidence only creates additional-review sale candidates',()=>{
 assert(run(`(()=>{
  catalogue={'900001':['Fictional unit','STR','6','900001']};evolutionGraph={};
  const seed={num:'900001',level:'1',star:false,lock:false,max:false,favoriteStatus:'manual',name:'Fictional unit',family:'OPTC-900001',note:''};
  const target={...seed,id:1,star:true,level:'99',rainbowEvidence:'detected',potentialStatus:'unknown'};
  state.items=[target,{...seed,id:2}];target.powerTarget=true;
  const a=saleCandidates();
  target.level='140';const b=saleCandidates();
  target.llbStage=5;target.llbStatus='done';const c=saleCandidates();
  target.potentialStatus='needs';const d=saleCandidates();
  target.potentialStatus='done';const e=saleCandidates();
  return a.length===0&&b.length===1&&!b[0].ready&&c.length===1&&!c[0].ready&&d.length===0&&e.length===1&&e[0].ready;
 })()`))
});
test('a missing-form reserve is recordable for power-up only, not a sale or protected copy',()=>{
 vm.runInContext(read('function maintenanceSources(row,action){','function maintenanceDialog(id,action){'),ctx);
 assert(run(`(()=>{
  const cat={'900001':['Pre','STR','5','900001'],'900002':['Target','STR','6','900001'],'900003':['Alt','PSY','6+','900001']};
  const graph={'900001':['900002'],'900002':['900003']};
  const seed={num:'900002',level:'1',star:false,lock:false,max:false,favoriteStatus:'manual',name:'Target',family:'OPTC-900001',note:''};
  const items=[{...seed,id:1,star:true,powerTarget:true},{...seed,id:2},{...seed,id:3,num:'900001'},{...seed,id:4,lock:true},{...seed,id:5,star:true}];
  const r=buildRecommendations(items,cat,graph,{}).rows[0];
  const power=maintenanceSources(r,'power').map(x=>x.i.id),sales=maintenanceSources(r,'sell').map(x=>x.i.id);
  return r.reserved.some(x=>x.i.id===2&&x.reserveMissing==='900003')&&power.includes(2)&&power.includes(3)&&!power.includes(4)&&!power.includes(5)&&!sales.includes(2)&&sales.includes(3);
 })()`))
});
