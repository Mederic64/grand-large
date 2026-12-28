// SPDX-License-Identifier: GPL-3.0-only
// Test conservative overlap and differential matching with fictional signatures/IDs.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(require('node:path').join(__dirname,'../src/app.js'),'utf8');
function part(a,b){const x=src.indexOf(a),y=src.indexOf(b,x);assert(x>=0&&y>x);return src.slice(x,y)}
const ctx=vm.createContext({catalogue:{},state:{items:[],batches:[]},sessionHashes:new Set(),mode:'Box',grid:{cols:5},draft:[],skips:new Set()});
vm.runInContext(part('function dist(','const threshold=')+part('function overlapAssessment(','// Recherche facultative')+part('const validNum=','function recLevel(')+src.slice(src.indexOf('function recLevel(')).split('\n')[0]+'\n'+part('const favoriteChecked=','const colorChoices=')+part('function prepareReconciliation(','function stageReconciliation('),ctx);
const run=x=>vm.runInContext(x,ctx);
run(`function u(n,d=0){return {sig:Array.from({length:216},(_,i)=>((n*53+29*i+n*i*11)%219)+d),pic:''}}
function row(n){return Array.from({length:5},(_,i)=>u(n+i))}
function prev(...rows){return {cols:5,cells:rows.flat()}}`);
test('one and multiple contiguous overlapping rows with distinct portraits',()=>{
 assert.equal(run(`overlapAssessment([...row(10),...row(15)],5,prev(row(5),row(10))).strength`),'strong');
 assert.equal(run(`overlapAssessment([...row(10),...row(15),...row(20)],5,prev(row(5),row(10),row(15))).count`),10);
});
test('non-overlap and column mismatch never exclude',()=>{
 assert.equal(run(`overlapAssessment(row(15),5,prev(row(1))).count`),0);
 assert.equal(run(`overlapAssessment(row(15),5,{cols:4,cells:row(15)}).count`),0);
 assert.equal(run(`overlapAssessment(row(15),5,null).count`),0);
});
test('identical and repeated-row patterns demand manual review',()=>{
 assert.equal(run(`overlapAssessment(Array(5).fill(u(1)),5,prev(Array(5).fill(u(1)))).strength`),'review');
 assert.equal(run(`overlapAssessment([...row(1),...row(1)],5,prev(row(1),row(1))).strength`),'review');
 assert.equal(run(`overlapAssessment(row(1),5,prev(row(1),row(12),row(1))).strength`),'review');
});
test('a visual candidate with larger differences is not automatically excluded',()=>{
 assert.equal(run(`overlapAssessment(row(1).map(v=>({...v,sig:v.sig.map(x=>x+8)})),5,prev(row(1))).strength`),'review');
});
test('holes are not compacted; the prior accepted grid retains earlier overlap',()=>{
 assert.equal(run(`overlapAssessment(row(1),5,prev([u(1),u(2),null,u(4),u(5)])).count`),0);
 assert(run(`(()=>{
  overlapReport={strength:'strong'};overlap=5;overlapExplicit=false;
  draft=[...row(1),...row(6)];skips=new Set([0,1,2,3,4,9]);
  rememberAcceptedFrame({name:'second'});
  return lastAcceptedFrame.cells.slice(0,5).every(Boolean)&&lastAcceptedFrame.cells[9]===null;
 })()`));
});
test('fingerprints check active session, original imports and reconciliation history',()=>{
 assert(run(`(()=>{sessionHashes=new Set(['s']);state={items:[{lastObserved:{hash:'r'}}],batches:[{hash:'b'}]};return captureHashSeen('s')&&captureHashSeen('r')&&captureHashSeen('b')&&!captureHashSeen('x')})()`));
});
test('reconciliation separates unique matches, proposed new families, and possible evolutions/duplicates',()=>{
 assert(run(`(()=>{
 catalogue={'900001':['A','STR','5','900001'],'900002':['A advanced','STR','6','900001'],'900003':['B','DEX','5','900003'],'900004':['C','INT','5','900004']};
 const obs=(num,level='1')=>({num,level,auto:true,star:false,favoriteStatus:'unknown'});
 const items=[{...obs('900001'),id:1},{...obs('900004','99'),id:2}];
 const rs=prepareReconciliation([{items:[obs('900001'),obs('900002'),obs('900003'),obs('900004')]}],items);
 return rs[0].action==='match:1'&&rs[1].action==='skip'&&rs[2].action==='add'&&rs[3].action==='skip'
      &&prepareReconciliation([{items:[obs('900003'),obs('900003')]}],items).every(r=>r.action==='skip')
      &&prepareReconciliation([{items:[obs('900001')]}],[...items,{...obs('900001'),id:3}])[0].action==='skip';
 })()`));
});
