// SPDX-License-Identifier: GPL-3.0-only
// Grand Large contributors — source-only distribution.
// No game assets, private inventory records, or trained visual models are bundled.
const LOCAL_RESOURCES = globalThis.GRAND_LARGE_RESOURCES || {};
'use strict';
const $=id=>document.getElementById(id), E=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const main=$('content'), modal=$('modal'), fmt=n=>n.toLocaleString(uiLocales[uiLanguage]);
let state={version:1,next:1,items:[],batches:[],grids:{},formPolicy:{}}, previous,db,tab=0,groups=[],page=0,filter='all',query='',timer,mode='Box',queue=[],photo,grid,draft=[],skips=new Set(),filehash='',overlap=0,overlapReport=null,overlapExplicit=false,lastAcceptedFrame=null,sessionHashes=new Set();
function tip(s){$('toast').textContent=s;$('toast').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,4200)}
function warn(s){$('warning').textContent=s;$('warning').hidden=false}
function save(){
 if(!db)return;
 try{let tx=db.transaction('box','readwrite');tx.objectStore('box').put(state,'data');
 tx.oncomplete=()=>$('status').textContent='Enregistré dans ce navigateur • Pense à sauvegarder en JSON';
 tx.onabort=()=>warn("Stockage indisponible ou plein. Sauvegarde en JSON avant de fermer.")}
 catch{warn('Échec du stockage local. Sauvegarde en JSON avant de fermer.')}
}
function init(){
 function ready(){if(!db){warn('Stockage local indisponible. Sauvegarde en JSON avant de fermer.');$('status').textContent='Session temporaire'} document.body.inert=false;refresh();bootCatalogue()}
 document.body.inert=true;
 try{let r=indexedDB.open('GrandLargeSource1',1);r.onupgradeneeded=()=>r.result.createObjectStore('box');r.onerror=ready;
 r.onsuccess=()=>{db=r.result;let a=db.transaction('box').objectStore('box').get('data');a.onsuccess=()=>{if(a.result)state=migrateV8(a.result);$('status').textContent='Stockage local activé • Aucun envoi de captures';ready()};a.onerror=()=>{db=null;ready()}}}catch{ready()}
}
function change(fn){previous=structuredClone(state);fn();save();refresh()}
$('undo').onclick=()=>{if(!previous||queue.length)return;state=previous;previous=null;saleSelection.clear();save();refresh();tip('Modification annulée')};
const find=id=>state.items.find(i=>i.id===id), label=i=>i.name||('Portrait '+i.id), code=i=>'P'+String(i.id).padStart(4,'0');
function title(i){return [code(i),i.num?'N° '+i.num:'',i.level?'Lv. '+i.level:''].filter(Boolean).join(' · ')}
function tile(i){return '<button class="unit" data-edit="'+i.id+'" title="'+E(label(i))+'">'+itemPortrait(i)+'<strong data-no-i18n>'+(i.star?'★ ':'')+E(label(i))+'</strong><small>'+E(title(i))+'</small>'+(levelLabel(i)?'<small>'+E(levelLabel(i))+'</small>':'')+(rainbowLabel(i)?'<small>'+E(rainbowLabel(i))+'</small>':'')+(i.auto?'<small>'+(i.identityStatus==='first-choice'?'Identification auto à contrôler':'Identification auto')+'</small>':!i.num?'<small>À identifier</small>':'')+(i.lock||i.max?'<small>'+(i.lock?'Réservé localement ':'')+(i.max?'Améliorations terminées':'')+'</small>':'')+'<small>' +E(favoriteText(i))+'</small>'+(i.sourceOmitted?'<small>Capture non stockée</small>':'')+'<small>'+E(llbText(i))+'</small>'+(i.potentialStatus&&i.potentialStatus!=='unknown'?'<small>'+E(potentialText(i))+'</small>':'')+'</button>'}
// Grand Large V5 — lecture locale spécialisée, sans requête réseau.
// Les modèles sont des masques des glyphes du jeu, issus des captures de référence.
const LEVEL_MODEL=LOCAL_RESOURCES.levelModel||{prefix:[],banks:{large:[],small:[],max:[]}};
const HAS_LEVEL_MODEL=LEVEL_MODEL.prefix?.length===2&&["large","small","max"].every(k=>LEVEL_MODEL.banks?.[k]?.length);
function lvTemplate(b64){
 const a=Uint8Array.from(atob(b64),c=>c.charCodeAt(0)),n=a.length,v=new Float32Array(n),c=new Float32Array(n);let sum=0,sq=0;
 for(let j=0;j<n;j++){let x=a[j]/255;v[j]=x;sum+=x;sq+=x*x}
 let mean=sum/n;for(let j=0;j<n;j++)c[j]=v[j]-mean;
 return {c,mean,sq,var:Math.max(sq-sum*sum/n,1e-8),n};
}
const lvPrefixTemplates=LEVEL_MODEL.prefix.map(lvTemplate);
const lvBanks=Object.fromEntries(Object.entries(LEVEL_MODEL.banks).map(([m,list])=>[m,list.map(([label,b64])=>({label,...lvTemplate(b64)}))]));
const lvClamp=x=>Math.max(0,Math.min(1,x));
function lvPlanes(rgba){
 const f=new Float32Array(9216),d=new Float32Array(9216),w=new Float32Array(9216);
 for(let j=0;j<9216;j++){let i=j*4,r=rgba[i],g=rgba[i+1],b=rgba[i+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b);f[j]=lvClamp((mx-70)/150);d[j]=lvClamp((125-mx)/105);w[j]=lvClamp((mn-110)/130)}
 return {f,d,w}
}
function lvIntegral(a){
 let sum=new Float64Array(97*97),sq=new Float64Array(97*97);
 for(let y=1;y<=96;y++)for(let x=1;x<=96;x++){let v=a[(y-1)*96+x-1],j=y*97+x;sum[j]=v+sum[j-1]+sum[j-97]-sum[j-98];sq[j]=v*v+sq[j-1]+sq[j-97]-sq[j-98]}
 return {sum,sq}
}
function lvArea(a,x,y,w,h){let i=y*97+x,j=i+h*97;return a[j+w]-a[j]-a[i+w]+a[i]}
function lvPrefix(planes){
 const fs=[planes.d,planes.w],is=fs.map(lvIntegral),t=lvPrefixTemplates;const W=23,H=14,N=W*H;let best={x:0,y:0,score:-1};let tv=t[0].var+t[1].var;
 // Rechercher le libellé blanc « Lv. » uniquement dans la partie basse de la case.
 for(let y=55;y<=82;y++)for(let x=8;x<=54;x++){
  let num=0,variance=0;
  for(let k=0;k<2;k++){
   let f=fs[k],tt=t[k].c,ii=is[k],s=lvArea(ii.sum,x,y,W,H);variance+=Math.max(0,lvArea(ii.sq,x,y,W,H)-s*s/N);
   let z=0;for(let j=0;j<H;j++){let p=(y+j)*96+x;for(let i=0;i<W;i++)z+=f[p+i]*tt[j*W+i]}num+=z;
  }
  let score=num/Math.sqrt(Math.max(1e-8,tv*variance));if(score>best.score)best={x,y,score}
 }
 return best;
}
function lvDigit(a,x,y,mode,j){
 const [dx,dy,w,h]=mode==='large'?[22+16*j,-7,16,21]:mode==='small'?[22+11*j,-1,11,15]:[22,-1,34,15],n=w*h,bank=lvBanks[mode],scores={};
 for(let sy=-1;sy<=1;sy++)for(let sx=-1;sx<=1;sx++){
  let raw=new Float32Array(n),sum=0,sq=0,k=0;
  for(let b=0;b<h;b++){let yy=y+dy+sy+b;for(let c=0;c<w;c++){let xx=x+dx+sx+c,v=xx<0||xx>=96||yy<0||yy>=96?0:a[yy*96+xx];raw[k++]=v;sum+=v;sq+=v*v}}
  let variance=Math.max(sq-sum*sum/n,1e-8);
  for(let t of bank){let dot=0,tc=t.c;for(let p=0;p<n;p++)dot+=raw[p]*tc[p];let cos=dot/Math.sqrt(variance*t.var);let err=Math.max(0,(sq+t.sq-2*(dot+t.mean*sum))/n),score=cos-.4*err;if(scores[t.label]===undefined||score>scores[t.label])scores[t.label]=score}
 }
 return Object.entries(scores).sort((a,b)=>b[1]-a[1]);
}
function readLevelPixels(pixels){
 const planes=lvPlanes(pixels),p=lvPrefix(planes),{x,y}=p;
 if(p.score<.45||y>82)return {level:'',score:0,margin:0,prefix:p.score,good:false};
 const large=[0,1].map(j=>lvDigit(planes.f,x,y,'large',j)),small=[0,1,2].map(j=>lvDigit(planes.f,x,y,'small',j)),max=lvDigit(planes.f,x,y,'max',0);
 const penalty=c=>Math.min(.22,Math.abs(x-c)*.012),hyp=[];
 function add(ds,center){
  let level=ds.map(v=>v[0][0]).join('');if(level.startsWith('0')||+level>150||!+level)return;
  hyp.push({level,score:ds.reduce((s,v)=>s+v[0][1],0)/ds.length-penalty(center),gap:Math.min(...ds.map(v=>v[0][1]-v[1][1]))});
 }
 add(large.slice(0,1),31);add(large,22);if(small[0][0][0]==='1')add(small,21);
 hyp.push({level:'MAX',score:max[0][1]-penalty(22),gap:1});hyp.sort((a,b)=>b.score-a.score);
 let h=hyp[0],margin=Math.min(h.gap,h.score-(hyp[1]?.score??-1));let good=p.score>=.60&&h.score>=.70&&margin>=.08;
 return {level:h.level,score:h.score,margin,prefix:p.score,good,color:h.level==='MAX'?maxColor(pixels,p):'unknown'}
}
async function readLevel(i){
 if(!HAS_LEVEL_MODEL)return {level:"",score:0,margin:0,prefix:0,good:false};
 try{let im=new Image();im.src=i.pic;await im.decode();let c=document.createElement('canvas');c.width=c.height=96;let ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(im,0,0,96,96);return readLevelPixels(ctx.getImageData(0,0,96,96).data)}catch{return {level:'',score:0,margin:0,prefix:0,good:false}}
}
function levelMetadata(h){
 if(!h?.level||h.prefix<.55||h.score<.50)return {level:'',levelStatus:'unreadable',levelCandidate:'',levelConfidence:null};
 return {level:h.good?h.level:'',levelStatus:h.good?'auto':'review',levelCandidate:h.good?'':h.level,levelConfidence:Math.round(h.score*1000)/1000,...(h.good&&h.level==='MAX'&&['red','yellow'].includes(h.color)?{levelColor:h.color,levelColorFor:'MAX',levelColorSource:'capture'}:{})};
}
function levelLabel(i){return i.levelStatus==='assumed'?'Niveau présumé (tirage)':i.levelStatus==='verified'?'Niveau contrôlé':i.levelStatus==='manual'?'Niveau saisi':i.levelStatus==='auto'?'Niveau auto':i.levelStatus==='review'?'Niveau à vérifier':i.levelStatus==='unreadable'?'Niveau illisible':''}
async function scanExistingLevels(){
 if(queue.length)return;
 let todo=state.items.filter(i=>i.pic&&i.kind==='Box'&&!i.level&&i.levelStatus!=='manual');
 if(!todo.length){tip('Tous les niveaux lisibles sont déjà renseignés. Les tirages sans niveau ne sont pas analysés.');return}
 let results=[],stop=false;modal.innerHTML='<h2>Reconnaissance locale du niveau</h2><p>Les niveaux déjà renseignés ne sont jamais remplacés. Aucune modification avant validation.</p><progress id="lvProgress" max="'+todo.length+'" value="0" style="width:100%"></progress><p id="lvCount"></p><button id="lvStop">Arrêter</button>';
 modal.showModal();$('lvStop').onclick=()=>stop=true;modal.oncancel=e=>{e.preventDefault();stop=true};
 for(let n=0;n<todo.length&&!stop;n++){let i=todo[n],h=await readLevel(i);results.push([i,h]);if(n%8===0){$('lvProgress').value=n+1;$('lvCount').textContent=(n+1)+' / '+todo.length;await new Promise(r=>setTimeout(r,0))}}
 modal.oncancel=null;
 let good=results.filter(([,h])=>h.good),uncertain=results.filter(([,h])=>!h.good&&h.level&&h.prefix>=.55&&h.score>=.5),unreadable=results.length-good.length-uncertain.length;
 modal.innerHTML='<h2>'+good.length+' niveau(x) lisible(s) sur '+results.length+'</h2><p>'+uncertain.length+' proposition(s) à vérifier • '+unreadable+' illisible(s) ou sans niveau visible. Les propositions incertaines ne sont pas cochées. Le texte Lv.MAX reste « MAX », sans modifier les améliorations utiles terminées.</p><div class="row"><button id="lvCancel">Annuler</button><button class="primary" id="lvApply">Valider la sélection</button></div><div style="max-height:52vh;overflow:auto">'+[...good,...uncertain].map(([i,h],j)=>'<label class="row foot"><input type="checkbox" data-lv="'+j+'" '+(h.good?'checked':'')+'><img class="smallpic" src="'+i.pic+'" alt=""><span style="flex:1">'+E(code(i))+' · '+E(label(i))+' → Lv. '+E(h.level)+(h.good?'':' · à vérifier')+'</span></label>').join('')+'</div>';
 const proposed=[...good,...uncertain];$('lvCancel').onclick=()=>modal.close();
 $('lvApply').onclick=()=>{let selected=new Set([...modal.querySelectorAll('[data-lv]:checked')].map(e=>proposed[+e.dataset.lv][0].id));let applied=0;
  change(()=>{for(let [i,h] of results){if(i.level||i.levelStatus==='manual')continue;let md=levelMetadata(h);if(selected.has(i.id)){i.level=h.level;i.levelStatus=h.good?'auto':'verified';i.levelCandidate='';i.levelConfidence=md.levelConfidence;if(h.level==='MAX'&&['red','yellow'].includes(h.color)){i.levelColor=h.color;i.levelColorFor='MAX';i.levelColorSource='capture'}applied++}else{if(md.level){md.levelCandidate=md.level;md.level='';md.levelStatus='review'}Object.assign(i,md)}}});modal.close();tip(applied+' niveau(x) ajouté(s), autres niveaux conservés')};
}

// V6 : une absence d'étoile n'est jamais une preuve de non-favori (clignotement).
const FAVORITE_MODEL=LOCAL_RESOURCES.favoriteModel||null;
const BASE_EVOLUTION_GRAPH=LOCAL_RESOURCES.evolutionGraph||{};let evolutionGraph=BASE_EVOLUTION_GRAPH;
function favoriteScore(pixels){
 if(!FAVORITE_MODEL?.weights?.length)return null;
 let z=FAVORITE_MODEL.bias,t=0;
 for(let by=0;by<8;by++)for(let bx=0;bx<8;bx++)for(let c=0;c<3;c++){
  let sum=0;for(let y=0;y<4;y++)for(let x=0;x<4;x++)sum+=pixels[4*((by*4+y)*96+64+bx*4+x)+c];
  z+=FAVORITE_MODEL.weights[t++]*sum/(16*255)
 }
 return 1/(1+Math.exp(-z));
}
// Grand Large V6 : recommandations par lignée, jamais une autorisation de consommer.
const favoriteChecked=i=>i.favoriteStatus==='ordered'||i.favoriteStatus==='manual';
const favoriteText=i=>favoriteChecked(i)?(i.star?'Favori confirmé':'Non-favori confirmé'):i.star?'Favori estimé':'Favori indéterminé';
// V7: ne pas confondre le niveau visible, un indice LLB et une valeur confirmée.
const llbEstimate=i=>{
 const raw=String(i.level||'').trim().toUpperCase();
 if(i.levelStatus==='review'||i.levelStatus==='unreadable')return {min:null,text:'aucun indice fiable'};
 if(/^\d+$/.test(raw)){
  const n=+raw;if(n>99&&n<=150){const min=n>130?5:n>120?4:n>110?3:n>105?2:1;return {min,text:min===5?'palier 5 déduit (niveau '+n+')':'≥'+min+' déduit (niveau '+n+')'}}
  if(n>0&&n<=99)return {min:null,text:'niveau ≤99 : palier non démontré'};
 }
 if(raw==='MAX'&&i.levelColorFor==='MAX'){
  if(i.levelColor==='red')return {min:5,text:'palier 5 probable (indice de capture)'};
  if(i.levelColor==='yellow')return {min:null,text:'indice LLB0, à confirmer'};
 }
 return {min:null,text:'aucun indice fiable'};
};
function llbText(i){
 const e=llbEstimate(i);
 if(Number.isInteger(i.llbStage))return 'LLB '+i.llbStage+' (saisi)'+(e.min!==null&&i.llbStage<e.min?' · incohérence avec le niveau, à vérifier':'');
 const s=({needs:'LLB à améliorer (saisi)',done:'LLB terminé (saisi)',na:'LLB non applicable (saisi)'})[i.llbStatus];
 return s||(e.min!==null?'LLB '+e.text:e.text.includes('LLB0')?e.text:'LLB inconnu');
}
// Color-gradient evidence from the outer frame only. A single hue or a gold
// frame (including a blue type border or colored portrait) is not sufficient.
function rainbowFrame(pixels){
 if(!pixels||pixels.length!==96*96*4)return 'unreadable';
 function rgb(x,y){const i=(y*96+x)*4;return [pixels[i],pixels[i+1],pixels[i+2]]}
 function mean(y,a,b){let v=[0,0,0];for(let x=a;x<b;x++){const c=rgb(x,y);for(let k=0;k<3;k++)v[k]+=c[k]}return v.map(n=>n/(b-a))}
 function fraction(y,a,b,predicate){let n=0;for(let x=a;x<b;x++)if(predicate(rgb(x,y)))n++;return n/(b-a)}
 let top=0,bottom=0;
 for(let y=0;y<7;y++){
  const l=mean(y,30,42),r=mean(y,57,69);
  if(fraction(y,30,69,([r,g,b])=>r>185&&b>45&&r-g>18)>=.85&&l[1]-r[1]>40&&r[0]>188&&r[1]<165&&l[1]>150&&r[2]>45)top++;
 }
 for(let y=89;y<96;y++){
  const l=mean(y,19,30),r=mean(y,58,75);
  if(l[0]>140&&l[2]>100&&l[2]>l[1]+7&&r[0]>190&&r[1]>175&&r[1]-l[1]>65&&fraction(y,17,78,([r])=>r>145)>=.9)bottom++;
 }
 // Multiple adjacent scanlines of a warm gradient are strong evidence. A
 // partly visible frame is review-only, and an absent signal proves nothing.
 return top>=4||(top>=3&&bottom>=2)?'detected':top>=2||bottom>=2?'uncertain':'not-detected';
}
const rainbowInferred=i=>!!i&&i.rainbowEvidence==='detected'&&(!i.potentialStatus||i.potentialStatus==='unknown');
function rainbowLabel(i){
 if(i.rainbowEvidence==='detected')return i.potentialStatus==='needs'||i.potentialStatus==='na'?'Bordure arc-en-ciel détectée · saisie manuelle conservée':'Bordure arc-en-ciel détectée';
 if(i.rainbowEvidence==='uncertain')return 'Bordure arc-en-ciel à vérifier';
 return '';
}
async function inspectRainbow(i){
 if(!i.pic||i.kind!=='Box')return 'unreadable';
 try{const im=new Image();im.src=i.pic;await im.decode();const c=document.createElement('canvas');c.width=c.height=96;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(im,0,0,96,96);return rainbowFrame(ctx.getImageData(0,0,96,96).data)}catch{return 'unreadable'}
}
async function scanRainbowFrames(){
 if(queue.length)return;
 const todo=state.items.filter(i=>i.kind==='Box'&&i.pic),rev=revision;
 if(!todo.length){tip('Aucune capture de box à analyser.');return}
 let stop=false,results=[];
 modal.innerHTML='<h2>Détection des bordures arc-en-ciel</h2><p>Analyse locale des captures d’origine. Les valeurs d’aptitudes saisies à la main ne sont jamais modifiées.</p><progress id="rainbowProgress" max="'+todo.length+'" value="0" style="width:100%"></progress><p id="rainbowCount"></p><button id="rainbowStop">Arrêter</button>';
 modal.classList.add('wide');modal.showModal();$('rainbowStop').onclick=()=>stop=true;modal.oncancel=e=>{e.preventDefault();stop=true};
 for(let j=0;j<todo.length&&!stop&&rev===revision;j++){
  const i=todo[j],e=await inspectRainbow(i);results.push({i,e});$('rainbowProgress').value=j+1;$('rainbowCount').textContent=(j+1)+' / '+todo.length;
  if(j%8===0)await new Promise(r=>setTimeout(r,0));
 }
 modal.oncancel=null;
 if(stop||rev!==revision){modal.close();tip('Analyse arrêtée, aucune modification.');return}
 const good=results.filter(x=>x.e==='detected'),uncertain=results.filter(x=>x.e==='uncertain'),other=results.length-good.length-uncertain.length,conflicts=good.filter(x=>['needs','na'].includes(x.i.potentialStatus));
 modal.innerHTML='<div class="row between"><h2>Détection des bordures arc-en-ciel</h2><button id="rainbowCancel">Annuler</button></div><p><b>'+good.length+'</b> bordure(s) détectée(s) · <b>'+uncertain.length+'</b> incertaine(s) · '+other+' sans indice exploitable.</p><div class="note">Les bordures détectées donnent un indice d’aptitudes maximisées, pas une preuve du LLB5. Les valeurs contrôlées restent prioritaires. '+conflicts.length+' contradiction(s) avec une saisie existante : à vérifier dans le jeu.</div><div class="row"><button id="rainbowApply" class="primary">Enregistrer les indices visuels</button></div><details open><summary>Portraits détectés ('+good.length+')</summary><div class="rec-copies">'+good.map(({i})=>'<div class="rec-copy">'+sourcePicture(i)+'<small data-no-i18n>'+E(code(i))+' · #'+E(i.num||'?')+'</small><small>'+E(llbText(i))+'</small><small>'+E(['needs','na'].includes(i.potentialStatus)?'Saisie manuelle conservée':'Bordure détectée')+'</small></div>').join('')+'</div></details><details><summary>Portraits à vérifier ('+uncertain.length+')</summary><div class="rec-copies">'+uncertain.map(({i})=>'<div class="rec-copy">'+sourcePicture(i)+'<small data-no-i18n>'+E(code(i))+' · #'+E(i.num||'?')+'</small></div>').join('')+'</div></details>';
 $('rainbowCancel').onclick=()=>modal.close();
 $('rainbowApply').onclick=()=>{if(rev!==revision){modal.close();return}change(()=>{for(const {i,e} of results)if(e!=='unreadable'&&find(i.id)===i)i.rainbowEvidence=e});modal.close();tip(good.length+' bordure(s) enregistrée(s)')};
 modal.scrollTop=0;
}

const potentialText=i=>({needs:'Aptitudes potentielles à améliorer',done:'Aptitudes potentielles maximisées',na:'Aptitudes potentielles non applicables'})[i.potentialStatus]||(rainbowInferred(i)?'Aptitudes maximisées déduites (bordure arc-en-ciel)':i.rainbowEvidence==='uncertain'?'Aptitudes inconnues · bordure à vérifier':'Aptitudes potentielles inconnues');
const llbCompleted=i=>!!i&&((Number.isInteger(i.llbStage)&&i.llbStage===5)||i.llbStatus==='done'||i.llbStatus==='na');
const potentialCompleted=i=>!!i&&['done','na'].includes(i.potentialStatus);
const llbProbableComplete=i=>!!i&&(!i.llbStatus||i.llbStatus==='unknown')&&!Number.isInteger(i.llbStage)&&llbEstimate(i).min===5;
const sellReason=i=>i&&potentialCompleted(i)&&llbCompleted(i)?'LLB et aptitudes déclarés terminés':i&&potentialCompleted(i)&&llbProbableComplete(i)?'Aptitudes terminées ; LLB5 déduit à confirmer':rainbowInferred(i)&&llbCompleted(i)?'Aptitudes déduites de la bordure ; LLB terminé':rainbowInferred(i)&&llbProbableComplete(i)?'Aptitudes et LLB5 déduits : à confirmer':'';
const needsPower=i=>i&&(i.llbStatus==='needs'||i.potentialStatus==='needs');
function llbValue(i){return Number.isInteger(i.llbStage)?String(i.llbStage):i.llbStatus||'unknown'}
const llbChoices={unknown:'Inconnu','0':'LLB 0 (contrôlé)','1':'LLB 1 (contrôlé)','2':'LLB 2 (contrôlé)','3':'LLB 3 (contrôlé)','4':'LLB 4 (contrôlé)','5':'LLB 5 (contrôlé)',needs:'À améliorer (palier non saisi)',done:'Terminé (palier non saisi)',na:'Non applicable'};
const potentialChoices={unknown:'Inconnues',needs:'À améliorer',done:'Toutes maximisées',na:'Non applicables'};
const colorChoices={unknown:'Indéterminée',red:'MAX rouge',yellow:'MAX jaune'};
function choices(opts,selected,keep=false){
 let list=Object.entries(opts);if(keep)list=[['keep','Conserver la valeur actuelle'],...list];
 return list.map(([k,t])=>'<option value="'+E(k)+'" '+(k===selected?'selected':'')+'>'+E(t)+'</option>').join('')
}
function setLLB(i,v){
 if(v==='keep')return;
 if(/^[0-5]$/.test(v)){i.llbStage=+v;i.llbStatus=+v===5?'done':'needs'}
 else{delete i.llbStage;i.llbStatus=Object.hasOwn(llbChoices,v)?v:'unknown'}
}
function setObservedLevel(i,v,color='unknown'){
 let old=i.level;v=String(v).trim().toUpperCase();
 if(v!==old){i.level=v;i.levelStatus='manual';i.levelCandidate='';i.levelConfidence=null;delete i.levelColor;delete i.levelColorFor;delete i.levelColorSource}
 if(v==='MAX'&&color!=='keep'){
   if(color==='red'||color==='yellow'){if(i.levelColor!==color||i.levelColorFor!=='MAX'){i.levelColor=color;i.levelColorFor='MAX';i.levelColorSource='manual'}}
   else{delete i.levelColor;delete i.levelColorFor;delete i.levelColorSource}
 }else if(v!=='MAX'){delete i.levelColor;delete i.levelColorFor;delete i.levelColorSource}
}
function validObservedLevel(v){return v===''||/^MAX$/i.test(v)||/^\d{1,3}$/.test(v)&&+v>=1&&+v<=150}
function maxColor(pixels,p){
 if(!p||p.score<.60)return 'unknown';
 let red=0,gold=0;
 for(let y=p.y+1;y<p.y+11&&y<96;y++)for(let x=p.x+23;x<p.x+54&&x<96;x++){
   if(x<0||y<0)continue;let j=(y*96+x)*4,r=pixels[j],g=pixels[j+1],b=pixels[j+2];
   if(r>135&&r-g>47&&r-b>33&&g-b<60)red++;
   if(r>145&&g>115&&r-g<65&&g-b>28)gold++;
 }
 let ratio=(red-gold)/(red+gold+1);return red+gold>=60&&ratio>=.35?'red':red+gold>=60&&ratio<=-.35?'yellow':'unknown'
}
async function inspectMaxColor(i){
 if(!HAS_LEVEL_MODEL)return "unknown";
 try{let im=new Image();im.src=i.pic;await im.decode();let c=document.createElement('canvas');c.width=c.height=96;let ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(im,0,0,96,96);let px=ctx.getImageData(0,0,96,96).data;let prefix=lvPrefix(lvPlanes(px));return maxColor(px,prefix)}catch{return 'unknown'}
}
async function analyzeLLB(){
 if(queue.length)return;
 let todo=state.items.filter(i=>i.pic&&i.kind==='Box'&&i.level.toUpperCase()==='MAX'&&i.levelStatus!=='manual'&&!(i.levelColorFor==='MAX'&&['red','yellow'].includes(i.levelColor)));
 let numeric=state.items.filter(i=>/^\d+$/.test(i.level)&&llbEstimate(i).min!==null).length;
 if(!HAS_LEVEL_MODEL){tip('Modèle visuel absent. Les indices numériques restent disponibles.');return}if(!todo.length){tip(numeric+' indices numériques ; couleurs MAX déjà lues ou à saisir manuellement.');return}
 let results=[],stop=false;modal.innerHTML='<h2>Analyser les couleurs de Lv.MAX</h2><p>Les portraits d’origine sont conservés. Une couleur lue est un indice, jamais une validation du LLB ou des aptitudes potentielles.</p><progress id="colorProgress" max="'+todo.length+'" value="0" style="width:100%"></progress><p id="colorCount"></p><button id="colorStop">Arrêter</button>';
 modal.showModal();$('colorStop').onclick=()=>stop=true;modal.oncancel=e=>{e.preventDefault();stop=true};
 for(let j=0;j<todo.length&&!stop;j++){let i=todo[j],c=await inspectMaxColor(i);results.push([i,c]);$('colorProgress').value=j+1;$('colorCount').textContent=(j+1)+' / '+todo.length;if(j%4===0)await new Promise(r=>setTimeout(r,0))}
 modal.oncancel=null;
 let good=results.filter(([,c])=>c!=='unknown');
 modal.innerHTML='<h2>'+good.length+' couleurs à ajouter</h2><p>'+good.filter(([,c])=>c==='red').length+' MAX rouges · '+good.filter(([,c])=>c==='yellow').length+' MAX jaunes · '+(results.length-good.length)+' non déterminées. Les indices numériques sont calculés automatiquement. Les LLB saisis restent inchangés.</p><div class="row"><button id="colorCancel">Annuler</button><button class="primary" id="colorApply">Valider les couleurs</button></div>';
 $('colorCancel').onclick=()=>modal.close();$('colorApply').onclick=()=>{change(()=>{for(let [i,c] of good){i.levelColor=c;i.levelColorFor='MAX';i.levelColorSource='capture'}});modal.close();tip(good.length+' couleurs ajoutées')}
}
let sourcePortraits=false;
function itemPortrait(i){
 if((!sourcePortraits||!i.pic)&&i.num&&catalogue[i.num]){
  let key=i.num.padStart(4,'0');
  if(patch[key]||atlas.pics[key])return portrait(i.num);
 }
 return i.pic?'<img loading="lazy" src="'+i.pic+'" alt="Capture d’origine">':sourcePicture(i);
}
const snapshotKeys=['level','levelStatus','levelCandidate','levelConfidence','levelColor','levelColorFor','levelColorSource','llbStatus','llbStage','potentialStatus','max'];
function targetSnapshot(i){return Object.fromEntries(snapshotKeys.filter(k=>Object.hasOwn(i,k)).map(k=>[k,i[k]]))}
function snapshotApply(i,fields){for(let k of snapshotKeys){if(Object.hasOwn(fields,k))i[k]=fields[k];else delete i[k]}}
const historyName={power:'Renforcement',sell:'Vente',remove:'Retrait local'};
function recordMaintenance(action,removed,target=null,before=null){
 // L’inventaire contient seulement les exemplaires actifs. Les éléments archivés sont hors compte.
 const archive=removed.map(i=>({index:state.items.indexOf(i),item:structuredClone(i)}));
 if(!state.maintenanceLog)state.maintenanceLog=[];
 state.maintenanceLog.push({action,date:new Date().toISOString(),target:target?{id:target.id,num:target.num,name:target.name,before,after:targetSnapshot(target)}:null,removed:archive});
 let ids=new Set(removed.map(i=>i.id));state.items=state.items.filter(i=>!ids.has(i.id))
}
function maintenanceSources(row,action){return row?[...row.donors,...row.uncertain,...(action==='power'?row.reserved.filter(x=>x.reserveMissing&&!x.crossBranch):[])]:[]}
function maintenanceDialog(id,action){
 const target=find(id);if(!target||!['power','sell'].includes(action))return;
 let row=buildRecommendations(state.items,catalogue,evolutionGraph).rows.find(r=>r.target?.id===id);
 if(!row)return;
 let sources=maintenanceSources(row,action),regular=sources.filter(x=>!x.reserveMissing),optional=sources.filter(x=>x.reserveMissing);
 if(!sources.length){tip('Aucune copie compatible à enregistrer dans cette lignée.');return}
 const power=action==='power',saleHint=sellReason(target);
 function maintenanceCopy(x){return '<label class="maint-copy"><input type="checkbox" data-consumed="'+x.i.id+'" '+(x.reserveMissing?'data-auto-reserve="1"':'')+'>'+sourcePicture(x.i)+'<span><b>'+E(code(x.i))+' · #'+E(x.i.num)+' · Lv. '+E(x.i.level||'?')+'</b><br>'+E(label(x.i))+'<br><small>'+E(x.why)+'</small></span></label>'}
 modal.innerHTML='<div class="row between"><h2>'+(power?'Renforcement effectué':'Vente effectuée')+'</h2><button id="maintCancel">Fermer</button></div><p>À utiliser <b>après</b> l’action dans OPTC. Coche uniquement les exemplaires qui ne figurent plus dans ta box en jeu. Les favoris et unités protégées restent exclus. Une réserve automatique peut être enregistrée après un renforcement réellement effectué.</p><div class="rec-target">'+itemPortrait(target)+'<div><b>'+E(code(target))+' · '+E(label(target))+'</b><br><small>'+E(llbText(target))+' · '+E(potentialText(target))+'</small></div></div>'+
 (!power&&!saleHint&&!target.max?'<div class="note">La vente n’est pas encore recommandée par les données de cette cible : vérifie que tu as bien vendu ces copies en jeu.</div>':'')+
 '<h3>Copies effectivement '+(power?'consommées':'vendues')+'</h3><div class="maint-list">'+regular.map(maintenanceCopy).join('')+'</div>'+ (optional.length?'<details><summary>Réserves automatiques pour une évolution absente ('+optional.length+')</summary><div class="note">Ces copies ne sont pas bloquées dans OPTC. Si tu as déjà consommé l’une d’elles, tu peux l’enregistrer ici. La forme alternative peut rester absente de ta collection.</div><div class="maint-list">'+optional.map(maintenanceCopy).join('')+'</div><label class="row foot"><input id="maintReserveConfirmed" type="checkbox"> Je confirme que les réserves cochées ont été consommées dans le jeu.</label></details>':'')+
 (power?'<h3>Mettre à jour la cible (facultatif)</h3><label>Nouveau niveau observé<input id="maintLevel" placeholder="Conserver : '+E(target.level||'inconnu')+'"></label><label>LLB contrôlé<select id="maintLLB">'+choices(llbChoices,'keep',true)+'</select></label><label>Aptitudes potentielles<select id="maintPotential">'+choices(potentialChoices,'keep',true)+'</select></label><label>Améliorations utiles globales<select id="maintOverall">'+choices({yes:'Terminées',no:'Pas terminées'},'keep',true)+'</select></label>':'')+
 '<label class="row foot"><input type="checkbox" id="maintConfirmed"> J’ai déjà effectué cette action dans OPTC.</label><div class="row between"><small id="maintCount">0 copie sélectionnée</small><button class="primary" id="maintSave" disabled>Enregistrer dans ma box</button></div>';
 function update(){let n=modal.querySelectorAll('[data-consumed]:checked').length;$('maintCount').textContent=n+' copie(s) sélectionnée(s)';$('maintSave').disabled=!n||!$('maintConfirmed').checked||(!!modal.querySelector('[data-auto-reserve]:checked')&&!$('maintReserveConfirmed')?.checked)}
 modal.onchange=update;$('maintCancel').onclick=()=>{modal.onchange=null;modal.close()};
 $('maintSave').onclick=()=>{
  const selected=[...modal.querySelectorAll('[data-consumed]:checked')].map(e=>Number(e.dataset.consumed));
  const live=buildRecommendations(state.items,catalogue,evolutionGraph).rows.find(r=>r.target?.id===id),allowed=new Set(maintenanceSources(live,action).map(x=>x.i.id)),copies=selected.map(find);
  if(!$('maintConfirmed').checked||(selected.some(n=>live?.reserved.some(x=>x.i.id===n))&&!$('maintReserveConfirmed')?.checked)||!selected.length||copies.some((i,j)=>!i||!allowed.has(selected[j]))||new Set(selected).size!==selected.length){alert('Les copies ont changé. Rouvre la lignée pour vérifier.');return}
  let lvl=power?$('maintLevel').value.trim().toUpperCase():'';
  if(power&&!validObservedLevel(lvl)){alert('Saisis un niveau de 1 à 150, MAX, ou laisse vide.');return}
  let before=power?targetSnapshot(target):null;
  let c='keep';
  if(!confirm((power?'Enregistrer le renforcement':'Enregistrer la vente')+' de '+selected.length+' copie(s) ('+copies.map(code).join(', ')+') dans l’inventaire local ?'))return;
  change(()=>{if(power){
    if(lvl||c!=='keep')setObservedLevel(target,lvl||target.level,c==='keep'&&lvl&&lvl!==target.level?'unknown':c);
    setLLB(target,$('maintLLB').value);if($('maintPotential').value!=='keep')target.potentialStatus=$('maintPotential').value;if($('maintOverall').value!=='keep')target.max=$('maintOverall').value==='yes';
  }recordMaintenance(action,copies,power?target:null,before)});
  modal.onchange=null;modal.close();tip(selected.length+' copie(s) archivée(s), inventaire recalculé')
 };
 modal.showModal();modal.scrollTop=0;update();
}
function canRestoreLast(){
 const entry=state.maintenanceLog?.at(-1);if(!entry)return false;
 const seen=new Set(state.items.map(i=>i.id)),batches=new Set(state.batches.map(b=>b.id));
 if(entry.removed.some(x=>seen.has(x.item.id)||!batches.has(x.item.batch)))return false;
 if(entry.target){const t=find(entry.target.id);if(!t||t.num!==entry.target.num||JSON.stringify(targetSnapshot(t))!==JSON.stringify(entry.target.after))return false}
 return true;
}
function restoreLastMaintenance(){
 if(!canRestoreLast()){alert('Le dernier mouvement ne peut plus être annulé sans écraser d’autres modifications. Utilise une sauvegarde précédente ou corrige la fiche.');return}
 const e=state.maintenanceLog.at(-1);
 if(!confirm('Annuler le dernier mouvement dans Grand Large uniquement ? N’effectue pas cette action si les copies sont toujours absentes du jeu.'))return;
 change(()=>{if(e.target)snapshotApply(find(e.target.id),e.target.before);for(let x of [...e.removed].sort((a,b)=>a.index-b.index))state.items.splice(Math.min(x.index,state.items.length),0,x.item);state.maintenanceLog.pop()});tip('Mouvement annulé dans la box locale')
}
function showMaintenance(){
 const log=state.maintenanceLog||[];
 main.innerHTML='<div class="panel"><div class="eyebrow">Mise à jour de la box</div><h2>Journal des opérations</h2><p>Les actions effectuées dans le jeu sont enregistrées ici, sans toucher à OPTC. Les exemplaires retirés sont archivés et ne comptent plus dans la box. Les imports partiels ne suppriment jamais une unité par absence.</p><div class="row"><button data-go="5" class="primary">Aller au renforcement</button><button data-restore-last="1" '+(canRestoreLast()?'':'disabled')+'>Annuler le dernier mouvement enregistré</button></div><div class="rec-summary"><div><b>'+log.filter(e=>e.action==='power').reduce((n,e)=>n+e.removed.length,0)+'</b><small>Places libérées par renforcement déclaré</small></div><div><b>'+log.filter(e=>e.action==='sell').reduce((n,e)=>n+e.removed.length,0)+'</b><small>Places libérées par vente déclarée</small></div><div><b>'+log.filter(e=>['power','sell'].includes(e.action)).reduce((n,e)=>n+e.removed.length,0)+'</b><small>Total des places libérées journalisées</small></div><div><b>'+log.filter(e=>e.action==='remove').reduce((n,e)=>n+e.removed.length,0)+'</b><small>Retraits locaux (hors gain vérifié)</small></div></div><p>'+log.length+' mouvement(s). Les gains sont cumulés, pas le solde de places disponibles : tirages et matériaux peuvent aussi modifier l’occupation.</p>'+
 (log.length?[...log].reverse().map(e=>'<article class="rec-card"><div class="row between"><h3>'+E(historyName[e.action])+' · '+e.removed.length+' copie(s)</h3><small>'+E(new Date(e.date).toLocaleString('fr-FR'))+'</small></div>'+(e.target?'<p>Cible '+E('P'+String(e.target.id).padStart(4,'0'))+' · '+E(e.target.name)+' · #'+E(e.target.num)+'</p>':'')+'<details><summary>Exemplaires archivés</summary><ul>'+e.removed.map(x=>'<li>'+E(code(x.item))+' · #'+E(x.item.num)+' · '+E(label(x.item))+' · Lv. '+E(x.item.level||'?')+'</li>').join('')+'</ul></details></article>').join(''):'<p>Aucun mouvement enregistré. Après une fusion ou une vente en jeu, ouvre la lignée dans Renforcement.</p>')+'</div>';
}

const validNum=(i,cat)=>/^\d+$/.test(i.num)&&Object.hasOwn(cat,i.num);
function familyKey(i,cat=catalogue){return validNum(i,cat)?String(cat[i.num][3]):/^[1-9]\d*$/.test(i.num)?'manual:'+i.num:''}
function recLevel(i){return /^\d+$/.test(i.level)&&+i.level>0?+i.level:null}
function rarityRank(v){return ({'2':2,'3':3,'4':4,'4+':4.5,'5':5,'5+':5.5,'6':6,'6+':6.5})[v?.[2]]||0}
function recGraph(text,cat){
 const graph={};
 for(let [,a,targets] of text.replace(/\/\/[^\n]*/g,'').matchAll(/(\d+):\s*\{\s*evolution:\s*(\d+|\[[^\]]+\])/g)){
   const b=(targets.match(/\d+/g)||[]).filter(n=>cat[a]&&cat[n]&&cat[a][3]===cat[n][3]);if(b.length)graph[a]=[...new Set(b)]
 }
 return graph;
}
// Règles personnelles de conservation, modifiables sans toucher aux exemplaires.
const DEFAULT_FORM_POLICY=Object.freeze({});
const formPolicyText={auto:'Règle générale (à arbitrer si branche ordinaire)',keep:'Réserver cette forme',release:'Ne pas réserver cette forme'};
function migrateV8(s){s.formPolicy={...DEFAULT_FORM_POLICY,...s.formPolicy};return s}
function ruleFor(num,policies=state.formPolicy||{}){return policies[num]??DEFAULT_FORM_POLICY[num]??'auto'}
function formPolicyControls(r){
 const nums=new Set([...r.reserved.map(x=>x.i.num),...r.missingAlt,...(r.policyForms||[]),...r.all.filter(i=>i.num!==r.target?.num&&catalogue[i.num]).map(i=>i.num)]);
 if(!nums.size)return '';
 return '<details class="form-rules" open><summary>Conservation des formes : tes règles</summary><p>Une règle concerne le numéro OPTC, pas une copie en particulier. Un favori ou une réservation locale reste prioritaire.</p>'+
 [...nums].map(n=>'<label class="form-rule"><span><b>#'+E(n)+'</b> · '+E(catalogue[n]?.[0]||'Forme')+' · '+E(catalogue[n]?.[2]||'?')+'★ · '+r.all.filter(i=>i.num===n).length+' en box</span><select data-form-policy="'+E(n)+'" aria-label="Règle de conservation du numéro '+E(n)+'">'+choices(formPolicyText,ruleFor(n))+'</select></label>').join('')+'</details>'
}
function buildRecommendations(items,cat,graph,policies=state.formPolicy||{}){
 // Missing records may be grouped by exactly the same manually entered number only.
 cat={...cat};for(const i of items)if(/^[1-9]\d*$/.test(i.num)&&!Object.hasOwn(cat,i.num))cat[i.num]=[i.name||('#'+i.num),'','?','manual:'+i.num];
 const families=new Map(),catalogFamilies=new Map(),unidentified=[];
 for(const [num,c] of Object.entries(cat)){let f=String(c[3]);if(!catalogFamilies.has(f))catalogFamilies.set(f,[]);catalogFamilies.get(f).push(num)}
 for(const i of items){const f=familyKey(i,cat);if(!f){unidentified.push(i);continue}if(!families.has(f))families.set(f,[]);families.get(f).push(i)}
 const reachCache=new Map();
 function reaches(from,to){
   if(from===to)return true;
   if(!reachCache.has(from)){let seen=new Set(),pending=[from];while(pending.length){let n=pending.pop();for(let x of graph[n]||[]){if(!seen.has(x)&&cat[x]&&cat[from]&&cat[x][3]===cat[from][3]){seen.add(x);pending.push(x)}}}reachCache.set(from,seen)}
   return reachCache.get(from).has(to);
 }
 const rows=[];
 for(const [key,all] of families){
   const favs=all.filter(i=>i.star),confirmed=favs.filter(favoriteChecked),explicit=all.filter(i=>i.powerTarget===true);
   const other=all.filter(i=>!i.star),owned=new Set(all.map(i=>i.num)),forms=catalogFamilies.get(key)||[];
   const sixes=forms.filter(n=>['6','6+'].includes(cat[n][2]));
   const terminals=forms.filter(n=>!(graph[n]||[]).some(x=>cat[x]&&cat[x][3]===key));
   const alternatives=new Set(sixes.some(n=>cat[n][2]==='6+')&&sixes.length>1?sixes:[]);
   // Les branches terminales ordinaires de faible rareté restent à arbitrer ; seules les variantes significatives sont réservées d’office.
   if(terminals.length>1)for(let n of terminals)if(rarityRank(cat[n])>=5)alternatives.add(n);
   for(let n of forms){if(ruleFor(n,policies)==='keep')alternatives.add(n);else if(ruleFor(n,policies)==='release')alternatives.delete(n);}
   const altOwned=[...alternatives].filter(n=>owned.has(n));
   const missingAlt=[...alternatives].filter(n=>!owned.has(n)&&ruleFor(n,policies)!=='release');
   const isDifferentAlternative=(a,b)=>a!==b&&alternatives.has(a)&&alternatives.has(b);
   let target=null,reason='',choose=false;
   let options=confirmed.length?confirmed:favs;
   if(explicit.length===1){target=explicit[0];reason='Cible choisie par toi'}
   else if(explicit.length>1){choose=true;reason='Plusieurs cibles désignées : choisir une cible'}
   else if(options.length){
     // Une forme alternative déjà possédée n’est jamais réputée inférieure.
     const distinct=[...new Set(options.map(i=>i.num))];
     const bestForms=distinct.filter(n=>!distinct.some(m=>m!==n&&reaches(n,m)&&!isDifferentAlternative(n,m)));
     if(bestForms.length!==1){choose=true;reason='Plusieurs formes favorites utiles : choisis laquelle renforcer'}
     else{
       let prefs=options.filter(i=>i.num===bestForms[0]);
       if(prefs.length===1){target=prefs[0];reason=distinct.length>1?'Favori évolué de la lignée':'Seul favori de cette forme'}
       else {
         const locks=prefs.filter(i=>i.lock||i.max);
         if(locks.length===1){target=locks[0];reason='Exemplaire protégé ou améliorations déclarées terminées'}
         else {
           if(locks.length) prefs=locks;
           const numeric=prefs.filter(i=>recLevel(i)!==null).sort((a,b)=>recLevel(b)-recLevel(a));
           const maxes=prefs.filter(i=>i.level.toUpperCase()==='MAX');
           if(!maxes.length&&numeric.length===prefs.length&&numeric.length>1&&recLevel(numeric[0])>recLevel(numeric[1])){target=numeric[0];reason='Favori au niveau numérique le plus élevé'}
           else if(maxes.length===1&&prefs.every(i=>i===maxes[0]||recLevel(i)===1)){target=maxes[0];reason='Favori Lv.MAX face à des copies Lv.1 (plafond non déduit)'}
           else{choose=true;reason='Favoris à départager (niveau ou améliorations à vérifier)'}
         }
       }
     }
   }else reason='Aucun favori identifié : vérifier la nouvelle acquisition';
   const donors=[],reserved=[],protectedCopies=[],uncertain=[];
   if(target){
     const targetsMissing=missingAlt.filter(n=>n!==target.num);
     let possible=[];
     for(const i of all){
       if(i===target)continue;
       if(i.star||i.lock||i.max||i.powerTarget){protectedCopies.push({i,why:i.lock?'Réservation locale':i.max?'Améliorations déclarées terminées':i.powerTarget?'Autre cible personnelle':favoriteText(i)});continue}
       let formRule=ruleFor(i.num,policies),crossBranch=false;
       if(i.num!==target.num){
         if(formRule==='keep'){reserved.push({i,why:'Forme réservée selon ta règle personnelle'});continue}
         if(isDifferentAlternative(i.num,target.num)||!reaches(i.num,target.num)){
           if(formRule==='release'){crossBranch=true}
           else {reserved.push({i,why:isDifferentAlternative(i.num,target.num)?'Forme alternative significative à préserver':reaches(target.num,i.num)?'Forme plus évoluée à préserver':'Branche ordinaire ou non démontrée : à arbitrer'});continue}
         }
       }
       possible.push({i,why:i.num===target.num?'Même numéro OPTC':crossBranch?'Branche de la même lignée non réservée · compatibilité à confirmer en jeu':'Pré-évolution de la cible (chemin catalogue)',exact:i.num===target.num,crossBranch})
     }
     // Each absent alternative needs a separate possible copy. Never count one donor twice.
     const reservedIds=new Set(),matched=new Map();
     const possibleSorted=[...possible].sort((a,b)=>rarityRank(cat[b.i.num])-rarityRank(cat[a.i.num])||(recLevel(b.i)||0)-(recLevel(a.i)||0)||a.i.id-b.i.id);
     function reserveFor(n,seen){
       for(const x of possibleSorted){if(seen.has(x.i.id)||!reaches(x.i.num,n))continue;seen.add(x.i.id);
         if(!matched.has(x.i.id)||reserveFor(matched.get(x.i.id).n,seen)){matched.set(x.i.id,{x,n});return true}
       }return false;
     }
     for(const n of targetsMissing)reserveFor(n,new Set());
     for(const {x,n} of matched.values()){reservedIds.add(x.i.id);reserved.push({...x,reserveMissing:n,why:'Réserve possible pour une forme alternative absente (#'+n+')'})}
     for(const x of possible){if(reservedIds.has(x.i.id))continue;
       if(x.i.identityStatus==='first-choice'){uncertain.push({...x,why:x.why+' · Identification auto à contrôler'});continue}
       if(!favoriteChecked(x.i)){uncertain.push({...x,why:x.why+' · favori non vérifié'});continue}
       // Niveau élevé ou caché : investissement potentiel, à vérifier séparément.
       if(recLevel(x.i)!==1||rainbowInferred(x.i)||potentialCompleted(x.i)&&x.i.potentialStatus==='done'){uncertain.push({...x,why:x.why+' · niveau différent de 1 ou illisible'});continue}
       donors.push(x)
     }
   }
   const mixed=favs.length>0&&other.length>0;
   let sale=sellReason(target);let category=!favs.length&&!explicit.length?'new':choose?'choose':sale&&(donors.length||uncertain.length)?'sale':target?.max?'done':donors.length||uncertain.length?'potential':reserved.length||altOwned.length>1?'forms':'protected';
   if(all.length===1&&!explicit.length&&favs.length)continue;
   rows.push({key,all,favs,confirmed,other,target,reason,choose,donors,reserved,protectedCopies,uncertain,altOwned,missingAlt,policyForms:forms.filter(n=>ruleFor(n,policies)!=='auto'),category,mixed,sale,
   sort:(!sale&&!target?.max&&needsPower(target)?10000:0)+(target?.powerTarget?5000:0)+donors.length*20+uncertain.length*5+(target?rarityRank(cat[target.num]):0)});
 }
 rows.sort((a,b)=>b.sort-a.sort||b.other.length-a.other.length||a.key.localeCompare(b.key,'fr',{numeric:true}));
 return {rows,unidentified};
}
// Grand Large — version datée, entretien contrôlé et sauvegarde sans perte de métadonnées.
const APP_VERSION='2026.12.28-03';
let recLayout='mosaic',recSize=20,recVisible=[];try{let view=localStorage.getItem('grandLargeRecLayout');if(['mosaic','compact','detailed'].includes(view))recLayout=view;let n=+localStorage.getItem('grandLargeRecSize');if([10,20,40].includes(n))recSize=n}catch{}
function pager(p,last){return last?'<div class="row page paging"><button data-page="-1" '+(!p?'disabled':'')+'>← Précédent</button><span>'+ (p+1)+' / '+(last+1)+'</span><button data-page="1" '+(p===last?'disabled':'')+'>Suivant →</button></div>':''}
function miniTile(i){return '<button class="mini-unit" data-edit="'+i.id+'" title="'+E(label(i))+'">'+itemPortrait(i)+'<span><b data-no-i18n>'+E(code(i))+' · #'+E(i.num||'?')+'</b><small>'+E(i.level?'Lv. '+i.level:'Lv. ?')+(i.star?' · ★':'')+'</small></span></button>'}
function compactSection(title,entries,always=false){
 if(!entries.length)return '';
 return '<details class="compact-group" '+(always?'open':'')+'><summary>'+title+' ('+entries.length+')</summary><div class="mini-grid">'+entries.map(x=>'<div class="mini-entry">'+miniTile(x.i)+'<small>'+E(x.why)+'</small></div>').join('')+'</div></details>'
}
function compactCard(r){
 let lead=r.target||r.favs[0]||r.all[0],labelText=E(label(lead)),tag=({potential:'Renforcement à vérifier',choose:'Cible à choisir',new:'À identifier comme favori',done:'Cible terminée',sale:'Surplus : vente à envisager',forms:'Formes à préserver',protected:'Copies protégées'})[r.category];
 let options=r.all.filter(i=>i.star||i===r.target||!r.favs.length);
 let controls=formPolicyControls(r);if(controls)controls=controls.replace('<details class="form-rules" open>','<details class="form-rules">');
 let actions=r.target&&maintenanceSources(r,'power').length?'<div class="compact-actions"><button class="primary" data-maint="power" data-id="'+r.target.id+'">Renforcement effectué</button>'+(maintenanceSources(r,'sell').length?'<button data-maint="sell" data-id="'+r.target.id+'">Vente effectuée</button>':'')+'</div>':'';
 let line=r.target?'<div class="compact-target">'+miniTile(r.target)+'<div class="compact-target-info"><b data-no-i18n>'+labelText+'</b><small>'+E(llbText(r.target))+' · '+E(potentialText(r.target))+'</small><small>'+E(r.reason)+(r.sale?' · '+E(r.sale):'')+'</small></div>'+actions+'</div>':'<p class="compact-reason">'+E(r.reason)+'</p>';
 return '<article class="rec-card condensed"><div class="rec-top"><h3><span data-no-i18n>'+labelText+'</span> · '+E('famille #'+r.key)+'</h3><span class="tag '+(r.category==='potential'?'':'amber')+'">'+E(tag)+'</span><span class="compact-count">'+r.all.length+' exemplaires · '+r.donors.length+' à examiner · '+r.reserved.length+' à préserver</span></div>'+line+
 compactSection(r.category==='sale'?'Surplus Lv.1 à examiner pour la vente':'Copies Lv.1 non favorites à vérifier',r.donors,true)+compactSection('Contrôle supplémentaire',r.uncertain)+compactSection('Réserves et autres formes à arbitrer',r.reserved)+compactSection('Copies protégées ou favorites',r.protectedCopies)+controls+
 '<details class="compact-group" '+(!r.target?'open':'')+'><summary>Choisir la cible · '+options.length+' choix</summary><div class="mini-grid">'+options.map(i=>'<div class="mini-entry">'+miniTile(i)+'<small>'+E(favoriteText(i))+'</small><button data-target="'+i.id+'" class="'+(i.powerTarget?'primary':'')+'">'+(i.powerTarget?'Cible choisie ✓':'Choisir cette cible')+'</button></div>').join('')+'</div></details>'+
 (!r.target&&r.favs.length?compactSection('Autres exemplaires',r.other.map(i=>({i,why:favoriteText(i)}))):'')+
 '</article>'
}
function groupReview(){
 let list=recVisible.filter(r=>r.target&&r.mixed).map(r=>r.target);
 if(!list.length){tip('Aucune cible dans ce filtre.');return}
 modal.classList.add('wide');if(!modal.open)modal.showModal();
 modal.innerHTML='<div class="row between"><h2>Contrôle groupé</h2><button id="grClose">Fermer</button></div><p>Renseigne uniquement les valeurs contrôlées dans le jeu. Les informations inconnues et les autres champs sont conservés si tu ne les modifies pas.</p><div class="row"><input id="grQuery" placeholder="Nom, numéro ou repère"><label><input id="grUnknown" type="checkbox" checked> Informations manquantes uniquement</label></div><small id="grCount"></small><div class="group-review-list" id="grRows"></div><div class="row between"><small id="grChanges">0 modification</small><button class="primary" id="grApply">Enregistrer les modifications</button></div>';
 let edits=new Map();
 function draw(){
  let q=$('grQuery').value.toLowerCase(),unknown=$('grUnknown').checked;
  let visible=list.filter(i=>(!q||[i.name,code(i),i.num].join(' ').toLowerCase().includes(q))&&(!unknown||!i.llbStatus||i.llbStatus==='unknown'||!i.potentialStatus||i.potentialStatus==='unknown'||edits.has(i.id)));
  $('grCount').textContent=visible.length+' cible(s)';
  $('grRows').innerHTML=visible.map(i=>{let e=edits.get(i.id)||{};
   return '<div class="group-review-row">'+miniTile(i)+'<div><b data-no-i18n>'+E(label(i))+'</b><small>'+E(llbEstimate(i).text)+'</small>'+(rainbowLabel(i)?'<small>'+E(rainbowLabel(i))+'</small>':'')+'</div><label>LLB<select data-gr-id="'+i.id+'" data-gr-field="llb">'+choices(llbChoices,e.llb??llbValue(i))+'</select></label><label>Aptitudes potentielles<select data-gr-id="'+i.id+'" data-gr-field="pa">'+choices(potentialChoices,e.pa??(i.potentialStatus||'unknown'))+'</select></label></div>'
  }).join('')||'<p>Aucune cible dans ce filtre.</p>';
  $('grChanges').textContent=edits.size+' fiche(s) modifiée(s)';$('grApply').disabled=!edits.size
 }
 $('grQuery').oninput=draw;$('grUnknown').onchange=draw;
 $('grRows').onchange=e=>{let i=find(+e.target.dataset.grId),k=e.target.dataset.grField;if(!i||!k)return;let v=e.target.value,entry=edits.get(i.id)||{},old=k==='llb'?llbValue(i):i.potentialStatus||'unknown';if(v===old)delete entry[k];else entry[k]=v;if(Object.keys(entry).length)edits.set(i.id,entry);else edits.delete(i.id);$('grChanges').textContent=edits.size+' fiche(s) modifiée(s)';$('grApply').disabled=!edits.size};
 $('grRows').onclick=e=>{let btn=e.target.closest('[data-edit]');if(btn){tip('Utilise les champs de la liste pour ce contrôle groupé.')}};
 $('grClose').onclick=()=>modal.close();
 $('grApply').onclick=()=>{if(!edits.size)return;const n=edits.size;change(()=>{for(let [id,e] of edits){let i=find(id);if(!i)continue;if(e.llb!==undefined)setLLB(i,e.llb);if(e.pa!==undefined)i.potentialStatus=e.pa}});modal.close();tip(n+' fiche(s) actualisée(s)')};
 draw();
}
// Nouvelles captures : préparer un lot différentiel et le valider explicitement.
let reconcileMode=false,reconcileBatches=[],reconcileRows=[],reconcilePage=0,reconcileSearch='',reconcileFilter='all';
function prepareReconciliation(batches,items){
 let observed=batches.flatMap((b,k)=>b.items.map(i=>({i,b,k,action:'skip'}))),numCounts=new Map(),existing=new Map();
 let ownedFamilies=new Set(items.map(i=>familyKey(i)).filter(Boolean));
 for(let r of observed){let n=r.i.num;if(n)numCounts.set(n,(numCounts.get(n)||0)+1)}
 for(let i of items){if(!i.num)continue;if(!existing.has(i.num))existing.set(i.num,[]);existing.get(i.num).push(i)}
 for(let r of observed){
  let n=r.i.num;let candidates=n?existing.get(n)||[]:[];r.candidates=candidates;
  let old=candidates[0],lower=old&&((recLevel(old)!==null&&recLevel(r.i)!==null&&recLevel(r.i)<recLevel(old))||(old.level==='MAX'&&recLevel(r.i)!==null)),starConflict=old&&favoriteChecked(old)&&favoriteChecked(r.i)&&old.star!==r.i.star;
  if(n&&r.i.auto&&numCounts.get(n)===1&&candidates.length===1&&!lower&&!starConflict){r.action='match:'+old.id;r.reason='Numéro unique : rapprochement proposé'}
  else if(!n)r.reason='Numéro incertain : à contrôler';
  else if(!candidates.length){
   // A new catalog form can be an evolution of a copy already owned. Only propose
   // a distinct addition when the form and its evolution family are both absent.
   const family=familyKey(r.i);
   if(r.i.auto&&family&&numCounts.get(n)===1&&!ownedFamilies.has(family)){
    r.action='add';r.reason='Nouvelle lignée : ajout proposé, à confirmer'
   }else r.reason='Numéro absent : ajout ou évolution à confirmer';
  }
  else if(lower||starConflict)r.reason='Valeurs différentes : choisir la copie exacte';
  else r.reason='Plusieurs exemplaires ou observations : choix manuel';
 }
 return observed
}
function stageReconciliation(chosen,f,key){
 for(let v of chosen){let h=suggest(v);if(h.good)assign(v,h.id)}
 reconcileBatches.push({file:f.name,date:new Date().toISOString(),hash:filehash,key,grid:{...grid},items:chosen,overlapExcluded:Array.from({length:overlap},(_,k)=>skips.has(k)).filter(Boolean).length});
}
function startReconcileReview(){
 modal.classList.add('wide');reconcileRows=prepareReconciliation(reconcileBatches,state.items);reconcilePage=0;reconcileSearch='';reconcileFilter='all';
 if(!reconcileRows.length){tip('Aucune capture à actualiser.');return}
 modal.innerHTML='<div class="row between"><h2>Rapprochement des captures</h2><button id="reconcileClose">Annuler</button></div><div class="note">Les identifiants locaux sont conservés. Une capture partielle ne supprime rien. Les numéros uniques et nouvelles lignées sont proposés. Un même numéro peut aussi être une nouvelle copie : vérifie les propositions. Les doublons et évolutions demandent un choix. Aucune modification avant validation.</div><div class="row tools"><input id="reconcileQ" placeholder="Nom, numéro ou capture"><select id="reconcileFilter"><option value="all">Toutes les observations</option><option value="review">À contrôler / ignorées</option><option value="match">Rapprochements choisis</option><option value="add">Nouveaux exemplaires choisis</option></select></div><div id="reconcileCounts"></div><div id="reconcileRows"></div><div class="row between foot"><button id="reconcileClear">Tout ignorer</button><button class="primary" id="reconcileApply">Appliquer les choix</button></div>';
 $('reconcileQ').oninput=e=>{reconcileSearch=e.target.value;reconcilePage=0;reconcileRender()};$('reconcileFilter').onchange=e=>{reconcileFilter=e.target.value;reconcilePage=0;reconcileRender()};
 $('reconcileRows').onchange=e=>{
  let id=e.target.dataset.reconIndex;if(id===undefined)return;let r=reconcileRows[+id];if(!r)return;
  if(e.target.matches('[data-recon-num]')){
    let n=e.target.value.trim();if(n===r.i.num)return;if(n&&!/^[1-9]\d*$/.test(n)){alert('Indique le numéro OPTC en chiffres ou laisse ce champ vide.');e.target.value=r.i.num;return}
    if(n){if(catalogue[n])assign(r.i,n);else{let prior=state.items.find(i=>i.num===n);r.i.num=n;r.i.name=prior?.name||'';r.i.family=prior?.family||''}r.i.auto=false}else{r.i.num='';r.i.name='';r.i.family='';r.i.auto=false}
    r.candidates=state.items.filter(i=>i.num&&i.num===n);r.action='skip';r.reason='Identité saisie : vérifier la copie correspondante';
    // Avoid re-rendering a focused row during its blur/change event.
    let row=e.target.closest('.reconcile-row');let action=row?.querySelector('[data-recon-action]');
    if(action){action.innerHTML=reconcileOptions(r);action.value=r.action}
    let name=row?.querySelector('[data-recon-name]'),reason=row?.querySelector('[data-recon-reason]');if(name)name.textContent=r.i.name||'—';if(reason)reason.textContent=r.reason;row?.querySelector('details')?.remove();reconcileCounts();
  }else if(e.target.matches('[data-recon-action]')){r.action=e.target.value;reconcileCounts()}
 };
 $('reconcileRows').onclick=e=>{let p=e.target.closest('[data-rpage]');if(!p)return;reconcilePage+=+p.dataset.rpage;reconcileRender()};
 $('reconcileClose').onclick=()=>{reconcileRows=[];reconcileBatches=[];modal.close();tip('Rapprochement annulé')};
 $('reconcileClear').onclick=()=>{for(let r of reconcileRows)r.action='skip';reconcileRender()};
 $('reconcileApply').onclick=applyReconciliation;
 modal.showModal();reconcileRender();
}
function reconcileCounts(){
 let a=reconcileRows.filter(r=>r.action.startsWith('match:')).length,b=reconcileRows.filter(r=>r.action==='add').length;
 const excluded=reconcileBatches.reduce((n,b)=>n+(b.overlapExcluded||0),0);
 $('reconcileCounts').innerHTML='<p><b>'+a+'</b> mises à jour · <b>'+b+'</b> ajouts · <b>'+(reconcileRows.length-a-b)+'</b> ignorées. Aucune suppression.</p>'+(excluded?'<small>'+excluded+' cases de recouvrement exclues pendant l’import.</small>':'');$('reconcileApply').disabled=a+b===0;
}
function reconcileOptions(r){return choices({skip:'Ignorer',...Object.fromEntries(r.candidates.map(c=>['match:'+c.id,'Actualiser '+code(c)+' · Lv. '+(c.level||'?')+' · '+(c.star?'★':'—')])),add:'Ajouter un nouvel exemplaire distinct'},r.action)}
function reconcileRender(){
 let q=reconcileSearch.toLowerCase(),f=reconcileFilter;
 let visible=reconcileRows.map((r,j)=>({r,j})).filter(({r})=>(!q||[r.i.name,r.i.num,r.b.file].join(' ').toLowerCase().includes(q))&&(f==='all'||f==='review'&&r.action==='skip'||f==='match'&&r.action.startsWith('match:')||f==='add'&&r.action==='add'));
 let size=15,last=Math.max(0,Math.ceil(visible.length/size)-1);reconcilePage=Math.min(last,Math.max(0,reconcilePage));
 let pag=last?'<div class="row page"><button data-rpage="-1" '+(!reconcilePage?'disabled':'')+'>← Précédent</button>'+(reconcilePage+1)+' / '+(last+1)+'<button data-rpage="1" '+(reconcilePage===last?'disabled':'')+'>Suivant →</button></div>':'';
 $('reconcileRows').innerHTML=pag+'<div class="reconcile-list">'+visible.slice(reconcilePage*size,(reconcilePage+1)*size).map(({r,j})=>{
  let i=r.i;return '<div class="reconcile-row"><img src="'+i.pic+'" alt="Capture"><div><b data-no-i18n data-recon-name>'+E(i.name||'—')+'</b><small data-no-i18n>'+E(r.b.file)+' · '+E(i.pos)+'</small><small>'+E(i.level?'Lv. '+i.level:'Niveau illisible')+' · '+E(favoriteText(i))+'</small><small data-recon-reason>'+E(r.reason)+'</small>'+(r.candidates.length?'<details><summary>Exemplaires existants ('+r.candidates.length+')</summary><div class="reconcile-candidates">'+r.candidates.slice(0,20).map(c=>'<div>'+sourcePicture(c,'reconcile-existing')+'<small data-no-i18n>'+E(code(c))+' · Lv. '+E(c.level||'?')+' · '+(c.star?'★':'—')+'</small></div>').join('')+'</div></details>':'')+'</div><div><label>N° OPTC<input data-recon-index="'+j+'" data-recon-num="1" inputmode="numeric" value="'+E(i.num)+'"></label><label>Action<select data-recon-index="'+j+'" data-recon-action="1">'+reconcileOptions(r)+'</select></label></div></div>'
 }).join('')+'</div>'+pag;
 reconcileCounts()
}
function applyObservation(existing,obs,batch){
 // Garder le repère, les identifiants, les états enregistrés et la provenance initiale.
 existing.pic=obs.pic;existing.sig=obs.sig;delete existing.sourceOmitted;
 if(obs.rainbowEvidence&&obs.rainbowEvidence!=='unreadable')existing.rainbowEvidence=obs.rainbowEvidence;else delete existing.rainbowEvidence;
 existing.lastObserved={file:batch.file,date:batch.date,pos:obs.pos,hash:batch.hash};
 if(obs.level&&['auto','verified','manual'].includes(obs.levelStatus)){
   if(existing.level!==obs.level||existing.levelStatus==='assumed'){existing.level=obs.level;existing.levelStatus=obs.levelStatus;existing.levelConfidence=obs.levelConfidence??null;existing.levelCandidate='';delete existing.levelColor;delete existing.levelColorFor;delete existing.levelColorSource}
   if(obs.levelColorFor==='MAX'&&obs.level==='MAX'&&['red','yellow'].includes(obs.levelColor)){existing.levelColor=obs.levelColor;existing.levelColorFor='MAX';existing.levelColorSource='capture'}
 }
 if(favoriteChecked(obs)){existing.star=obs.star;existing.favoriteStatus=obs.favoriteStatus;existing.favoriteConfidence=obs.favoriteConfidence??null}
}
function applyReconciliation(){
 let chosen=reconcileRows.filter(r=>r.action!=='skip'),matches=new Set(),addRows=[];
 for(let r of chosen){
  if(r.action==='add'){addRows.push(r);continue}
  let id=+r.action.split(':')[1],current=find(id);
  if(!current||current.num!==r.i.num||!r.i.num||matches.has(id)){alert('Une copie existante est sélectionnée deux fois ou son numéro a changé. Corrige les choix avant de valider.');return}matches.add(id)
 }
 if(!chosen.length)return;
 if(!confirm('Appliquer '+matches.size+' mise(s) à jour et '+addRows.length+' ajout(s) distinct(s) à l’inventaire local ? Aucune suppression.'))return;
 change(()=>{
  let batchIds=new Map();
  for(let r of chosen){
   if(r.action==='add'){
    if(!batchIds.has(r.k)){let id=state.next++;batchIds.set(r.k,id);state.batches.push({id,kind:'Box',file:r.b.file,date:r.b.date,count:addRows.filter(x=>x.k===r.k).length,hash:r.b.hash})}
    state.items.push({...r.i,id:state.next++,batch:batchIds.get(r.k),kind:'Box',lastObserved:{file:r.b.file,date:r.b.date,pos:r.i.pos,hash:r.b.hash}})
   }else applyObservation(find(+r.action.split(':')[1]),r.i,r.b);
   state.grids[r.b.key]={...r.b.grid}
  }
  (state.reconcileHistory??=[]).push({date:new Date().toISOString(),updated:matches.size,added:addRows.length});
 });
 reconcileRows=[];reconcileBatches=[];modal.close();tip(matches.size+' mises à jour et '+addRows.length+' ajouts enregistrés')
}
// Sauvegarde légère optionnelle. Ne jamais modifier les portraits actifs dans la session.
function validSource(i){
 return typeof i.pic==='string'&&(/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(i.pic)||i.pic===''&&i.sourceOmitted===true&&/^[1-9]\d*$/.test(i.num))
}
function sourcePicture(i,cls='dbpic'){
 if(i.pic)return '<img class="'+cls+'" src="'+i.pic+'" alt="Capture d’origine">';
 return '<div class="source-fallback">'+(i.num&&catalogue[i.num]?portrait(i.num):'<small>Image absente</small>')+'<small>Capture non stockée</small></div>'
}
function canOmitSource(i,allIdentities){
 return i.pic&&!(i.kind==='Box'&&(!i.potentialStatus||i.potentialStatus==='unknown')&&(!i.rainbowEvidence||i.rainbowEvidence==='unreadable'||i.rainbowEvidence==='uncertain'))&&catalogue[i.num]&&atlas.pics[i.num.padStart(4,'0')]&&(i.auto===false||allIdentities)&&favoriteChecked(i)&&!!i.level&&!['review','unreadable','assumed'].includes(i.levelStatus)&&!(i.level.toUpperCase()==='MAX'&&i.levelColorFor!=='MAX'&&!llbCompleted(i))
}
function makeLightBackup(s,allIdentities=false){
 let copy=structuredClone(s),n=0;
 for(let i of [...copy.items,...(copy.maintenanceLog||[]).flatMap(e=>e.removed.map(x=>x.item))])if(canOmitSource(i,allIdentities)){i.pic='';i.sourceOmitted=true;n++}
 return {copy,n}
}
function lightBackupDialog(){
 const count=()=>[...state.items,...(state.maintenanceLog||[]).flatMap(e=>e.removed.map(x=>x.item))].filter(i=>canOmitSource(i,$('lightAll').checked)).length;
 modal.innerHTML='<h2>Sauvegarde ultralégère</h2><p>Cette copie JSON omet les captures des fiches identifiées et renseignées ; les numéros OPTC, signatures, favoris, niveaux, aptitudes, réserves et journal restent intacts. Conserve une sauvegarde complète à part si tu veux pouvoir réexaminer les captures.</p><label><input id="lightAll" type="checkbox"> Je confirme aussi les identifications automatiques de cette collection</label><p id="lightCount"></p><div class="row"><button id="lightCancel">Annuler</button><button id="lightSave" class="primary">Télécharger le JSON léger</button></div>';
 const update=()=>$('lightCount').textContent=count()+' capture(s) pourront être omises. Les fiches incomplètes gardent leur image.';$('lightAll').onchange=update;$('lightCancel').onclick=()=>modal.close();
 $('lightSave').onclick=()=>{let {copy,n}=makeLightBackup(state,$('lightAll').checked);download(JSON.stringify(copy),'Ma-box-OPTC-legere.json','application/json');modal.close();tip(n+' captures omises de la copie ; inventaire inchangé')};
 modal.showModal();update()
}

// Cleaning dashboard: all candidates remain advisory until the user confirms an in-game action.
const mosaicPortrait=(i,mark='')=>'<button class="portrait-chip '+E(mark)+'" data-edit="'+i.id+'" title="'+E(label(i)+' · '+code(i)+' · #'+i.num)+'">'+itemPortrait(i)+'<b data-no-i18n>#'+E(i.num||'?')+'</b><small data-no-i18n>'+E(code(i))+' · '+E(i.level?'Lv.'+i.level:'Lv.?')+'</small></button>';
function mosaicCard(r){
 const lead=r.target||r.favs[0]||r.all[0],tag=({potential:'Renforcement à vérifier',choose:'Cible à choisir',new:'À identifier comme favori',done:'Cible terminée',sale:'Surplus : vente à envisager',forms:'Formes à préserver',protected:'Copies protégées'})[r.category];
 const options=r.all.filter(i=>i.star||i===r.target||!r.favs.length),more=r.reserved.length+r.protectedCopies.length+r.uncertain.length;
 const block=(title,entries,kind)=>entries.length?'<div class="mosaic-section"><small>'+title+' <span data-no-i18n>('+entries.length+')</span></small><div class="portrait-grid">'+entries.map(x=>'<div class="mosaic-copy-reason">'+mosaicPortrait(x.i,kind)+(x.reserveMissing?'<small>Réserve #'+E(x.reserveMissing)+'</small>':'')+'</div>').join('')+'</div></div>':'';
 let controls=formPolicyControls(r);if(controls)controls=controls.replace('<details class="form-rules" open>','<details class="form-rules">');
 return '<article class="mosaic-family '+(r.category==='sale'?'mosaic-sale':'')+'"><div class="mosaic-heading"><b data-no-i18n>'+E(label(lead))+'</b><span class="tag '+(r.category==='potential'?'':'amber')+'">'+E(tag)+'</span></div>'+
 (r.target?'<div class="mosaic-target">'+mosaicPortrait(r.target,'target-chip')+'<div><b>'+E(llbText(r.target))+'</b><small>'+E(potentialText(r.target))+'</small><small>'+E(r.reason)+'</small>'+(r.target.potentialStatus==='na'?'': '<button class="subtle" data-pa-na="'+r.target.id+'">Supporter : aptitudes N/A</button>')+'</div></div>':'<small>'+E(r.reason)+'</small>')+
 block(r.category==='sale'?'Surplus à examiner':'Copies à examiner',r.donors,'donor-chip')+
 block('Contrôle supplémentaire',r.uncertain,'review-chip')+
 (r.target&&maintenanceSources(r,'power').length?'<div class="mosaic-buttons"><button class="primary" data-maint="power" data-id="'+r.target.id+'">Renforcement effectué</button>'+(maintenanceSources(r,'sell').length?'<button data-maint="sell" data-id="'+r.target.id+'">Vente effectuée</button>':'')+'</div>':'')+
 '<details class="mosaic-details" '+(!r.target?'open':'')+'><summary>Formes, protections et cible <span data-no-i18n>('+more+')</span></summary>'+
 block('Réserves et autres formes à arbitrer',r.reserved,'reserved-chip')+block('Copies protégées ou favorites',r.protectedCopies,'reserved-chip')+controls+
 '<div class="mini-grid">'+options.map(i=>'<div class="mini-entry">'+miniTile(i)+'<button data-target="'+i.id+'" class="'+(i.powerTarget?'primary':'')+'">'+(i.powerTarget?'Cible choisie ✓':'Choisir cette cible')+'</button></div>').join('')+'</div>'+
 (!r.target&&r.favs.length?block('Autres exemplaires',r.other.map(i=>({i})), 'review-chip'):'')+
 '</details></article>'
}
let saleScope='all',saleOrder='type',saleSelection=new Set();
const saleType=i=>String(catalogue[i.num]?.[1]||'Multiple');
function saleCandidates(){
 const rows=buildRecommendations(state.items,catalogue,evolutionGraph).rows.filter(r=>r.category==='sale'&&r.target);
 return rows.flatMap(r=>[...r.donors.map(x=>({x,verified:true})),...r.uncertain.map(x=>({x,verified:false}))].map(({x,verified})=>({i:x.i,target:r.target,why:x.why,sale:r.sale,ready:verified&&!x.crossBranch&&r.target.identityStatus!=='first-choice'&&(favoriteChecked(r.target)||r.target.powerTarget===true)&&llbCompleted(r.target)&&potentialCompleted(r.target)&&x.i.levelStatus!=='assumed'})));
}
function saleCount(){
 const n=saleSelection.size;let el=$('saleSelected');if(el)el.textContent=String(n);
 if($('saleRecord'))$('saleRecord').disabled=!n;
}
function salesPage(){
 const all=saleCandidates(),eligible=new Set(all.map(x=>x.i.id));
 for(const id of saleSelection)if(!eligible.has(id))saleSelection.delete(id);
 const q=query.trim().toLowerCase(),rank={STR:0,DEX:1,QCK:2,PSY:3,INT:4};
 const visible=all.filter(x=>(saleScope==='all'||(saleScope==='ready'?x.ready:!x.ready))&&(!q||[x.i.name,x.i.num,code(x.i),x.target.name,saleType(x.i)].join(' ').toLowerCase().includes(q)));
 const num=(a,b)=>a.i.num.localeCompare(b.i.num,'en',{numeric:true})||a.i.id-b.i.id;
 visible.sort((a,b)=>saleOrder==='recent'?b.i.id-a.i.id:saleOrder==='oldest'?a.i.id-b.i.id:saleOrder==='num'?num(a,b):saleOrder==='level'?(recLevel(a.i)||999)-(recLevel(b.i)||999)||num(a,b):(rank[saleType(a.i)]??5)-(rank[saleType(b.i)]??5)||num(a,b));
 const size=80,last=Math.max(0,Math.ceil(visible.length/size)-1);page=Math.min(page,last);const segment=visible.slice(page*size,(page+1)*size);
 $('saleTotal').textContent=String(all.length);$('saleReady').textContent=String(all.filter(x=>x.ready).length);$('saleReview').textContent=String(all.filter(x=>!x.ready).length);
 $('list').innerHTML=pager(page,last)+(segment.length?'<div class="sale-grid">'+segment.map(x=>'<article class="sale-card '+(x.ready?'sale-ready':'sale-review')+'">'+mosaicPortrait(x.i,x.ready?'donor-chip':'review-chip')+'<b data-no-i18n>'+E(saleType(x.i))+'</b><span class="sale-reason">'+E(x.ready?'Surplus à contrôler':!favoriteChecked(x.i)?'Favori indéterminé':x.i.levelStatus==='assumed'?'Niveau présumé (tirage)':!llbCompleted(x.target)?'LLB à vérifier':rainbowInferred(x.target)?'Aptitudes déduites de la bordure':'Vérification supplémentaire')+'</span><small title="'+E(x.why+' · '+x.sale)+'" data-no-i18n>→ #'+E(x.target.num)+' · '+E(code(x.target))+'</small><label class="sale-check"><input type="checkbox" data-sale-id="'+x.i.id+'" '+(saleSelection.has(x.i.id)?'checked':'')+'> Vendue en jeu</label></article>').join('')+'</div>':'<div class="empty"><p>Aucun surplus dans ce filtre.</p></div>')+pager(page,last);
 $('list').querySelectorAll('[data-sale-id]').forEach(el=>el.onchange=()=>{el.checked?saleSelection.add(+el.dataset.saleId):saleSelection.delete(+el.dataset.saleId);saleCount()});
 saleCount();
}
function showSales(){
 main.innerHTML='<div class="panel"><div class="eyebrow">Entretien de la box</div><h2>Ventes : mosaïque des surplus</h2><p>Les propositions concernent les lignées dont la cible a ses aptitudes et son LLB terminés ou présumés terminés. Les favoris, réserves et formes à conserver restent exclus.</p><div class="rec-summary"><div><b id="saleTotal">0</b><small>Surplus à examiner</small></div><div><b id="saleReady">0</b><small>Critères renseignés</small></div><div><b id="saleReview">0</b><small>À vérifier davantage</small></div></div><div class="note">Compare les portraits avec le jeu avant de vendre. Trie par type ou par ordre d’importation pour retrouver les tirages récents. L’ordre d’importation est une approximation de l’ordre d’obtention en jeu.</div><div class="row tools"><input id="q" placeholder="Nom, numéro OPTC, famille, P0001…" value="'+E(query)+'"><label>Filtre<select id="saleScope">'+choices({all:'Tous les surplus',ready:'Critères renseignés',review:'À vérifier davantage'},saleScope)+'</select></label><label>Tri<select id="saleOrder">'+choices({type:'Type puis numéro OPTC',num:'Numéro OPTC',recent:'Imports récents en premier',oldest:'Imports anciens en premier',level:'Niveau croissant'},saleOrder)+'</select></label></div><div class="row between sale-toolbar"><div><b id="saleSelected">0</b> <span>copies cochées</span></div><button id="saleClear">Tout décocher</button><button class="primary" id="saleRecord" disabled>Enregistrer les ventes effectuées</button></div><div id="list"></div></div>';
 $('q').oninput=e=>{query=e.target.value;page=0;salesPage()};$('saleScope').onchange=e=>{saleScope=e.target.value;page=0;salesPage()};$('saleOrder').onchange=e=>{saleOrder=e.target.value;page=0;salesPage()};
 $('saleClear').onclick=()=>{saleSelection.clear();salesPage()};$('saleRecord').onclick=saleConfirm;salesPage()
}
function saleConfirm(){
 const live=saleCandidates(),selected=live.filter(x=>saleSelection.has(x.i.id));
 if(!selected.length||selected.length!==saleSelection.size){tip('La sélection a changé. Vérifie les portraits.');salesPage();return}
 modal.innerHTML='<div class="row between"><h2>Enregistrer les ventes effectuées</h2><button id="saleCancel">Annuler</button></div><p>Tu vas uniquement archiver les exemplaires ci-dessous dans Grand Large. Aucune action n’est effectuée dans OPTC.</p><div class="sale-confirm-grid">'+selected.map(x=>'<div>'+itemPortrait(x.i)+'<small data-no-i18n>'+E(code(x.i))+' · #'+E(x.i.num)+'</small><small>'+E(x.why)+'</small></div>').join('')+'</div><label class="row foot"><input type="checkbox" id="saleConfirmCheck"> J’ai déjà vendu toutes ces copies dans OPTC et vérifié les formes alternatives.</label><div class="row between"><b data-no-i18n>'+selected.length+'</b><button id="saleApply" class="primary" disabled>Enregistrer dans ma box</button></div>';
 $('saleCancel').onclick=()=>modal.close();$('saleConfirmCheck').onchange=e=>$('saleApply').disabled=!e.target.checked;
 $('saleApply').onclick=()=>{
  const now=new Map(saleCandidates().map(x=>[x.i.id,x])),copies=selected.map(x=>now.get(x.i.id)?.i);
  if(!$('saleConfirmCheck').checked||copies.some(i=>!i||i.star||i.lock||i.max||i.powerTarget)){alert('Les copies ont changé. Vérifie la sélection.');modal.close();salesPage();return}
  if(!confirm('Enregistrer la vente de '+copies.length+' copie(s) ('+copies.map(code).join(', ')+') dans l’inventaire local ?'))return;
  saleSelection.clear();change(()=>recordMaintenance('sell',copies));modal.close();tip(copies.length+' copie(s) archivée(s), inventaire recalculé')
 };modal.showModal();modal.scrollTop=0;
}
function defaultPullLevel(i){if(i.kind==='Tirage'&&!i.level){i.level='1';i.levelStatus='assumed';i.levelConfidence=null;i.levelCandidate='';}}
function fillOldPullLevels(){
 const missing=state.items.filter(i=>i.kind==='Tirage'&&!i.level);if(!missing.length)return tip('Aucun tirage sans niveau.');
 if(!confirm('Définir Lv.1 présumé pour tous les tirages sans niveau ? Les niveaux déjà saisis restent inchangés.'))return;
 change(()=>missing.forEach(defaultPullLevel));tip(missing.length+' fiche(s) actualisée(s)')
}
// Use exactly the same ordered shortlist as the individual portrait dialog.
async function identifyBulk(){
 if(queue.length||!indexPortraits.length)return;
 const work=state.items.filter(i=>i.pic&&!i.num&&!i.family&&!i.name);
 if(!work.length){tip('Toutes les fiches sont déjà renseignées.');return}
 let candidates=[],stop=false,rev=revision;
 modal.innerHTML='<h2>Identification groupée</h2><p>Calcul des premiers choix…</p><progress id="bulkProgress" max="'+work.length+'" value="0" style="width:100%"></progress><p id="bulkCount"></p><button id="bulkStop">Arrêter</button>';
 modal.classList.add('wide');modal.showModal();$('bulkStop').onclick=()=>stop=true;modal.oncancel=e=>{e.preventDefault();stop=true};
 for(let j=0;j<work.length&&!stop&&rev===revision;j++){
  const i=work[j],ranked=shortlist(i);
  if(ranked.length)candidates.push({i,ranked,k:ranked[0].k,checked:true});
  $('bulkProgress').value=j+1;$('bulkCount').textContent=(j+1)+' / '+work.length;await new Promise(r=>setTimeout(r,0));
 }
 modal.oncancel=null;
 if(stop||rev!==revision){modal.close();tip('Analyse arrêtée, aucune modification.');return}
 let p=0;const size=60;
 modal.innerHTML='<div class="row between"><h2>Identification groupée</h2><button id="bulkCancel">Annuler</button></div><p>Le premier choix est présélectionné. Compare les deux portraits, décoche les erreurs ou choisis une autre proposition. Aucun numéro existant n’est modifié.</p><div class="row between"><button id="bulkAll">Tout cocher</button><button id="bulkNone">Tout décocher</button><b id="bulkSelected" data-no-i18n></b></div><div id="bulkRows"></div><label class="row foot"><input id="bulkReviewed" type="checkbox"> J’ai vérifié les correspondances cochées.</label><div class="row"><button id="bulkExpress" disabled>Appliquer les choix (auto)</button><button class="primary" id="bulkApply" disabled>Valider les identifications cochées</button></div>';
 function sync(){const n=candidates.filter(x=>x.checked).length;$('bulkSelected').textContent=n+' / '+candidates.length;$('bulkApply').disabled=!n||!$('bulkReviewed').checked;$('bulkExpress').disabled=!n}
 function paint(){
  const last=Math.max(0,Math.ceil(candidates.length/size)-1);p=Math.min(p,last);
  const pages=last?'<div class="row page"><button data-bulk-page="-1" '+(!p?'disabled':'')+'>← Précédent</button><b data-no-i18n>'+(p+1)+' / '+(last+1)+'</b><button data-bulk-page="1" '+(p===last?'disabled':'')+'>Suivant →</button></div>':'';
  $('bulkRows').innerHTML=pages+'<div class="bulk-grid">'+candidates.slice(p*size,(p+1)*size).map((x,z)=>{
    const j=z+p*size,hit=x.ranked.find(y=>y.k===x.k);
    return '<article class="bulk-card"><label><input type="checkbox" data-bulk-check="'+j+'" '+(x.checked?'checked':'')+'> <b data-no-i18n>'+E(code(x.i))+'</b></label><div class="bulk-pair"><div>'+sourcePicture(x.i)+'<small>Capture</small></div><div id="bulkPic'+j+'">'+portrait(hit.k,hit.file)+'<small>Catalogue</small></div></div><select data-bulk-pick="'+j+'" aria-label="Choisir le numéro OPTC">'+x.ranked.map(h=>'<option value="'+E(h.k)+'" '+(h.k===x.k?'selected':'')+'>'+E(unitTitle(h.k))+'</option>').join('')+'</select><small data-no-i18n id="bulkNum'+j+'">#'+E(x.k)+' · '+E(catalogue[x.k]?.[0]||'')+'</small></article>'
  }).join('')+'</div>'+pages;
  $('bulkRows').querySelectorAll('[data-bulk-page]').forEach(b=>b.onclick=()=>{p+=+b.dataset.bulkPage;paint();$('bulkRows').scrollIntoView({block:'start'})});
  $('bulkRows').querySelectorAll('[data-bulk-check]').forEach(b=>b.onchange=()=>{candidates[+b.dataset.bulkCheck].checked=b.checked;$('bulkReviewed').checked=false;sync()});
  $('bulkRows').querySelectorAll('[data-bulk-pick]').forEach(b=>b.onchange=()=>{const j=+b.dataset.bulkPick,x=candidates[j];x.k=b.value;let hit=x.ranked.find(h=>h.k===x.k);$('bulkPic'+j).innerHTML=portrait(hit.k,hit.file)+'<small>Catalogue</small>';$('bulkNum'+j).textContent='#'+x.k+' · '+(catalogue[x.k]?.[0]||'');$('bulkReviewed').checked=false;sync()});sync()
 }
 $('bulkCancel').onclick=()=>modal.close();$('bulkReviewed').onchange=sync;
 $('bulkAll').onclick=()=>{candidates.forEach(x=>x.checked=true);$('bulkReviewed').checked=false;paint()};$('bulkNone').onclick=()=>{candidates.forEach(x=>x.checked=false);$('bulkReviewed').checked=false;paint()};
 function applyBulk(verified){
  if(revision!==rev||(verified&&!$('bulkReviewed').checked))return;
  let take=candidates.filter(x=>x.checked&&find(x.i.id)===x.i&&!x.i.num&&!x.i.name&&!x.i.family&&catalogue[x.k]);
  if(!take.length)return;
  if(!verified&&!confirm('Attribuer automatiquement les choix cochés ? Ils resteront à contrôler avant une fusion ou une vente.'))return;
  change(()=>take.forEach(x=>{assign(x.i,x.k);x.i.auto=!verified;if(verified)delete x.i.identityStatus;else x.i.identityStatus='first-choice'}));modal.close();tip(take.length+' fiche(s) actualisée(s)')
 }
 $('bulkApply').onclick=()=>applyBulk(true);$('bulkExpress').onclick=()=>applyBulk(false);paint();modal.scrollTop=0;
}

function recTile(x){return '<div class="rec-copy">'+tile(x.i)+'<small>'+E(x.why)+'</small></div>'}
function recTargetButton(i){return '<div class="rec-copy">'+tile(i)+'<small>'+E(favoriteText(i))+' · '+E(llbText(i))+' · '+E(potentialText(i))+'</small><button data-target="'+i.id+'" class="'+(i.powerTarget?'primary':'')+'">'+(i.powerTarget?'Cible choisie ✓':'Choisir cette cible')+'</button></div>'}
function showRecommendations(){
 main.innerHTML='<div class="panel"><div class="eyebrow">Entretien de la box · 2026.12.28-03</div><h2>Renforcer tes favoris avec les copies de leur lignée</h2><p>Choisis un favori comme cible et vérifie les copies compatibles dans OPTC.</p><div id="rec-summary" class="rec-summary"></div><details class="compact-guide"><summary>Règles de prudence</summary><div class="note"><b>Priorité à la conservation.</b> Une étoile peut clignoter. Seul un favori ou non-favori confirmé par le tri ou par toi est considéré fiable. Le niveau donne seulement un indice LLB. Le LLB contrôlé et les aptitudes potentielles se renseignent séparément. Si ces deux axes sont terminés, la vente des surplus peut être envisagée, après contrôle du soutien, du spécial et des formes alternatives. Même Lv.1 ne garantit pas une copie sans investissement. Vérifie la compatibilité dans Renforcement et conserve les variantes distinctes.</div></details><div class="row rec-tools"><label>Affichage <select id="recView">'+choices({mosaic:'Mosaïque',compact:'Compacte',detailed:'Détaillée'},recLayout)+'</select></label><button data-go="7">Voir les ventes</button><label>Par page <select id="recSize">'+[10,20,40].map(n=>'<option value="'+n+'" '+(n===recSize?'selected':'')+'>'+n+'</option>').join('')+'</select></label><button class="primary" id="groupReview">Contrôle groupé</button></div><div class="row tools"><input id="q" placeholder="Nom, numéro OPTC, famille, P0001…" aria-label="Rechercher" value="'+E(query)+'"><select id="filter" aria-label="Filtrer">'+Object.entries({all:'Favoris avec copies non favorites',potential:'Pistes de renforcement',exact:'Doublons exacts à vérifier',evo:'Pré-évolutions à vérifier',branch:'Branches non réservées à vérifier',check:'Contrôle supplémentaire',choose:'Cible à choisir',forms:'Formes à préserver',new:'Sans favori identifié',sale:'Surplus : vente à envisager',statusReview:'Favoris avec LLB ou aptitudes à renseigner',needsPower:'Améliorations contrôlées à poursuivre',done:'Améliorations déclarées terminées',every:'Toutes les lignées à examiner'}).map(([v,t])=>'<option value="'+v+'" '+(filter===v?'selected':'')+'>'+t+'</option>').join('')+'</select><small id="hits"></small></div><div id="list"></div></div>';
 $('q').oninput=e=>{query=e.target.value;page=0;recommendationList()};$('filter').onchange=e=>{filter=e.target.value;page=0;recommendationList()};$('recView').onchange=e=>{recLayout=e.target.value;try{localStorage.setItem('grandLargeRecLayout',recLayout)}catch{};page=0;recommendationList()};$('recSize').onchange=e=>{recSize=+e.target.value;try{localStorage.setItem('grandLargeRecSize',String(recSize))}catch{};page=0;recommendationList()};$('groupReview').onclick=groupReview;recommendationList()
}
function recommendationList(){
 const {rows,unidentified}=buildRecommendations(state.items,catalogue,evolutionGraph);
 const mixed=rows.filter(r=>r.mixed),candidate=rows.filter(r=>r.category==='potential'),newRows=rows.filter(r=>r.category==='new'),sales=rows.filter(r=>r.category==='sale');
 $('rec-summary').innerHTML='<div><b>'+mixed.length+'</b><small>Lignées avec favori et autres copies</small></div><div><b>'+candidate.length+'</b><small>Lignées à examiner pour renforcer</small></div><div><b>'+sales.length+'</b><small>Lignées avec surplus à envisager</small></div><div><b>'+newRows.length+'</b><small>Lignées sans favori</small></div><div><b>'+state.items.filter(i=>!favoriteChecked(i)).length+'</b><small>Statuts favoris non vérifiés</small></div>';
 $('rec-copy-totals')?.remove();$('rec-summary').insertAdjacentHTML('afterend','<small id="rec-copy-totals">'+candidate.reduce((n,r)=>n+r.donors.length+r.uncertain.length,0)+' copies à examiner pour renforcer · '+sales.reduce((n,r)=>n+r.donors.length+r.uncertain.length,0)+' surplus à examiner pour vendre. Ce ne sont pas des places garanties.</small>');
 let q=query.trim().toLowerCase();
 let visible=rows.filter(r=>(!q||r.all.some(i=>[i.name,code(i),i.num,i.family,i.note].join(' ').toLowerCase().includes(q)))&&({all:r.mixed||r.target?.powerTarget,potential:r.category==='potential',exact:r.category==='potential'&&r.donors.some(x=>x.exact),evo:r.category==='potential'&&r.donors.some(x=>!x.exact&&!x.crossBranch),branch:r.category==='potential'&&r.donors.some(x=>x.crossBranch),check:r.uncertain.length>0,choose:r.choose,forms:r.altOwned.length>1||r.reserved.length>0,new:r.category==='new',done:r.category==='done',sale:r.category==='sale',statusReview:r.mixed&&!!r.target&&((!r.target.llbStatus||r.target.llbStatus==='unknown')||(!r.target.potentialStatus||r.target.potentialStatus==='unknown')),needsPower:r.mixed&&needsPower(r.target),every:true})[filter]);
 recVisible=visible;let size=recSize,last=Math.max(0,Math.ceil(visible.length/size)-1);page=Math.min(page,last);$('hits').textContent=visible.length+' lignée(s)';
 $('list').innerHTML=visible.slice(page*size,(page+1)*size).map(r=>{if(recLayout==='mosaic')return mosaicCard(r);if(recLayout==='compact')return compactCard(r);
   let lead=r.target||r.favs[0]||r.all[0],cat=catalogue[lead.num],title=E(label(lead));
   let detail=r.target?'<div class="rec-target">'+tile(r.target)+'<div><b>Cible proposée · '+E(code(r.target))+'</b><p>'+E(r.reason)+' · '+E(favoriteText(r.target))+' · '+E(llbText(r.target))+'<br>'+E(potentialText(r.target))+'</p>'+(r.category==='sale'?'<span class="tag sale-tag">'+E(r.sale)+' · vente à envisager après contrôle du soutien, du spécial et des réserves.</span>':r.target.max?'<span class="tag amber">Améliorations déclarées terminées : ne pas consommer les copies sans besoin.</span>':needsPower(r.target)?'<span class="tag">Améliorations à poursuivre (saisie)</span>':'<small>Contrôle le LLB, les aptitudes, le soutien et les autres améliorations en jeu.</small>')+'</div></div>':'<p><b>'+E(r.reason)+'</b></p>';
   const section=(name,entries)=>entries.length?'<h3 class="rec-heading">'+name+' ('+entries.length+')</h3><div class="rec-copies">'+entries.map(recTile).join('')+'</div>':'';
   const options=r.all.filter(i=>i.star||i===r.target||!r.favs.length);
   return '<article class="rec-card"><div class="row between"><h3>'+title+' · famille #'+E(r.key)+'</h3><span class="tag '+(r.category==='potential'?'':'amber')+'">'+E(({potential:'Renforcement à vérifier',choose:'Cible à choisir',new:'À identifier comme favori',done:'Cible terminée',sale:'Surplus : vente à envisager',forms:'Formes à préserver',protected:'Copies protégées'})[r.category])+'</span></div><small>'+r.all.length+' exemplaires · '+r.favs.length+' favoris · '+r.other.length+' autres'+(r.target?' · '+r.donors.length+' copie(s) Lv.1 à vérifier':'')+'</small>'+detail+
   (r.category==='sale'?section('Surplus Lv.1 à examiner pour la vente',r.donors)+section('Copies nécessitant une vérification supplémentaire',r.uncertain):r.target&&!r.target.max?section('Copies Lv.1 non favorites à vérifier',r.donors)+section('Copies nécessitant une vérification supplémentaire',r.uncertain):r.target&&r.target.max?section('Copies compatibles à examiner uniquement si un besoin subsiste',[...r.donors,...r.uncertain]):'')+(r.target&&maintenanceSources(r,'power').length?'<div class="row foot"><button class="primary" data-maint="power" data-id="'+r.target.id+'">Enregistrer un renforcement effectué</button>'+(maintenanceSources(r,'sell').length?'<button data-maint="sell" data-id="'+r.target.id+'">Enregistrer une vente effectuée</button>':'')+'</div>':'')+
   section('Réserves et autres formes à arbitrer',r.reserved)+formPolicyControls(r)+section('Copies protégées ou favorites',r.protectedCopies)+
   (r.target&&r.missingAlt.length?'<small>Formes alternatives du catalogue absentes : '+r.missingAlt.map(n=>'#'+E(n)+' ('+E(catalogue[n][2])+')').join(', ')+'. Vérifie leur utilité avant toute fusion.</small>':'')+
   '<details '+(!r.target?'open':'')+'><summary>Choisir la cible · '+options.length+' choix</summary><div class="rec-copies">'+options.map(recTargetButton).join('')+'</div></details>'+
   (!r.target&&r.favs.length?'<details><summary>Autres exemplaires</summary><div class="rec-copies">'+r.other.map(i=>recTile({i,why:favoriteText(i)})).join('')+'</div></details>':'')+'</article>'
 }).join('')||'<div class="empty"><h3>Aucune lignée dans ce filtre</h3><p>Change le filtre ou vérifie les favoris dans la collection.</p></div>';
 if(recLayout==='mosaic'&&visible.length)$('list').innerHTML='<div class="mosaic-grid">'+$('list').innerHTML+'</div>';
 if(unidentified.length)$('list').innerHTML+='<div class="note">'+unidentified.length+' exemplaire(s) sans numéro présent dans le catalogue : aucune recommandation de fusion.</div>';
 if(last)$('list').innerHTML=pager(page,last)+$('list').innerHTML+pager(page,last);
}

// Une signature représente uniquement le centre du portrait, sans niveau ni étoile.
function extract(img,x,y,size,kind,signatureOnly=false){
 let c=document.createElement('canvas');c.width=c.height=96;let ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,x,y,size,size,0,0,96,96);
 let pixels=ctx.getImageData(0,0,96,96).data,sig=[];
 for(let b=24;b<72;b+=6)for(let a=22;a<76;a+=6)for(let k=0;k<3;k++){
  let sum=0;for(let u=0;u<6;u++)for(let v=0;v<6;v++)sum+=pixels[4*((b+u)*96+a+v)+k];sig.push(Math.round(sum/36))
 }
 if(signatureOnly)return sig;
 let fs=kind==='Box'?favoriteScore(pixels):null;return {...(kind==='Box'?{rainbowEvidence:rainbowFrame(pixels)}:{}),pic:c.toDataURL('image/jpeg',.87),sig,star:fs!==null&&fs>=.9,favoriteStatus:fs!==null&&fs>=.9?'estimated':'unknown',favoriteConfidence:fs,lock:false,max:false,num:'',family:'',name:'',level:'',note:''}
}
function dist(a,b,limit=255){let sum=0;for(let j=0;j<a.length;j++){sum+=Math.abs(a[j]-b[j]);if(j%24===23&&sum>limit*a.length)return 256}return sum/a.length}
const threshold=16;
function known(i){return (catalogue[i.num]&&/^OPTC-\d+$/i.test(i.family)?'OPTC-'+catalogue[i.num][3]:i.family.trim()||(catalogue[i.num]?'OPTC-'+catalogue[i.num][3]:'')).toLowerCase()}
// Ne jamais regrouper sur le nom. Une famille saisie prime sur la comparaison visuelle.
function cluster(items){
 let set=[],byNum=new Map(),byFam=new Map();
 for(let i of [...items].sort((a,b)=>(!!known(b)-!!known(a))||(!!b.num-!!a.num))){
  let f=known(i), group=(f&&byFam.get(f))||(i.num&&byNum.get(i.num));
  if(!group){
   let best=threshold;
   for(let g of set){
    if(f&&g.f&&f!==g.f)continue;
    for(let ref of g.refs){
     if(i.num&&ref.num&&i.num!==ref.num)continue;
     let d=dist(i.sig,ref.sig,best);
     if(d<best){best=d;group=g}
    }
   }
   if(group)group.visual=true
  }
  if(!group){group={all:[],refs:[],visual:false,f};set.push(group)}
  group.all.push(i);
  if(!group.refs.length||i.num&&!group.refs.some(r=>r.num===i.num)||f&&!group.refs.some(r=>dist(i.sig,r.sig,threshold)<threshold))group.refs.push(i);
  if(i.num)byNum.set(i.num,group);if(f)byFam.set(f,group)
 }
 return set.filter(g=>g.all.length>1).map(g=>{
  g.all.sort((a,b)=>b.star-a.star||b.lock-a.lock||a.id-b.id);
  g.target=g.all.find(i=>i.star&&!i.max)||g.all.find(i=>!i.max)||g.all[0];
  g.free=g.all.filter(i=>i!==g.target&&i.num&&i.num===g.target.num&&favoriteChecked(i)&&!i.lock&&!i.star&&!i.max);
  g.reason=g.visual?'Ressemblance à confirmer':g.f?'Famille d’évolution':'Même numéro OPTC';
  g.action=g.all.some(i=>advice[catalogue[i.num]?.[3]])?'Formes alternatives à préserver · voir Super-évolutions':g.all.some(i=>catalogue[i.num]?.[2]==='6+')&&new Set(g.all.map(i=>i.num)).size>1?'Forme 6+ présente, comparer les rôles':g.target.max?'Référence déclarée terminée':!g.free.length?'Aucune autre copie confirmée du même numéro':g.target.star?'Vérifier le renforcement du favori':'Choisir la copie à garder';
  return g
 }).sort((a,b)=>(!!b.free.length-!!a.free.length)||b.target.star-a.target.star||b.all.length-a.all.length)
}
$('review').onclick=()=>{let x=state.items.find(i=>!i.num);if(x)edit(x.id)};
$('rainbowScan').onclick=scanRainbowFrames;$('levels').onclick=scanExistingLevels;$('llbColors').onclick=analyzeLLB;$('portraits').onclick=()=>{sourcePortraits=!sourcePortraits;$('portraits').textContent=sourcePortraits?'Portraits : captures':'Portraits : catalogue';render()};modal.addEventListener('close',()=>{modal.onchange=null;modal.classList.remove('wide')});$('lightBackup').onclick=lightBackupDialog;
function refresh(){
 $('rainbowScan').disabled=!!queue.length||!state.items.some(i=>i.kind==='Box'&&i.pic);
 if($('pullLevels'))$('pullLevels').disabled=!!queue.length||!state.items.some(i=>i.kind==='Tirage'&&!i.level);
 let missing=state.items.filter(i=>!i.num).length;$('review').textContent='Revoir les inconnus ('+missing+')';$('review').disabled=!missing||!!queue.length;
 if(!queue.length)groups=cluster(state.items);$('total').textContent=fmt(state.items.length);$('favcount').textContent=fmt(state.items.filter(i=>i.star&&favoriteChecked(i)).length);$('matches').textContent=queue.length?'…':groups.length;$('levelcount').textContent=fmt(state.items.filter(i=>!!i.level).length);$('levels').disabled=!HAS_LEVEL_MODEL||!!queue.length||!state.items.some(i=>i.pic&&i.kind==='Box'&&!i.level&&i.levelStatus!=='manual');$('llbColors').disabled=!HAS_LEVEL_MODEL||!!queue.length||!state.items.length;$('identify').disabled=!!queue.length||!indexPortraits.length;$('rescan').disabled=!!queue.length||!indexPortraits.length;$('portraits').disabled=!!queue.length;
 $('export').disabled=!state.items.length;$('undo').disabled=!previous||!!queue.length;render()
}
function go(n){if(n!==7&&typeof saleSelection!=='undefined')saleSelection.clear();tab=n;page=0;query='';filter='all';render()}
Array.from($('tabs').children).forEach((el,n)=>el.onclick=()=>go(n));
function render(){
 if(queue.length)return;
 Array.from($('tabs').children).forEach((el,n)=>el.classList.toggle('sel',n===tab));
 if(tab===7){showSales();return}if(tab===6){showMaintenance();return}if(tab===5){showRecommendations();return}if(tab===4){showEvo();return}if(tab===3){guide();return}
 if(tab===2){main.innerHTML='<div class="panel"><h2>Historique des captures</h2><p>Le retrait d’une capture enlève les exemplaires correspondants de cet inventaire local.</p>'+(state.reconcileHistory?.length?'<div class="note">Dernière actualisation par captures : '+E(new Date(state.reconcileHistory.at(-1).date).toLocaleString('fr-FR'))+' · '+state.reconcileHistory.at(-1).updated+' mises à jour · '+state.reconcileHistory.at(-1).added+' ajouts.</div>':'')+([...state.batches].reverse().map(b=>'<div class="row between foot"><div class="file"><b>'+E(b.kind)+' · '+E(b.file)+'</b><br><small>'+E(b.date)+' · '+state.items.filter(i=>i.batch===b.id).length+' exemplaires restants sur '+b.count+'</small></div><button class="red" data-del="'+b.id+'">Retirer cet import</button></div>').join('')||'Aucune capture importée.')+'</div>';return}
 if(!tab&&!state.items.length){
  main.innerHTML='<div class="hero"><div><div class="eyebrow">Premier inventaire</div><h2>Commence par une capture de ton effectif.</h2><p>Vérifie le cadrage des portraits, puis ajoute tes tirages au fil du jeu. Les captures restent sur ton appareil.</p><button data-go="3">Lire le guide</button></div><div id="drop" class="drop"><svg viewBox="0 0 56 56" fill="none" stroke="currentColor" stroke-width="2.3"><rect x="5" y="5" width="46" height="46" rx="9"/><rect x="12" y="12" width="13" height="13" rx="3"/><rect x="31" y="12" width="13" height="13" rx="3"/><rect x="12" y="31" width="13" height="13" rx="3"/><path d="M31 38h14M38 31v14"/></svg><button class="primary">Choisir mes captures</button><p>ou dépose-les ici · PNG, JPG, WebP</p></div></div><div class="steps"><div><h3><b>01</b> Cadre la grille</h3><p>Utilise les rangées entières du menu Choix du perso.</p></div><div><h3><b>02</b> Compare les copies</h3><p>Les numéros proposés relient les évolutions du catalogue. Vérifie les résultats dans le jeu.</p></div><div><h3><b>03</b> Garde une trace</h3><p>Exporte tes listes pour LibreOffice et conserve une sauvegarde JSON.</p></div></div>';
  $('drop').onclick=()=>choose('Box');$('drop').ondragover=e=>{e.preventDefault();$('drop').classList.add('over')};$('drop').ondragleave=()=>$('drop').classList.remove('over');$('drop').ondrop=e=>{e.preventDefault();mode='Box';reconcileMode=false;start(e.dataTransfer.files)};return
 }
 let filters=tab?{all:'Tous les groupes',fav:'Favori avec autre copie du même numéro',visual:'Ressemblances',verified:'Numéros ou familles'}:{all:'Toute la box',fav:'Favoris confirmés',favReview:'Favoris à vérifier',notFav:'Non-favoris confirmés',pull:'Tirages',missing:'Sans numéro OPTC',dupe:'Avec doublons possibles',locked:'Protégés',levelMissing:'Niveau à renseigner',levelAuto:'Niveau automatique',levelVerified:'Niveau contrôlé / saisi'};
 main.innerHTML=(tab?'<div class="note">Les groupes sont des pistes à vérifier dans OPTC. Aucune forme différente ne doit être consommée sur la seule foi de ce regroupement. Va dans Renforcement pour les chemins d’évolution et les réserves. Aucune action dans le jeu.</div>':'')+'<div class="row tools"><input id="q" placeholder="Nom, numéro, famille, P0001…" aria-label="Rechercher" value="'+E(query)+'"><select id="filter" aria-label="Filtrer">'+Object.entries(filters).map(([v,t])=>'<option value="'+v+'" '+(filter===v?'selected':'')+'>'+t+'</option>').join('')+'</select><small id="hits"></small></div><div id="list"></div>';
 $('q').oninput=e=>{query=e.target.value;page=0;list()};$('filter').onchange=e=>{filter=e.target.value;page=0;list()};list()
}
function list(){
 if(tab===7){salesPage();return}if(tab===5){recommendationList();return}
 let ids=new Set(groups.flatMap(g=>g.all.map(i=>i.id))),q=query.trim().toLowerCase();
 let match=i=>[label(i),code(i),i.num,i.family,i.note].join(' ').toLowerCase().includes(q);
 let rows=tab?groups.filter(g=>g.all.some(match)&&({all:true,fav:g.target.star&&g.free.length,visual:g.visual,verified:!g.visual})[filter]):state.items.filter(i=>match(i)&&({all:true,fav:i.star&&favoriteChecked(i),favReview:!favoriteChecked(i),notFav:!i.star&&favoriteChecked(i),pull:i.kind==='Tirage',missing:!i.num,dupe:ids.has(i.id),locked:i.lock,levelMissing:!i.level&&i.kind==='Box',levelAuto:i.levelStatus==='auto',levelVerified:i.levelStatus==='verified'||i.levelStatus==='manual'})[filter]);
 let size=tab?12:80,last=Math.max(0,Math.ceil(rows.length/size)-1);page=Math.min(last,page);
 $('hits').textContent=fmt(rows.length)+' résultat(s)';
 let segment=rows.slice(page*size,(page+1)*size);
 $('list').innerHTML=(!rows.length?'<div class="panel empty"><h2>'+(tab?'Aucun groupe trouvé':'Aucun portrait trouvé')+'</h2><p>'+(tab?'Vérifie les identifiants manquants et les évolutions absentes du catalogue. Un même code de famille permet de rapprocher deux formes.':'Essaie une autre recherche ou un autre filtre.')+'</p><button data-go="0">Voir la collection</button></div>':tab?segment.map(g=>'<div class="panel"><div class="row between"><h3>'+g.action+'</h3><span class="tag '+(g.visual?'amber':'')+'">'+g.reason+'</span></div><div class="pair">'+tile(g.target)+'<div class="meta"><b>'+E(label(g.target))+'</b><p>'+g.free.length+' copie(s) non favorite(s) de même numéro sur '+g.all.length+' exemplaires. '+(g.f?'Famille « '+E(g.f)+' ». ':'')+'Vérifie les formes alternatives et les aptitudes dans le jeu. <button data-go="5">Voir Renforcement</button></p></div></div><div class="pair">'+g.all.filter(i=>i!==g.target).map(tile).join('')+'</div></div>').join(''):'<div class="cards">'+segment.map(tile).join('')+'</div>')+(last?pager(page,last):'');if(last)$('list').innerHTML=pager(page,last)+$('list').innerHTML
}
function edit(id){
 let i=find(id);if(!i)return;
 let fam=[...new Set(state.items.map(x=>x.family).filter(Boolean))];
 modal.innerHTML='<div class="row between"><div class="row"><img class="smallpic" src="'+i.pic+'" alt=""><div><h2>'+code(i)+'</h2><small>'+E(i.kind)+' · Case '+i.pos+'</small></div></div><button id="close">Fermer</button></div><p class="file">'+E(state.batches.find(b=>b.id===i.batch)?.file)+'</p>'+(i.lastObserved?'<p class="file"><b>Dernière observation :</b> <span data-no-i18n>'+E(i.lastObserved.file)+' · '+E(i.lastObserved.pos)+'</span></p>':'')+'<div class="stack">'+
 '<label>Nom ou surnom<input id="name" maxlength="90" value="'+E(i.name)+'"></label><div class="two"><label>N° OPTC de cette forme<input inputmode="numeric" id="num" maxlength="12" value="'+E(i.num)+'"></label><label>Niveau affiché<input id="level" maxlength="12" value="'+E(i.level)+'"></label></div>'+ (levelLabel(i)?'<small>'+E(levelLabel(i))+(i.levelCandidate?' · Proposition Lv. '+E(i.levelCandidate):'')+'</small>':'')+(i.levelStatus==='assumed'?'<label><input id="confirmPullLevel" type="checkbox"> Niveau 1 vérifié dans le jeu</label>':'')+(i.identityStatus==='first-choice'?'<label><input id="confirmIdentity" type="checkbox"> Numéro OPTC vérifié dans le jeu</label>':'')+
 '<label>Famille d’évolution<input id="family" list="families" maxlength="75" value="'+E(i.family)+'" placeholder="Ex. série-17"><datalist id="families">'+fam.map(f=>'<option value="'+E(f)+'"></option>').join('')+'</datalist></label><small>Donne le même code aux différentes formes d’une même unité. Utilise des codes distincts pour séparer deux portraits qui se ressemblent.</small>'+
 '<div>'+[['star','★ Favori'],['favoriteChecked','Favori / non-favori vérifié dans le jeu ou par le tri'],['lock','Réserver cette copie hors favoris (Grand Large)'],['max','Améliorations utiles terminées']].map(([k,v])=>'<label><input id="'+k+'" type="checkbox" '+((k==='favoriteChecked'?favoriteChecked(i):i[k])?'checked':'')+'> '+v+'</label>').join('')+'</div><small>Une étoile de favori protège déjà la copie dans le jeu. La réservation locale est facultative et sert à écarter un exemplaire non favori des recommandations ; elle ne change rien dans OPTC.</small><small>Indice LLB : '+E(llbEstimate(i).text)+'</small><label>LLB contrôlé en jeu<select id="llbStatus">'+choices(llbChoices,llbValue(i))+'</select></label><label>Aptitudes potentielles<select id="potentialStatus">'+choices(potentialChoices,i.potentialStatus||'unknown')+'</select></label>'+(rainbowLabel(i)?'<small>'+E(rainbowLabel(i))+' · '+E(potentialText(i))+'</small>':'')+'<small>'+E(favoriteText(i))+' · Le niveau, le LLB et les aptitudes restent indépendants.</small><label>Notes<input id="note" maxlength="240" value="'+E(i.note)+'" placeholder="Ex. conserver la forme 6+"></label>'+
 '<div class="row between"><button id="remove" class="red">Retirer de la box locale</button><button class="primary" id="save">Enregistrer</button></div></div>';
 $('close').onclick=()=>modal.close();
 $('remove').onclick=()=>{if(confirm('Retirer '+code(i)+' de cet inventaire local uniquement ?')){modal.close();change(()=>recordMaintenance('remove',[i]))}};
 $('save').onclick=()=>{
 let n=$('num').value.trim(),f=$('family').value.trim(),newLevel=$('level').value.trim().toUpperCase();if(!validObservedLevel(newLevel)){alert('Indique un niveau de 1 à 150, MAX ou laisse vide.');return}
 if(!n&&i.sourceOmitted){alert('La capture n’est pas stockée : conserve le numéro ou actualise la fiche avec une nouvelle capture.');return}if(n&&!/^[1-9][0-9]*$/.test(n)){alert('Indique le numéro OPTC en chiffres ou laisse ce champ vide.');return}
 if(n&&f&&!/^OPTC-\d+$/.test(f)&&state.items.some(x=>x.id!==id&&x.num===n&&x.family&&known(x)!==f.toLowerCase())){alert('Ce numéro appartient déjà à une autre famille. Vérifie le numéro ou le code.');return}
 change(()=>{if(['name','num','family'].some(k=>i[k]!==$(k).value.trim())||$('confirmIdentity')?.checked){i.auto=false;delete i.identityStatus;}setObservedLevel(i,newLevel,newLevel===i.level?'keep':'unknown');if($('confirmPullLevel')?.checked&&i.levelStatus==='assumed')i.levelStatus='manual';for(let k of ['name','num','family','note'])i[k]=$(k).value.trim();let oldStar=i.star;for(let k of ['star','lock','max'])i[k]=$(k).checked;i.favoriteStatus=$('favoriteChecked').checked?(oldStar===i.star&&i.favoriteStatus==='ordered'?'ordered':'manual'):(i.star?'estimated':'unknown');setLLB(i,$('llbStatus').value);i.potentialStatus=$('potentialStatus').value;
 if(n)for(let x of state.items.filter(x=>x.num===n)){if(!x.family&&f)x.family=f;if(!x.name&&i.name)x.name=i.name}
 });modal.close()
 };if(Object.keys(catalogue).length)identifyDialog(i);modal.showModal();modal.scrollTop=0
}
main.onchange=e=>{
 const n=e.target.dataset?.formPolicy;if(!n||!catalogue[n]||!Object.hasOwn(formPolicyText,e.target.value))return;
 const value=e.target.value;
 if(value==='release'&&['6','6+'].includes(catalogue[n][2])&&!confirm('Cette forme 6★ / 6+ peut avoir un rôle distinct. L’exclure des réserves personnelles ? Vérifie en jeu avant toute fusion ou vente.')){e.target.value=ruleFor(n);return}
 change(()=>{if(!state.formPolicy)state.formPolicy={...DEFAULT_FORM_POLICY};state.formPolicy[n]=value});
 tip('Règle du n° '+n+' enregistrée')
};
main.onclick=e=>{
 let t=e.target.closest('button');if(!t)return;let d=t.dataset;
 if(d.paNa){let i=find(+d.paNa);if(i&&confirm('Confirmer que cette unité n’a pas d’aptitudes potentielles ? Le LLB reste indépendant.'))change(()=>{i.potentialStatus='na'});return}if(d.maint){maintenanceDialog(+d.id,d.maint);return}if(d.restoreLast){restoreLastMaintenance();return}if(d.target){let i=find(+d.target);if(i){let f=familyKey(i);if(f)change(()=>{let on=!i.powerTarget;for(let x of state.items)if(familyKey(x)===f)x.powerTarget=false;i.powerTarget=on})}return}if(d.edit)edit(+d.edit);if(d.go)go(+d.go);if(d.page){page+=+d.page;list();$('tabs').scrollIntoView()}
 if(d.del&&confirm('Retirer tous les exemplaires de cette capture de la collection locale ?'))change(()=>{state.batches=state.batches.filter(b=>b.id!==+d.del);state.items=state.items.filter(i=>i.batch!==+d.del)})
};
function guide(){
 main.innerHTML='<div class="panel"><div class="eyebrow">Mode d’emploi</div><h2>De la capture à la vérification en jeu</h2><p>Grand Large fonctionne localement. Les noms du catalogue restent en anglais, même si tu changes la langue de l’interface.</p><div class="note"><b>Version 2026.12.28-03.</b> Recouvrement prudent entre captures du même lot et ajouts différentiels proposés, avec validation explicite. Le japonais et le chinois simplifié sont en bêta : certains textes avancés utilisent encore l’anglais ou le français.</div><ol><li><b>Effectif.</b> Désactive les filtres inutiles. Prends des captures dans l’ordre avec une ligne commune. Renseigne la première case non favorite si tu as vérifié le tri, car les étoiles peuvent clignoter.</li><li><b>Import.</b> Ajoute les tirages ou captures de nouveaux exemplaires uniquement. Ajuste la grille et décoche les cases incomplètes ou déjà comptées. Les recouvrements probables sont proposés uniquement entre deux captures consécutives du même lot. Les motifs ambigus restent sélectionnés. Vérifie les deux rangées.</li><li><b>Identification.</b> Le numéro OPTC identifie une forme ; le repère P0001 identifie ton exemplaire. Un portrait source reste consultable s’il a été conservé. Vérifie les propositions incertaines avant de continuer.</li><li><b>Renforcement.</b> Choisis le favori cible, contrôle le LLB, les aptitudes et la compatibilité des copies en jeu. Les réservations locales et les favoris priment sur les règles de conservation des formes. Le contrôle groupé permet de saisir plusieurs valeurs vérifiées en une fois.</li><li><b>Mise à jour.</b> Enregistre les renforcements et ventes après les avoir effectués dans OPTC. Pour une nouvelle série de captures, utilise Actualiser par captures : les numéros uniques et nouvelles lignées sont proposés, mais les doublons et évolutions demandent un choix. Aucune unité n’est supprimée automatiquement.</li><li><b>LLB.</b> Les niveaux 100–105, 106–110, 111–120, 121–130 et 131–150 indiquent respectivement un palier minimal de 1 à 5. Un indice ne remplace jamais un palier contrôlé en jeu. Les aptitudes potentielles restent manuelles.</li></ol><h3>Conserver son travail</h3><p>Le stockage dépend du navigateur et du chemin du fichier. Avant de changer de version, sauvegarde puis restaure ton dernier JSON ou ZIP dans le nouveau HTML. Le JSON léger ne modifie pas ta box active : il crée une copie sans certaines captures confirmées. Conserve une sauvegarde complète à part. Les fichiers légers nécessitent cette version ou une version ultérieure.</p><p>Cette distribution ne contient aucun catalogue, image du jeu ou modèle visuel. Le mode manuel fonctionne hors ligne. Un paquet local de ressources autorisées peut être ajouté à la compilation. Aucune capture n’est envoyée.</p><button class="primary" data-go="0">Retour à ma collection</button></div>'
}
// Les deux modèles utilisent les dimensions des captures d’origine. Les écarts sont mesurés entre deux coins supérieurs gauches.
function defaults(kind,w,h){
 let pull=kind==='Tirage',k=w/(pull?1080:921);
 return pull?{x:77*k,y:238*k+Math.max(0,(h-1010*k)/2),s:170*k,dx:189*k,dy:233*k,cols:5,rows:2,bonus:true,by:752*k+Math.max(0,(h-1010*k)/2),bx:455*k}:
 {x:34*k,y:719*k+(h-2048*k)/2,s:161.3*k,dx:161.3*k,dy:161.3*k,cols:5,rows:4,bonus:false,by:0,bx:0}
}
function cells(g){
 let a=[];for(let r=0;r<g.rows;r++)for(let c=0;c<g.cols;c++)a.push([g.x+c*g.dx,g.y+r*g.dy]);
 if(g.bonus)a.push([g.bx,g.by]);return a
}
// A candidate is a contiguous suffix/prefix of the two raw grids, with matching columns.
 // Portraits alone cannot prove identity of two identical copies. Repeated patterns never
 // trigger automatic exclusion. Scores are conservative heuristics, not probabilities.
function overlapAssessment(current,cols,previous){
 const none={count:0,strength:'none',pairs:[],reason:''};
 if(!previous||cols<3||previous.cols!==cols||!Array.isArray(previous.cells))return none;
 if(current.length%cols||previous.cells.length%cols)return none;
 let prior=previous.cells;
 // Do not collapse holes or partially selected rows.
 const candidates=[];
 for(let L=cols;L<=Math.min(current.length,prior.length);L+=cols){
  const suffix=prior.slice(-L),prefix=current.slice(0,L);
  if(suffix.some(v=>!v)||prefix.some(v=>!v))continue;
  const ds=prefix.map((v,k)=>dist(v.sig,suffix[k].sig,12));
  if(ds.some(d=>d>12))continue;
  const mean=ds.reduce((a,b)=>a+b,0)/L;
  if(mean>9)continue;
  const distinct=[];
  for(const v of prefix)if(distinct.every(s=>dist(s,v.sig,16)>16))distinct.push(v.sig);
  // A repeated row of copies or a repeated prefix elsewhere is ambiguous, even if exact.
  let repeated=false;
  for(let offset=0;offset+L<prior.length;offset+=cols){
   if(prefix.every((v,k)=>prior[offset+k]&&dist(v.sig,prior[offset+k].sig,12)<=12)){repeated=true;break}
  }
  candidates.push({count:L,mean,distinct:distinct.length,repeated,strict:mean<=5&&ds.every(d=>d<=8),pairs:prefix.map((v,k)=>[suffix[k],v])});
 }
 if(!candidates.length)return none;
 const best=candidates.at(-1),unique=candidates.length===1;
 const strong=unique&&!best.repeated&&best.distinct>=Math.min(4,cols)&&best.strict;
 return {...best,strength:strong?'strong':'review',reason:!unique||best.repeated||best.distinct<Math.min(4,cols)?'ambiguous':'visual'};
}
function rememberAcceptedFrame(f,key){
 if(mode!=='Box')return;
 // Include previously covered overlap, even though its portraits were not imported twice.
 // Other deselected cells are holes, and must never establish coverage.
 lastAcceptedFrame={file:f.name,key,grid:{...grid},cols:grid.cols,cells:draft.map((v,k)=>v&&(!skips.has(k)||k<overlap&&(overlapReport?.strength==='strong'||overlapExplicit))?v:null)};
}
function captureHashSeen(hash){
 return sessionHashes.has(hash)||state.batches.some(b=>b.hash===hash)||state.items.some(i=>i.lastObserved?.hash===hash);
}
// Recherche facultative de la dernière ligne de la capture précédente dans la nouvelle image.
// Un premier portrait sert à trouver les positions plausibles. La rangée entière doit correspondre.
function alignRow(img,g,tail){
 if(g.cols<3||tail.length<g.cols||g.x+(g.cols-1)*g.dx+g.s>img.width+0.5)return null;
 let start=Math.max(0,Math.floor(g.y-g.dy*0.9)),stop=Math.min(img.height-g.s,Math.ceil(g.y+g.dy*0.9));
 let row=tail.slice(-g.cols),yBest=null,score=8*g.cols;
 if(row.some(v=>!v))return null;
 function test(y){
  let sum=0;
  for(let k=0;k<g.cols;k++){
   let sig=extract(img,g.x+k*g.dx,y,g.s,'Box',true);
   let d=dist(sig,row[k].sig,10);
   if(d>10)return;
   sum+=d;
  }
  if(sum<score){score=sum;yBest=y}
 }
 let step=Math.max(1,Math.floor(g.s/50));
 for(let y=start;y<=stop;y+=step)test(y);
 if(yBest!==null){let y0=yBest;for(let j=1;j<step;j++){if(y0-j>=start)test(y0-j);if(y0+j<=stop)test(y0+j)}}
 return yBest
}
function choose(k,rec=false){if(queue.length)return;mode=k;reconcileMode=rec;reconcileBatches=[];reconcileRows=[];$('photos').value='';$('photos').click()}
$('box').onclick=()=>choose('Box');$('reconcile').onclick=()=>choose('Box',true);$('pull').onclick=()=>choose('Tirage');$('photos').onchange=e=>start(e.target.files);
function start(files){lastAcceptedFrame=null;sessionHashes=new Set();queue=Array.from(files).filter(f=>/^image\/(png|jpeg|webp)$/.test(f.type));if(!queue.length){tip('Choisis un fichier PNG, JPEG ou WebP');return}lockUI(true);nextFile()}
function lockUI(active){for(let el of [...$('tabs').children,$('rescan'),$('review'),$('identify'),$('levels'),$('llbColors'),$('rainbowScan'),$('portraits'),$('box'),$('reconcile'),$('pull'),$('pullLevels'),$('restore'),$('lightBackup')])el.disabled=active;$('undo').disabled=active||!previous}
function done(){let reviewing=reconcileMode&&reconcileBatches.length>0;reconcileMode=false;queue=[];photo=null;draft=[];lastAcceptedFrame=null;sessionHashes.clear();lockUI(false);tab=page=0;query='';filter='all';refresh();if(reviewing)startReconcileReview()}
function advance(){queue.shift();if(queue.length)nextFile();else done()}
async function nextFile(){
 let f=queue[0],url=URL.createObjectURL(f);photo=new Image();main.innerHTML='<p>Lecture de la capture…</p>';
 try{
 photo.src=url;await photo.decode();let bytes=new Uint8Array(await f.arrayBuffer());filehash=bytes.length+'-'+crc(bytes);
 let key=mode+photo.width+'x'+photo.height;
 grid={...(lastAcceptedFrame?.key===key?lastAcceptedFrame.grid:state.grids[key]||defaults(mode,photo.width,photo.height))};
 setup(key,f)
 }catch(e){console.error(e);alert('Impossible de lire '+f.name+'. Cette capture sera ignorée.');lastAcceptedFrame=null;advance()}
 finally{URL.revokeObjectURL(url)}
}
const fieldNames={x:'Gauche',y:'Haut',s:'Taille',dx:'Pas horizontal',dy:'Pas vertical',cols:'Colonnes',rows:'Rangées',bx:'Bonus X',by:'Bonus Y'};
function setup(key,f){
 let same=captureHashSeen(filehash);
 main.innerHTML='<div class="panel"><div class="row between"><h2>'+(reconcileMode?'Actualisation':mode)+' · '+queue.length+' capture(s) restante(s)</h2><button id="cancel">Arrêter l’import</button></div><p class="file">'+E(f.name)+' · '+photo.width+' × '+photo.height+' px</p>'+(same?'<div class="note">Une capture de même empreinte existe déjà. Passe-la sauf si tu veux volontairement la réexaminer.</div>':'')+'<div class="importer"><div class="stage"><canvas id="canvas"></canvas></div><div><h3>Vérifier le cadrage</h3><p>Fais glisser la grille sur la capture. Clique sur un portrait ci-dessous pour l’exclure ou le réintégrer.</p><div id="chips" class="chips"></div>'+ (mode==='Box'?'<label>Tri FAVORIS : première case non favorite (facultatif)<input type="number" min="0" max="101" step="1" id="favBoundary" placeholder="Vide = indéterminé"></label><small>0 = tous favoris ; 1 = aucun ; 11 = cases 1 à 10 favorites. Renseigne seulement si tu as vérifié le tri.</small>':'')+'<div id="overlap"></div><div class="actions"><button id="skip">Passer</button><button id="add" class="primary">Ajouter</button></div><details id="settings"><summary>Régler la grille en pixels</summary><p>Le pas correspond à la distance entre deux débuts de case. Après réglage, vérifie de nouveau la sélection.</p><div class="fields">'+Object.entries(fieldNames).filter(([k])=>mode==='Tirage'||!['bx','by'].includes(k)).map(([k,v])=>'<label>'+v+'<input type="number" step="'+(['cols','rows'].includes(k)?1:.1)+'" id="g'+k+'"></label>').join('')+'</div>'+(mode==='Tirage'?'<label><input type="checkbox" id="bonus"> Ajouter le portrait bonus</label>':'')+'<div class="row foot"><button id="reset">Cadrage initial</button><button id="fit">Rangées contiguës</button></div></details><p><small>'+(mode==='Box'?'★ Favori estimé si étoile détectée. Sans étoile : indéterminé (clignotement possible). Le tri renseigné prime.':'Les tirages sont ajoutés sans étoile. Tu peux les marquer favoris dans la collection.')+'</small></p></div></div></div>';
 let c=$('canvas');c.width=photo.width;c.height=photo.height;
 function sync(){for(let k in fieldNames)if($('g'+k))$('g'+k).value=+grid[k].toFixed(2);if($('bonus'))$('bonus').checked=grid.bonus}
 for(let k in fieldNames)if($('g'+k))$('g'+k).oninput=e=>{
  let v=e.target.valueAsNumber;if(!Number.isFinite(v))return;
  grid[k]=['cols','rows'].includes(k)?Math.max(1,Math.min(10,Math.round(v))):Math.max(['s','dx','dy'].includes(k)?8:0,Math.min(16000,v));scan()
 };
 if($('bonus'))$('bonus').onchange=e=>{grid.bonus=e.target.checked;scan()};
 $('reset').onclick=()=>{grid=defaults(mode,photo.width,photo.height);sync();scan()};
 $('fit').onclick=()=>{grid.dx=grid.dy=grid.s;sync();scan()};
 let drag=null;
 c.onpointerdown=e=>{c.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,{...grid}]};
 c.onpointermove=e=>{if(!drag)return;let dx=(e.clientX-drag[0])*c.width/c.clientWidth,dy=(e.clientY-drag[1])*c.height/c.clientHeight;
 for(let k of ['x','y','bx','by'])grid[k]=Math.max(0,drag[2][k]+(k.endsWith('x')?dx:dy));sync();draw()};
 c.onlostpointercapture=()=>{drag=null;scan()};
 $('chips').onclick=e=>{let b=e.target.closest('[data-index]');if(!b)return;let i=+b.dataset.index;skips.has(i)?skips.delete(i):skips.add(i);updateChips()};
 $('overlap').onclick=e=>{
  let b=e.target.closest('[data-overlap]');if(!b)return;
  overlapExplicit=b.dataset.overlap==='exclude';
  for(let k=0;k<overlap;k++){if(overlapExplicit)skips.add(k);else skips.delete(k)}
  updateChips()
 };
 if($('favBoundary'))$('favBoundary').oninput=updateChips;$('skip').onclick=()=>{lastAcceptedFrame=null;advance()};$('cancel').onclick=done;
 $('add').onclick=async()=>{
  if(same&&!confirm('Capture de même empreinte déjà observée. Traiter malgré tout ces portraits ?'))return;
  if($('favBoundary')&&$('favBoundary').value!==''&&(!Number.isInteger(+$('favBoundary').value)||+$('favBoundary').value<0||+$('favBoundary').value>draft.length+1)){alert('Indique 0, ou une première case non favorite valide.');return}let chosen=draft.filter((v,k)=>v&&!skips.has(k));if(!chosen.length)return;
   if(mode==='Box'&&HAS_LEVEL_MODEL){$('add').disabled=true;document.body.inert=true;try{for(let v of chosen)Object.assign(v,levelMetadata(await readLevel(v)))}finally{document.body.inert=false;$('add').disabled=false}}
  // The user's click validates the visible selected portraits, including overlap exclusions.
  if(reconcileMode){stageReconciliation(chosen,f,key);rememberAcceptedFrame(f,key);sessionHashes.add(filehash);tip(chosen.length+' observations préparées');advance();return}
   change(()=>{let id=state.next;state.grids[key]={...grid};
   state.batches.push({id,kind:mode,file:f.name,date:new Date().toLocaleString('fr-FR'),count:chosen.length,hash:filehash});
   for(let v of chosen){let h=suggest(v);if(h.good)assign(v,h.id);let entry={...v,id:state.next++,batch:id,kind:mode};defaultPullLevel(entry);state.items.push(entry)}
  });rememberAcceptedFrame(f,key);sessionHashes.add(filehash);tip(chosen.length+' ajouts, dont '+chosen.filter(v=>v.num).length+' identifiés');advance()
 };
 if(mode==='Box'&&lastAcceptedFrame&&lastAcceptedFrame.cols===grid.cols){
  let adjust=document.createElement('button');adjust.textContent='Aligner sur la dernière rangée précédente';
  $('chips').before(adjust);
  adjust.onclick=()=>{
   let y=alignRow(photo,grid,lastAcceptedFrame.cells);
   if(y===null){tip('Aucune rangée commune trouvée. Ajuste le cadrage manuellement.');return}
   grid.y=y;sync();scan();tip('Rangée retrouvée. Vérifie aussi le bas de la capture.')
  }
 }
 sync();scan()
}
function draw(){
 let c=$('canvas'),ctx=c.getContext('2d');ctx.drawImage(photo,0,0);
 ctx.fillStyle='rgba(4,22,32,.48)';ctx.fillRect(0,0,c.width,c.height);ctx.lineWidth=Math.max(2,c.width/260);
 cells(grid).forEach(([x,y],k)=>{let s=grid.s;ctx.drawImage(photo,x,y,s,s,x,y,s,s);ctx.strokeStyle=skips.has(k)?'#ff9957':'#4bffd3';ctx.strokeRect(x,y,s,s)})
}
function scan(){
 let s=grid.s;draft=cells(grid).map(([x,y],k)=>x<0||y<0||x+s>photo.width+0.5||y+s>photo.height+0.5?null:{...extract(photo,x,y,s,mode),pos:k+1});
 overlapReport=mode==='Box'?overlapAssessment(draft,grid.cols,lastAcceptedFrame):null;
 overlap=overlapReport?.count||0;overlapExplicit=false;
 // A plausible but ambiguous sequence stays selected. Strong proposals are reversible.
 skips=new Set(Array.from({length:overlapReport?.strength==='strong'?overlap:0},(_,i)=>i));updateChips()
}
function updateChips(){
 let bound=$('favBoundary')?.value;if(mode==='Box')for(let v of draft){if(!v)continue;let n=Number(bound);if(bound!==undefined&&bound!==''&&Number.isInteger(n)&&n>=0&&n<=draft.length+1){v.star=n===0||v.pos<n;v.favoriteStatus='ordered'}else{v.star=v.favoriteConfidence>=.9;v.favoriteStatus=v.star?'estimated':'unknown'}}
 let count=draft.filter((v,k)=>v&&!skips.has(k)).length;
 $('chips').innerHTML=draft.map((v,k)=>v?'<button data-index="'+k+'" aria-pressed="'+!skips.has(k)+'" aria-label="Case '+(k+1)+'" class="chip '+(skips.has(k)?'off':'')+'"><img alt="" src="'+v.pic+'">'+(v.star?'<i>★</i>':v.favoriteStatus==='ordered'?'':'<i>?</i>')+'</button>':'<small>Hors cadre</small>').join('');
 $('add').textContent=(reconcileMode?'Préparer ':'Ajouter ')+count+' portrait'+(count===1?'':'s');$('add').disabled=!count;
 let html=draft.some(x=>!x)?'<div class="note">Certaines cases sont hors du cadre.</div>':'';
 if(overlap){
  const strong=overlapReport.strength==='strong',excluded=Array.from({length:overlap},(_,k)=>skips.has(k)).filter(Boolean).length;
  const pairRow=(row)=>'<div class="overlap-preview" style="grid-template-columns:repeat('+grid.cols+',minmax(0,44px))">'+row.map(p=>'<img alt="" src="'+p.pic+'">').join('')+'</div>';
  html+='<div class="note overlap-card"><b>'+(strong?'Recouvrement probable':'Recouvrement ambigu : contrôle manuel')+'</b><p data-no-i18n>'+E(lastAcceptedFrame.file)+'</p><small>'+excluded+' / '+overlap+' cases communes exclues.</small><br><small>'+ (strong?'Les cases communes sont proposées comme exclusions. Vérifie les deux rangées avant de valider.':'Un motif répété ou un écart visuel peut correspondre à de vrais doublons. Rien n’est exclu automatiquement.')+'</small><details><summary>Comparer les captures</summary><small>Capture précédente</small>'+pairRow(overlapReport.pairs.map(p=>p[0]))+'<small>Capture actuelle</small>'+pairRow(overlapReport.pairs.map(p=>p[1]))+'</details><div class="row"><button data-overlap="include">Tout réintégrer</button><button data-overlap="exclude">Exclure les cases communes</button></div></div>';
 }else if(mode==='Box'&&lastAcceptedFrame)html+='<small>Aucun recouvrement suffisamment similaire détecté. Vérifie le cadrage et les éventuelles cases déjà comptées.</small>';
 $('overlap').innerHTML=html;draw()
}
function download(data,name,type){
 let a=document.createElement('a'),u=URL.createObjectURL(new Blob([data],{type}));a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000)
}
function validV7Fields(i){
 return (i.llbStage===undefined||Number.isInteger(i.llbStage)&&i.llbStage>=0&&i.llbStage<=5)&&
 (i.potentialStatus===undefined||['unknown','needs','done','na'].includes(i.potentialStatus))&&
 (i.rainbowEvidence===undefined||['detected','uncertain','not-detected','unreadable'].includes(i.rainbowEvidence))&&
 (i.levelColor===undefined||['red','yellow','unknown'].includes(i.levelColor))&&
 (i.levelColorFor===undefined||i.levelColorFor==='MAX')&&
 (i.levelColorSource===undefined||['capture','manual'].includes(i.levelColorSource));
}
function validMaintenanceSnapshot(f){
 return f&&typeof f==='object'&&!Array.isArray(f)&&Object.keys(f).every(k=>snapshotKeys.includes(k))&&typeof f.level==='string'&&typeof f.max==='boolean'&&
 (f.levelStatus===undefined||['auto','verified','manual','review','unreadable','assumed'].includes(f.levelStatus))&&
 (f.levelCandidate===undefined||typeof f.levelCandidate==='string')&&(f.levelConfidence===undefined||f.levelConfidence===null||Number.isFinite(f.levelConfidence))&&
 (f.llbStatus===undefined||['unknown','needs','done','na'].includes(f.llbStatus))&&validV7Fields(f)
}
function validateHistory(s,ids){
 if(s.maintenanceLog===undefined)return true;
 if(!Array.isArray(s.maintenanceLog)||s.maintenanceLog.length>30000)return false;
 const seen=new Set(ids);
 for(const e of s.maintenanceLog){
   if(!e||!['power','sell','remove'].includes(e.action)||typeof e.date!=='string'||!Number.isFinite(Date.parse(e.date))||!Array.isArray(e.removed)||!e.removed.length||e.removed.length>30000)return false;
   if(e.target!==null&&(!e.target||!Number.isSafeInteger(e.target.id)||e.target.id<1||e.target.id>=s.next||typeof e.target.num!=='string'||typeof e.target.name!=='string'||!e.target.before||!e.target.after||!validMaintenanceSnapshot(e.target.before)||!validMaintenanceSnapshot(e.target.after)))return false;
   for(const x of e.removed){let i=x?.item;if(!i||!Number.isSafeInteger(x.index)||x.index<0||!Number.isSafeInteger(i.id)||i.id<1||i.id>=s.next||seen.has(i.id)||!Number.isSafeInteger(i.batch)||!Number.isInteger(i.pos)||!['Box','Tirage'].includes(i.kind))return false;
     if(!['family','name','level','note','num','pic'].every(k=>typeof i[k]==='string')||!validSource(i)||!['star','lock','max'].every(k=>typeof i[k]==='boolean')||!validV7Fields(i)||!Array.isArray(i.sig)||i.sig.length!==216||!i.sig.every(n=>Number.isInteger(n)&&n>=0&&n<=255))return false;
     if(i.favoriteStatus!==undefined&&!['ordered','manual','estimated','unknown'].includes(i.favoriteStatus)||i.llbStatus!==undefined&&!['unknown','needs','done','na'].includes(i.llbStatus)||i.powerTarget!==undefined&&typeof i.powerTarget!=='boolean')return false;
     seen.add(i.id)
   }
 }
 return true
}
function validate(s){
 if(!s||s.version!==1||!Array.isArray(s.items)||!Array.isArray(s.batches)||!Number.isSafeInteger(s.next)||s.next<1||s.items.length>30000)return false;
 let ids=new Set(),bi=new Set();
 for(let b of s.batches){if(!b||!Number.isSafeInteger(b.id)||bi.has(b.id)||!Number.isSafeInteger(b.count)||!['Box','Tirage'].includes(b.kind)||typeof b.file!=='string'||typeof b.date!=='string')return false;bi.add(b.id)}
 for(let i of s.items){
  if(!i||!Number.isSafeInteger(i.id)||i.id<1||ids.has(i.id)||!bi.has(i.batch)||!Number.isInteger(i.pos)||!['Box','Tirage'].includes(i.kind))return false;
  if(!['family','name','level','note','num','pic'].every(k=>typeof i[k]==='string')||!validSource(i)||!['star','lock','max'].every(k=>typeof i[k]==='boolean'))return false;
  if(i.favoriteStatus!==undefined&&!['ordered','manual','estimated','unknown'].includes(i.favoriteStatus)||i.llbStatus!==undefined&&!['unknown','needs','done','na'].includes(i.llbStatus)||i.powerTarget!==undefined&&typeof i.powerTarget!=='boolean')return false;
  if(!validV7Fields(i)||!Array.isArray(i.sig)||i.sig.length!==216||!i.sig.every(n=>Number.isInteger(n)&&n>=0&&n<=255))return false;ids.add(i.id)
 }
 if([...bi,...ids].some(n=>n>=s.next)||!validateHistory(s,ids))return false;
 if(s.formPolicy!==undefined&&(!s.formPolicy||typeof s.formPolicy!=='object'||Array.isArray(s.formPolicy)||Object.keys(s.formPolicy).length>30000||!Object.entries(s.formPolicy).every(([n,v])=>/^[1-9]\d*$/.test(n)&&['auto','keep','release'].includes(v))))return false;
 if(s.reconcileHistory!==undefined&&(!Array.isArray(s.reconcileHistory)||s.reconcileHistory.length>30000||!s.reconcileHistory.every(e=>e&&typeof e.date==='string'&&Number.isFinite(Date.parse(e.date))&&Number.isSafeInteger(e.updated)&&e.updated>=0&&Number.isSafeInteger(e.added)&&e.added>=0)))return false;
 if(!s.grids||typeof s.grids!=='object')return false;
 for(let g of Object.values(s.grids))if(!g||!Object.keys(fieldNames).every(k=>Number.isFinite(g[k])&&g[k]>=0&&g[k]<=16000)||g.s<1||!['cols','rows'].every(k=>Number.isInteger(g[k])&&g[k]>=1&&g[k]<=10))return false;
 return true
}
$('backup').onclick=()=>download(JSON.stringify(state),'Ma-box-OPTC.json','application/json');
$('restore').onclick=()=>{$('json').value='';$('json').click()};
$('json').onchange=async e=>{
 let f=e.target.files[0];if(!f)return;
 try{let s=/[.]zip$/i.test(f.name)?unpackBox(await f.arrayBuffer()):JSON.parse(await f.text());if(!validate(s))throw Error();
 if(state.items.length&&!confirm('Remplacer les '+state.items.length+' exemplaires actuels par les '+s.items.length+' de cette sauvegarde ?'))return;
 saleSelection.clear();change(()=>state=migrateV8(s));go(0);tip('Inventaire restauré')}
 catch{alert('Sauvegarde ZIP ou JSON invalide ou incompatible.')}
};
// Archive ZIP sans compression. Le type MIME doit être la première entrée ODF.
const bytes=s=>new TextEncoder().encode(s),mime='application/vnd.oasis.opendocument.spreadsheet';
const crcTable=Array.from({length:256},(_,v)=>{for(let k=0;k<8;k++)v=(v>>>1)^((v&1)?0xedb88320:0);return v>>>0});
function crc(a){let n=-1;for(let x of a)n=crcTable[(n^x)&255]^(n>>>8);return (n^-1)>>>0}
function zip(files){
 let data=[],dir=[],offset=0,length=0;
 function record(...xs){let a=[];for(let [n,b] of xs)for(let k=0;k<b;k++)a.push(n>>>(k*8)&255);return new Uint8Array(a)}
 for(let [name,v] of files){
  let key=bytes(name),buf=typeof v==='string'?bytes(v):v;
  let same=[[20,2],[0,2],[0,2],[0,2],[33,2],[crc(buf),4],[buf.length,4],[buf.length,4],[key.length,2],[0,2]];
  let h=record([0x04034b50,4],...same),d=record([0x02014b50,4],[20,2],...same,[0,2],[0,2],[0,2],[0,4],[offset,4]);
  data.push(h,key,buf);dir.push(d,key);length+=d.length+key.length;offset+=h.length+key.length+buf.length
 }
 let parts=[...data,...dir,record([0x06054b50,4],[0,4],[files.length,2],[files.length,2],[length,4],[offset,4],[0,2])];let raw=new Uint8Array(offset+length+22),at=0;for(let part of parts){raw.set(part,at);at+=part.length}return new Blob([raw],{type:mime})
}
function ods(s,sets){
 let xml='<?xml version="1.0" encoding="UTF-8"?>',esc=v=>E(v).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,''),files=[['mimetype',mime]];
 let manifest=xml+'<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:media-type="'+mime+'" manifest:full-path="/" manifest:version="1.2"/><manifest:file-entry manifest:media-type="text/xml" manifest:full-path="content.xml"/>';
 let styles='<style:style style:name="tall" style:family="table-row"><style:table-row-properties style:row-height="1.65cm"/></style:style><style:style style:name="short" style:family="table-row"><style:table-row-properties style:row-height="0.88cm"/></style:style>';
 for(let [n,bg,fg] of [['hdr','#102d40','#ffffff'],['even','#eaf5f3','#12354b'],['odd','#ffffff','#12354b']]){
  styles+='<style:style style:name="'+n+'" style:family="table-cell"><style:table-cell-properties fo:background-color="'+bg+'" fo:padding="0.08cm" fo:wrap-option="wrap" style:vertical-align="middle"/><style:text-properties fo:color="'+fg+'" fo:font-size="10pt" fo:font-weight="'+(n==='hdr'?'bold':'normal')+'"/></style:style>'
 }
 for(let w=2;w<=12;w++)styles+='<style:style style:name="w'+w+'" style:family="table-column"><style:table-column-properties style:column-width="'+w+'cm"/></style:style>';
 let ns=['office','table','style','text','draw','svg','fo'].map(p=>' xmlns:'+p+'="urn:oasis:names:tc:opendocument:xmlns:'+({draw:'drawing',svg:'svg-compatible',fo:'xsl-fo-compatible'}[p]||p)+':1.0"').join('');
 let content=xml+'<office:document-content'+ns+' xmlns:xlink="http://www.w3.org/1999/xlink" office:version="1.2"><office:automatic-styles>'+styles+'</office:automatic-styles><office:body><office:spreadsheet>';
 function sheet(name,widths,rows){
  content+='<table:table table:name="'+name+'">'+widths.map(w=>'<table:table-column table:style-name="w'+w+'"/>').join('');
  for(let [idx,row] of rows.entries()){
   let sty=!idx?'hdr':idx%2?'odd':'even';
   content+='<table:table-row table:style-name="'+(idx?'tall':'short')+'">';
   for(let v of row){
    let start='<table:table-cell table:style-name="'+sty+'" ';
    if(v&&typeof v==='object'){
     content+=start+'><draw:frame draw:name="Portrait'+v.id+'" text:anchor-type="paragraph" svg:x="0.08cm" svg:y="0.08cm" svg:width="1.48cm" svg:height="1.48cm"><draw:image xlink:href="Pictures/'+v.id+'.jpg" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame></table:table-cell>'
    }else content+=start+(typeof v==='number'?'office:value-type="float" office:value="'+v+'"':'office:value-type="string"')+'><text:p>'+esc(v)+'</text:p></table:table-cell>'
   }content+='</table:table-row>'
  }content+='</table:table>'
 }
 let map=new Map(),yn=v=>v?'Oui':'Non',csv=[['Groupe','Référence','Nom ou repère','Autres exemplaires','Copies non favorites du même numéro','Critère','À vérifier dans OPTC']];
 sets.forEach((g,k)=>{g.all.forEach(i=>map.set(i.id,k+1));csv.push([k+1,code(g.target),label(g.target),g.all.filter(i=>i!==g.target).map(code).join(', '),g.free.length,g.reason,g.action])});
 let inventory=[['Portrait capture','Repère','Nom ou repère','N° OPTC','Famille','Favori','Protégé','Max','Niveau','Groupe','Origine','Capture','Case','Notes','Identification','Rareté','Statut favori','LLB (saisie / indice)','Cible choisie','Indice LLB','Aptitudes potentielles']];
 for(let i of s.items){
  let path='Pictures/'+i.id+'.jpg';
  if(i.pic){files.push([path,Uint8Array.from(atob(i.pic.split(',')[1]),x=>x.charCodeAt(0))]);manifest+='<manifest:file-entry manifest:media-type="image/jpeg" manifest:full-path="'+path+'"/>'}
  inventory.push([i.pic?i:'Capture non stockée',code(i),label(i),i.num,i.family,yn(i.star),yn(i.lock),yn(i.max),i.level,map.get(i.id)||'',i.kind,s.batches.find(b=>b.id===i.batch)?.file,i.pos,i.note,i.auto?'Automatique':i.num?'Saisie':'À identifier',catalogue[i.num]?.[2]||'',favoriteText(i),llbText(i),yn(i.powerTarget),llbEstimate(i).text,potentialText(i)])
 }
 sheet('Collection',[2,3,6,3,5,2,3,2,3,3,3,7,2,9,5,3,5,4,3,6,6],inventory);
 if(csv.length===1)csv.push(['','','Aucun groupe détecté','','','','Les évolutions différentes doivent être reliées manuellement.']);
 sheet('Doublons',[3,3,6,8,4,6,9],csv);
 let rec=buildRecommendations(s.items,catalogue,evolutionGraph,s.formPolicy||{}).rows;
 let adviceRows=[['Famille','Cible','Nom','N° OPTC','Niveau','Statut favori','LLB','Aptitudes potentielles','Motif','Copie','N° de la copie','Niv. copie','Nature du lien','Action']];
 for(let r of rec){
  let t=r.target,lead=t||r.favs[0]||r.all[0],base=[r.key,t?code(t):'',label(lead),lead.num,t?.level||'',t?favoriteText(t):'',t?llbText(t):'',t?potentialText(t):'',r.reason];
  let entries=[...r.donors.map(x=>[x,r.category==='sale'?'Vente à envisager : vérifier soutien / spécial / LLB':r.target?.max?'Cible terminée : vérifier le besoin':'Compatible à vérifier']),...r.uncertain.map(x=>[x,'Contrôle supplémentaire']),...r.reserved.map(x=>[x,'Préserver']),...r.protectedCopies.map(x=>[x,'Protéger'])];
  if(!t)entries=r.all.map(i=>[{i,why:favoriteText(i)},'Choisir la cible / protéger']);
  if(!entries.length)adviceRows.push([...base,'','','','','Vérifier']);
  for(let [x,a] of entries)adviceRows.push([...base,code(x.i),x.i.num,x.i.level,x.why,a])
 }
 sheet('Renforcement',[4,3,7,3,3,5,5,6,9,3,3,3,10,7],adviceRows);
 sheet('Règles des formes',[3,8,7],[['N° OPTC','Nom','Règle personnelle'],...Object.entries(s.formPolicy||DEFAULT_FORM_POLICY).map(([n,v])=>[n,catalogue[n]?.[0]||'',formPolicyText[v]||v])]);
 sheet('Journal',[5,4,4,7,4,3,3,6],[['Date','Mouvement','Cible','Nom cible','Copie archivée','N° OPTC','Niveau','Nom'],...(s.maintenanceLog||[]).flatMap(e=>e.removed.map(x=>[e.date,historyName[e.action],e.target?'P'+String(e.target.id).padStart(4,'0'):'',e.target?.name||'',code(x.item),x.item.num,x.item.level,label(x.item)]))]);
 sheet('Imports',[5,8,4,4,4],[['Source','Capture','Importés','Restants','Date'],...s.batches.map(b=>[b.kind,b.file,b.count,s.items.filter(i=>i.batch===b.id).length,b.date])]);
 files.push(['content.xml',content+'</office:spreadsheet></office:body></office:document-content>'],['META-INF/manifest.xml',manifest+'</manifest:manifest>']);return zip(files)
}
$('export').onclick=()=>{try{download(ods(state,groups),'Ma-box-OPTC.ods',mime)}catch{alert("Impossible de créer l’ODS. Sauvegarde d’abord en JSON.")}};
// Grand Large v4. Les données restent locales, aucune capture ne quitte le navigateur.
let catalogue=Object.assign(Object.create(null),LOCAL_RESOURCES.catalogue||{});
let indexPortraits=(LOCAL_RESOURCES.indexPortraits||[]).map(([n,v,k])=>[String(n),Uint8Array.from(atob(v),c=>c.charCodeAt(0)),String(k)]);
let cacheMatch=new WeakMap();
function suggest(item){
 if(cacheMatch.has(item))return cacheMatch.get(item);
 let first=Infinity,second=Infinity,id='',runner='';
 for(let [k,sig] of indexPortraits){
  let score=dist(item.sig,sig,second);
  if(score<first){
   if(id!==k){second=first;runner=id}
   first=score;id=k
  }else if(k!==id&&score<second){second=score;runner=k}
 }
 let result={id,first,second,runner,good:first<=17 && second-first>=7};
 cacheMatch.set(item,result);return result
}
function assign(i,k){
 let v=catalogue[k];if(!v)return;
 i.num=k;i.name=v[0];i.family='OPTC-'+v[3];i.auto=true
}
function unitTitle(k){let v=catalogue[k];return v?'N° '+k+' · '+v[0]+' · '+(v[1]||'type variable')+' · '+(v[2]==='6+'?'6+':v[2]+'★'):''}

const atlas=LOCAL_RESOURCES.atlas||{pics:{},sheets:[]},sheetsURL={},baseRev=LOCAL_RESOURCES.revision||"manual";
let patch={},revision=baseRev,extraMode='priority';
function portrait(n,file=''){
 let key=file||n.padStart(4,'0'),f=patch[key],j=(atlas.pics[key]||atlas.pics[n.padStart(4,'0')])-1;
 if(f)return '<img class="dbpic" alt="N° '+n+'" src="'+f.url+'">';
 if(!Number.isFinite(j))return '<div class="dbpic">Image absente</div>';
 let m=Math.floor(j/100);
 if(!sheetsURL[m])sheetsURL[m]=URL.createObjectURL(new Blob([Uint8Array.from(atob(atlas.sheets[m].split(',')[1]),x=>x.charCodeAt(0))],{type:'image/webp'}));
 return '<div class="dbpic" role="img" aria-label="N° '+n+'" style="background-image:url('+sheetsURL[m]+');background-size:1000% 1000%;background-position:'+((j%10)*100/9)+'% '+(Math.floor(j%100/10)*100/9)+'%"></div>'
}
// La signature fait 9 × 8 cases. Un décalage ne sert qu’au classement manuel.
function alignedDistance(a,b,best){
 for(let dy=-2;dy<=2;dy++)for(let dx=-1;dx<=1;dx++){
  if(!dx&&!dy)continue;
  let penalty=1.5*(Math.abs(dx)+Math.abs(dy)),width=(9-Math.abs(dx))*3,height=8-Math.abs(dy);
  let length=width*height,sum=0,limit=(best-penalty)*length;
  for(let y=0;y<height&&sum<limit;y++){
   let sa=(y+Math.max(0,dy))*27+Math.max(0,dx)*3,sb=(y+Math.max(0,-dy))*27+Math.max(0,-dx)*3;
   for(let j=0;j<width;j++)sum+=Math.abs(a[sa+j]-b[sb+j])
  }
  if(sum<limit)best=sum/length+penalty
 }
 return best
}
function shortlist(i){
 let ranked=new Map(),uncertain=!suggest(i).good;
 for(let [k,sig,file] of indexPortraits){
  let cost=dist(i.sig,sig);
  if(uncertain)cost=alignedDistance(i.sig,sig,cost);
  if(!ranked.has(k)||ranked.get(k).cost>cost)ranked.set(k,{k,cost,file})
 }
 return [...ranked.values()].sort((a,b)=>a.cost-b.cost).slice(0,6)
}
function identifyDialog(i){
 let choices=shortlist(i),holder=document.createElement('div'),keys=[],selected='',skipTo=null;
 holder.className='stack';holder.style.marginBottom='12px';
 holder.innerHTML='<div class="eyebrow">'+(suggest(i).good?'Comparaison des portraits':'Identification incertaine · à confirmer')+'</div><div class="comparison"><div>'+sourcePicture(i)+'Ma capture</div><div><div id="preview"></div>Catalogue OPTC</div></div><b id="candidate"></b><div id="options" class="options"></div><input id="lookup" aria-label="Rechercher dans le catalogue" placeholder="Nom anglais ou numéro OPTC"><select id="results" aria-label="Sélectionner un portrait"></select><div class="row"><button id="take">Remplir la fiche</button><button class="primary" id="nextID">Valider et suivant →</button><button id="passID">Passer</button></div><small>« Valider et suivant » enregistre le portrait sélectionné, puis ouvre la prochaine fiche sans numéro.</small>';
 $('name').parentNode.before(holder);
 function preview(k){
  selected=k;$('results').value=k;
  $('preview').innerHTML=k?portrait(k,choices.find(x=>x.k===k)?.file):'—';
  $('candidate').textContent=k?unitTitle(k):'Aucun résultat';
  $('take').disabled=$('nextID').disabled=!k;
  $('options').innerHTML=keys.slice(0,6).map(n=>'<button class="'+(k===n?'chosen':'')+'" data-key="'+n+'">'+portrait(n,choices.find(x=>x.k===n)?.file)+n+'</button>').join('')
 }
 function search(){
  let q=$('lookup').value.trim().toLowerCase();
  keys=q?Object.keys(catalogue).filter(k=>k===q||catalogue[k][0].toLowerCase().includes(q)).slice(0,150):choices.map(x=>x.k);
  $('results').innerHTML=keys.map(k=>'<option value="'+k+'">'+E(unitTitle(k))+'</option>').join('');
  if(!q&&i.num&&catalogue[i.num]){if(!keys.includes(i.num)){keys.unshift(i.num);$('results').innerHTML=keys.map(k=>'<option value="'+k+'">'+E(unitTitle(k))+'</option>').join('')}preview(i.num)}else preview(keys[0]||'')
 }
 function fill(k){if(!catalogue[k])return;$('num').value=k;$('name').value=catalogue[k][0];$('family').value='OPTC-'+catalogue[k][3]}
 $('lookup').oninput=search;$('results').onchange=e=>preview(e.target.value);
 $('options').onclick=e=>{let b=e.target.closest('[data-key]');if(b)preview(b.dataset.key)};
 $('take').onclick=()=>{fill(selected);$('name').focus()};
 function next(){let rest=state.items.filter(x=>x.id!==i.id&&!x.num),target=rest.find(x=>x.id>i.id)||rest[0];if(target)edit(target.id);else tip('Fin de la file de vérification')}
 $('nextID').onclick=()=>{fill(selected);$('save').click();if(!modal.open)next()};
 $('passID').onclick=()=>{modal.close();next()};
 $('num').onchange=()=>{let k=$('num').value.trim();if(catalogue[k]){fill(k);$('lookup').value=k;search()}else if($('family').value.startsWith('OPTC-')){$('family').value='';$('name').value=''}}
 if(i.num&&catalogue[i.num]){$('lookup').value=i.num}search();modal.scrollTop=0
}
const advice={};
function families(){
 let rows=new Map();
 for(let [n,v] of Object.entries(catalogue)){
  if(!rows.has(v[3]))rows.set(v[3],{id:v[3],forms:[],owned:[]});
  if(['6','6+'].includes(v[2]))rows.get(v[3]).forms.push(n)
 }
 for(let i of state.items)rows.get(catalogue[i.num]?.[3])?.owned.push(i);
 return [...rows.values()].filter(r=>r.forms.some(n=>catalogue[n][2]==='6+')).map(r=>{
  r.diff=new Set(r.forms.map(n=>catalogue[n][1]).filter(Boolean)).size>1;
  r.special=advice[r.id];return r
 }).sort((a,b)=>!!b.special-!!a.special||!!b.owned.length-!!a.owned.length||b.diff-a.diff)
}
function showEvo(){
 let rows=families(),visible=rows.filter(r=>({priority:r.special||r.diff,owned:r.owned.length,all:true})[extraMode]);
 main.innerHTML='<div class="panel"><div class="eyebrow">Avant une fusion</div><h2>Super-évolutions à conserver</h2><p>Les formes et changements de type sont affichés si ton catalogue local les contient. Compare leur utilité avant toute fusion.</p><div class="row">'+[['priority','Priorités'],['owned','Dans ma box'],['all','Toutes les familles']].map(([k,t])=>'<button data-mode="'+k+'" class="'+(k===extraMode?'primary':'')+'">'+t+'</button>').join('')+'<small>'+visible.length+' familles · '+state.items.filter(i=>!i.num).length+' cartes non identifiées</small></div><small>Les conseils sont indicatifs. Vérifie le numéro en jeu, puis ouvre ta carte et coche « Protéger cette copie » si nécessaire. <a target="_blank" rel="noopener" href="https://www.reddit.com/r/OnePieceTC/comments/17rr5gu/">Avis de joueurs</a></small></div>'+
 (visible.map(r=>'<div class="panel"><span class="tag '+(r.special?'':'amber')+'">'+(r.special?'Conservation conseillée':r.diff?'Changement de type':'À comparer')+'</span><h3>'+E(r.special?.[0]||catalogue[r.forms[0]][0])+'</h3><p>'+E(r.special?.[1]||'Compare les capacités et les équipes qui utilisent ces formes.')+'</p><div class="row">'+r.forms.map(n=>'<div style="text-align:center">'+portrait(n)+'<b>N° '+n+'</b><br>'+E(catalogue[n][1]||'Multiple')+' · '+(catalogue[n][2]==='6+'?'6+':'6★')+'<br><small>'+r.owned.filter(i=>i.num===n).length+' en box</small></div>').join('')+'</div>'+(r.owned.length?'<details><summary>Mes exemplaires ('+r.owned.length+')</summary><div class="cards">'+r.owned.map(tile).join('')+'</div></details>':'')+'</div>').join('')||'<div class="panel">Aucune famille correspondante identifiée.</div>');
 main.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{extraMode=b.dataset.mode;showEvo()})
}
// A resource pack can only be loaded at local build time. There is no remote download.
function bootCatalogue(){
 const count=Object.keys(catalogue).length;
 $('catstatus').textContent=count?count+' fiches du catalogue local':'Aucun catalogue local : mode manuel';
 $('resourceStatus').hidden=!!count;
}
$('rescan').onclick=async()=>{
 let work=state.items.filter(i=>i.pic&&!i.num&&!i.name&&!i.family);
 if(!work.length){tip('Aucune fiche vierge à analyser.');return}
 let candidates=[],stop=false,rev=revision,offsets=new Map();
 modal.innerHTML='<h2>Recalage par capture</h2><p>Seules les fiches sans numéro, nom ni famille seront analysées. Garde cet onglet ouvert.</p><progress id="doneScan" max="'+work.length+'" value="0" style="width:100%"></progress><p id="countScan"></p><button id="stopScan">Arrêter</button>';
 modal.showModal();$('stopScan').onclick=()=>{stop=true};modal.oncancel=e=>{e.preventDefault();stop=true};
 for(let [pos,i] of work.entries()){
  if(pos%3===0){
   $('doneScan').value=pos;$('countScan').textContent=pos+' / '+work.length+' · '+candidates.length+' résultats nets';
   await new Promise(r=>setTimeout(r,15))
  }
  if(stop||rev!==revision)break;
  try{let k=await corrected(i,offsets);if(k)candidates.push([i,k])}catch{continue}
 }
 modal.oncancel=null;
 if(stop||rev!==revision){modal.close();tip('Analyse arrêtée, aucune modification.');return}
 modal.innerHTML='<h2>'+candidates.length+' proposition(s) sur '+work.length+'</h2><p>Décoche les correspondances à écarter. Les portraits ambigus resteront sans numéro. Vérifie les propositions dans le jeu.</p><div class="row"><button id="abortScan">Annuler</button><button class="primary" id="acceptScan">Appliquer la sélection</button></div><div style="max-height:52vh;overflow:auto">'+candidates.map(([i,k],j)=>'<label class="row foot"><input type="checkbox" checked data-accept="'+j+'"><img class="smallpic" src="'+i.pic+'" alt="Capture"><div>'+portrait(k)+'</div><span style="flex:1;min-width:120px">'+E(code(i)+' → '+unitTitle(k))+'</span></label>').join('')+'</div>';
 $('abortScan').onclick=()=>modal.close();$('acceptScan').disabled=!candidates.length;
 $('acceptScan').onclick=()=>{
  if(rev!==revision){modal.close();tip('Le catalogue a changé. Relance la recherche.');return}
  let take=[...modal.querySelectorAll('[data-accept]:checked')].map(b=>candidates[+b.dataset.accept]);
  if(take.length)change(()=>{for(let [i,k] of take)assign(i,k)});
  modal.close();tip(take.length+' fiches mises à jour')
 }
}
$('identify').onclick=identifyBulk; $('pullLevels').onclick=fillOldPullLevels;
// Archive de sauvegarde sans Base64. Les JPEG et les signatures sont conservés à l’identique.
function packBox(s){
 const files=[],sig=new Uint8Array(s.items.length*216);
 const rows=s.items.map(({sig:v,pic,...rest},idx)=>{
  sig.set(v,idx*216);
  if(pic)files.push(['portraits/'+rest.id+'.jpg',Uint8Array.from(atob(pic.split(',')[1]),x=>x.charCodeAt(0))]);return rest
 });
 return zip([['inventaire.json',JSON.stringify({...s,items:rows,format:s.items.some(i=>i.sourceOmitted)||(s.maintenanceLog||[]).some(e=>e.removed.some(x=>x.item.sourceOmitted))?'GrandLarge-5':'GrandLarge-4'})],['signatures.bin',sig],...files]).slice(0,Number.MAX_SAFE_INTEGER,'application/zip')
}
function unpackBox(raw){
 const view=new DataView(raw),files=new Map(),decode=b=>new TextDecoder().decode(b);let p=0;
 while(view.getUint32(p,true)===0x04034b50){
  if(view.getUint16(p+8,true)!==0||files.size>30002)throw Error();
  let length=view.getUint32(p+18,true),len=view.getUint16(p+26,true),start=p+30+len+view.getUint16(p+28,true);
  let name=decode(new Uint8Array(raw,p+30,len)),b=new Uint8Array(raw,start,length);
  if(crc(b)!==view.getUint32(p+14,true)||files.has(name))throw Error();
  files.set(name,b);p=start+length
 }
 if(view.getUint32(p,true)!==0x02014b50)throw Error();
 const s=JSON.parse(decode(files.get('inventaire.json'))),sig=files.get('signatures.bin');
 if(!['GrandLarge-4','GrandLarge-5'].includes(s.format)||sig.length!==s.items.length*216||s.items.length>30000)throw Error();
 let light=s.format==='GrandLarge-5';delete s.format;
 s.items.forEach((i,j)=>{
  let b=files.get('portraits/'+i.id+'.jpg');
  if(!b&&!(light&&i.sourceOmitted===true)||b&&(b.length>50000||b[0]!==255||b[1]!==216))throw Error();
  i.sig=Array.from(sig.subarray(j*216,j*216+216));
  i.pic=b?'data:image/jpeg;base64,'+btoa(String.fromCharCode(...b)):'';
 });
 return s
}
$('compact').onclick=()=>download(packBox(state),'Ma-box-OPTC.zip','application/zip');
// Estimer le décalage commun à plusieurs portraits d’une même capture.
async function sampler(i){
 const im=new Image();im.src=i.pic;await im.decode();
 const canvas=document.createElement('canvas');canvas.width=canvas.height=96;
 const ctx=canvas.getContext('2d');ctx.drawImage(im,0,0,96,96);
 const pixels=ctx.getImageData(0,0,96,96).data;
 let sums=new Int32Array(97*97*3);
 for(let y=1;y<=96;y++)for(let x=1;x<=96;x++)for(let k=0;k<3;k++){
  let j=(y*97+x)*3+k;
  sums[j]=pixels[((y-1)*96+x-1)*4+k]+sums[j-3]+sums[j-291]-sums[j-294]
 }
 return (dx,dy)=>{
  let sig=new Uint8Array(216),m=0;
  for(let y=24+dy;y<72+dy;y+=6)for(let x=22+dx;x<76+dx;x+=6)for(let k=0;k<3;k++){
   let j=(y*97+x)*3+k;
   sig[m++]=Math.round((sums[j]+sums[j+1764]-sums[j+18]-sums[j+1746])/36)
  }
  return sig
 }
}
async function calibrate(items){
 let shifts=[];
 for(let i of items.slice(0,5)){
  let sample=await sampler(i),targets=new Set(shortlist(i).map(x=>x.k));
  if(i.num)targets.add(i.num);
  let refs=indexPortraits.filter(([k])=>targets.has(k)),best=14,shift;
  for(let dy=-15;dy<=15;dy++)for(let dx=-9;dx<=9;dx++){
   let sig=sample(dx,dy);
   for(let [,ref] of refs){
    let d=dist(sig,ref,best);
    if(d<best){best=d;shift=[dx,dy]}
   }
  }
  if(shift)shifts.push(shift);
  if(shifts.length>=2&&shifts.every(([x,y])=>Math.abs(x-shifts[0][0])<=1&&Math.abs(y-shifts[0][1])<=1))break
 }
 if(!shifts.length)return [0,0];
 return [0,1].map(j=>shifts.map(v=>v[j]).sort((a,b)=>a-b)[Math.floor(shifts.length/2)])
}
async function corrected(i,offsets){
 if(!offsets.has(i.batch)){
  let batch=state.items.filter(x=>x.pic&&x.batch===i.batch);
  offsets.set(i.batch,await calibrate([...batch.filter(x=>x.num),...batch.filter(x=>!x.num)]))
 }
 let xy=offsets.get(i.batch),sig=(await sampler(i))(...xy),h=suggest({sig});
 if(h.first<=17&&h.second-h.first>=7)return h.id;
 return null
}

// Interface only: catalog names, user notes, file names and data values are never sent for translation.
// French is the source. Japanese and Simplified Chinese use English as a fallback for advanced text.
const LANG_ROWS = [
  ["Ma box", "My box", "マイボックス", "我的角色箱"],
  ["Collection", "Collection", "コレクション", "角色收藏"],
  ["Doublons", "Duplicates", "重複キャラ", "重复角色"],
  ["Imports", "Imports", "インポート", "导入"],
  ["Guide", "Guide", "ガイド", "指南"],
  ["Super-évolutions", "Super Evolutions", "超進化", "超进化"],
  ["Renforcement", "Power-up", "強化", "强化"],
  ["Journal", "History", "履歴", "操作记录"],
  ["Sauvegarder ZIP", "Save ZIP", "ZIPで保存", "保存 ZIP"],
  ["JSON complet", "Full JSON", "完全JSON", "完整 JSON"],
  ["JSON léger", "Light JSON", "軽量JSON", "精简 JSON"],
  ["Restaurer", "Restore", "復元", "恢复"],
  ["Exporter en ODS ↓", "Export ODS ↓", "ODS出力 ↓", "导出 ODS ↓"],
  ["Identifier ma box", "Identify my box", "キャラを照合", "识别角色"],
  ["Reconnaître les niveaux", "Read levels", "レベルを読み取る", "识别等级"],
  ["Analyser indices LLB", "Analyze LLB clues", "LLBの手掛かりを解析", "分析 LLB 线索"],
  ["+ Tirage", "+ Recruit", "+ スカウト", "+ 招募"],
  ["+ Captures de box", "+ Box screenshots", "+ ボックス画像", "+ 角色箱截图"],
  ["Actualiser par captures", "Update from screenshots", "画像で更新", "通过截图更新"],
  ["Exemplaires", "Copies", "所持数", "角色副本"],
  ["Favoris confirmés", "Confirmed favorites", "確認済みお気に入り", "已确认收藏"],
  ["Groupes à vérifier", "Groups to review", "確認するグループ", "待检查组"],
  ["Niveaux renseignés", "Levels recorded", "記録済みレベル", "已记录等级"],
  ["Revoir les inconnus", "Review unidentified", "未識別を確認", "检查未识别角色"],
  ["Rechercher les décalages", "Recheck alignment", "位置ずれを再確認", "重新检查对齐"],
  ["Portraits : catalogue", "Portraits: catalog", "画像：カタログ", "头像：目录"],
  ["Portraits : captures", "Portraits: screenshots", "画像：スクリーンショット", "头像：截图"],
  ["Catalogue GitHub", "GitHub catalog", "GitHubカタログ", "GitHub 目录"],
  ["Vérification quotidienne en ligne", "Daily online check", "毎日オンライン確認", "每日联网检查"],
  ["Actualiser maintenant", "Update now", "今すぐ更新", "立即更新"],
  ["GitHub reçoit des demandes de fichiers publics. Aucune donnée de ta box n’est envoyée.", "GitHub receives requests for public files. No box data is sent.", "GitHubには公開ファイルのみ要求し、所持データは送信しません。", "GitHub 仅接收公共文件请求，不会收到角色箱数据。"],
  ["Initialisation du stockage local…", "Initializing local storage…", "ローカル保存を初期化中…", "正在初始化本地存储…"],
  ["Annuler la dernière modification", "Undo last change", "直前の変更を取り消す", "撤销上次修改"],
  ["Catalogue OPTC et licence", "OPTC catalog and license", "OPTCカタログとライセンス", "OPTC 目录与许可证"],
  ["Langue", "Language", "言語", "语言"],
  ["Entretien de la box · 2026.12.28-03", "Box maintenance · 2026.12.28-03", "ボックス管理 · 2026.12.28-03", "角色箱管理 · 2026.12.28-03"],
  ["Renforcer tes favoris avec les copies de leur lignée", "Power up favorites with copies from their evolution line", "同じ進化系統のキャラでお気に入りを強化", "使用同一进化系的角色强化收藏"],
  ["Choisis un favori comme cible et vérifie les copies compatibles dans OPTC.", "Choose a favorite as the target and verify compatible copies in OPTC.", "お気に入りを強化対象に選び、ゲーム内で素材の適合性を確認してください。", "选择收藏角色为强化目标，并在游戏中确认可用副本。"],
  ["Lignées avec favori et autres copies", "Lines with a favorite and other copies", "お気に入りと他のコピーがある系統", "含收藏及其他副本的进化系"],
  ["Lignées à examiner pour renforcer", "Lines to review for power-up", "強化を検討する系統", "待检查强化的进化系"],
  ["Lignées avec surplus à envisager", "Lines with potential surplus", "余剰を検討する系統", "可能有多余副本的进化系"],
  ["Lignées sans favori", "Lines without favorites", "お気に入りのない系統", "无收藏的进化系"],
  ["Statuts favoris non vérifiés", "Unverified favorite statuses", "未確認のお気に入り状態", "未确认的收藏状态"],
  ["Règles de prudence", "Safety checks", "注意事項", "注意事项"],
  ["Priorité à la conservation.", "Keep important forms first.", "重要な形態の保護を優先。", "优先保留重要形态。"],
  ["Une étoile peut clignoter. Seul un favori ou non-favori confirmé par le tri ou par toi est considéré fiable. Le niveau donne seulement un indice LLB. Le LLB contrôlé et les aptitudes potentielles se renseignent séparément. Si ces deux axes sont terminés, la vente des surplus peut être envisagée, après contrôle du soutien, du spécial et des formes alternatives. Même Lv.1 ne garantit pas une copie sans investissement. Vérifie la compatibilité dans Renforcement et conserve les variantes distinctes.", "Favorite stars can blink. Only a status verified by sorting or by you is considered reliable. Level only provides an LLB clue. Record verified LLB and Potential Abilities separately. When both are complete, consider selling surplus copies after checking Support, Special and alternatives. Even Lv.1 does not prove a copy has no investment. Confirm compatibility in the game and preserve distinct variants.", "", "收藏星标可能闪烁。只有经排序或你确认的状态才可靠。等级仅提供 LLB 线索。请分别记录已确认的 LLB 和潜在能力。两项均完成后，再检查支援、必杀技及不同形态，决定是否出售多余角色。"],
  ["Vue détaillée", "Detailed view", "詳細表示", "详细视图"],
  ["Vue compacte", "Compact view", "コンパクト表示", "紧凑视图"],
  ["Par page", "Per page", "ページ当たり", "每页"],
  ["Contrôle groupé", "Bulk review", "一括確認", "批量检查"],
  ["Nom, numéro OPTC, famille, P0001…", "Name, OPTC number, family, P0001…", "名前・OPTC番号・系統・P0001…", "名称、OPTC 编号、进化系、P0001…"],
  ["Nom, numéro, famille, P0001…", "Name, number, family, P0001…", "名前・番号・系統・P0001…", "名称、编号、进化系、P0001…"],
  ["Nom, numéro ou repère", "Name, number or local ID", "名前・番号・管理ID", "名称、编号或本地 ID"],
  ["Rechercher", "Search", "検索", "搜索"],
  ["Filtrer", "Filter", "絞り込み", "筛选"],
  ["Favoris avec copies non favorites", "Favorites with non-favorite copies", "非お気に入りのコピーがあるお気に入り", "含非收藏副本的收藏角色"],
  ["Pistes de renforcement", "Power-up candidates", "強化候補", "强化候选"],
  ["Doublons exacts à vérifier", "Exact doubles to review", "同番号の重複を確認", "待检查相同编号"],
  ["Pré-évolutions à vérifier", "Pre-evolutions to review", "進化前を確認", "待检查进化前形态"],
  ["Branches non réservées à vérifier", "Unreserved branches to review", "未予約の分岐を確認", "待检查未保留分支"],
  ["Contrôle supplémentaire", "Additional check", "追加確認", "进一步检查"],
  ["Cible à choisir", "Choose a target", "対象を選択", "选择目标"],
  ["Formes à préserver", "Forms to preserve", "保留する形態", "应保留的形态"],
  ["Sans favori identifié", "No favorite identified", "お気に入り未確認", "未识别收藏"],
  ["Surplus : vente à envisager", "Surplus: consider selling", "余剰：売却を検討", "多余：考虑出售"],
  ["Favoris avec LLB ou aptitudes à renseigner", "Favorites with LLB or abilities to record", "LLB・潜在能力の未入力お気に入り", "待填写 LLB 或潜在能力的收藏"],
  ["Améliorations contrôlées à poursuivre", "Verified upgrades remaining", "確認済みの未完了強化", "确认待完成强化"],
  ["Améliorations déclarées terminées", "Upgrades marked complete", "強化完了と記録", "已标记强化完成"],
  ["Toutes les lignées à examiner", "All lines to review", "全確認対象系統", "全部待检查进化系"],
  ["Renforcement à vérifier", "Power-up to review", "強化を確認", "待检查强化"],
  ["Cible terminée", "Target complete", "対象の強化完了", "目标已完成"],
  ["À identifier comme favori", "Identify a favorite", "お気に入りを確認", "确认收藏角色"],
  ["Copies protégées", "Protected copies", "保護キャラ", "受保护副本"],
  ["Cible proposée", "Suggested target", "提案対象", "建议目标"],
  ["Copies Lv.1 non favorites à vérifier", "Lv.1 non-favorite copies to review", "Lv.1の非お気に入り候補", "待检查 Lv.1 非收藏副本"],
  ["Surplus Lv.1 à examiner pour la vente", "Lv.1 surplus to review for sale", "Lv.1の余剰売却候補", "待考虑出售的 Lv.1 多余角色"],
  ["Copies nécessitant une vérification supplémentaire", "Copies needing additional review", "追加確認が必要なコピー", "需要进一步检查的副本"],
  ["Copies compatibles à examiner uniquement si un besoin subsiste", "Compatible copies to review only if needed", "必要な場合のみ確認する適合コピー", "仅在仍有需求时检查可用副本"],
  ["Réserves et autres formes à arbitrer", "Reserved and other forms to decide", "予約・その他の形態を判断", "保留及待决定的其他形态"],
  ["Copies protégées ou favorites", "Protected or favorite copies", "保護・お気に入りコピー", "受保护或收藏副本"],
  ["Autres exemplaires", "Other copies", "その他のコピー", "其他副本"],
  ["Conservation des formes : tes règles", "Form preservation: your rules", "形態の保留ルール", "形态保留：你的规则"],
  ["Une règle concerne le numéro OPTC, pas une copie en particulier. Un favori ou une réservation locale reste prioritaire.", "A rule applies to the OPTC number, not an individual copy. A favorite or local reservation takes priority.", "ルールは個別のコピーではなくOPTC番号に適用され、お気に入りや個別予約が優先されます。", "规则针对 OPTC 编号，而非单个副本。收藏或本地保留优先。"],
  ["Règle générale (à arbitrer si branche ordinaire)", "General rule (review ordinary branches)", "一般ルール（通常分岐は要判断）", "通用规则（普通分支需判断）"],
  ["Réserver cette forme", "Reserve this form", "この形態を保留", "保留此形态"],
  ["Ne pas réserver cette forme", "Do not reserve this form", "この形態を保留しない", "不保留此形态"],
  ["Forme réservée selon ta règle personnelle", "Form reserved by your personal rule", "個人ルールで保留", "按个人规则保留"],
  ["Forme alternative significative à préserver", "Significant alternative form to preserve", "保留すべき重要な別形態", "应保留的重要其他形态"],
  ["Forme plus évoluée à préserver", "More evolved form to preserve", "保留すべき上位形態", "应保留的更高级形态"],
  ["Branche ordinaire ou non démontrée : à arbitrer", "Ordinary or unverified branch: decide", "通常・未確認分岐：要判断", "普通或未确认分支：需判断"],
  ["Même numéro OPTC", "Same OPTC number", "同じOPTC番号", "相同 OPTC 编号"],
  ["Pré-évolution de la cible (chemin catalogue)", "Pre-evolution of target (catalog path)", "対象の進化前（カタログ）", "目标进化前形态（目录路径）"],
  ["Branche de la même lignée non réservée", "Unreserved branch of the same line", "同系統の未予約分岐", "同一进化系未保留分支"],
  ["compatibilité à confirmer en jeu", "confirm compatibility in game", "ゲーム内で適合性を確認", "在游戏内确认兼容性"],
  ["favori non vérifié", "favorite status unverified", "お気に入り未確認", "收藏状态未确认"],
  ["niveau différent de 1 ou illisible", "level not 1 or unreadable", "Lv.1以外・判読不可", "等级不为 1 或无法读取"],
  ["Choisir cette cible", "Choose this target", "この対象を選択", "选择此目标"],
  ["Choisir la cible", "Choose the target", "対象を選択", "选择目标"],
  ["Cible choisie ✓", "Target selected ✓", "選択済み ✓", "已选目标 ✓"],
  ["Cible choisie par toi", "Target chosen by you", "指定した対象", "你选择的目标"],
  ["Seul favori de cette forme", "Only favorite of this form", "この形態で唯一のお気に入り", "该形态唯一收藏"],
  ["Favori évolué de la lignée", "Evolved favorite of the line", "同系統の進化済みお気に入り", "进化后的收藏角色"],
  ["Favori au niveau numérique le plus élevé", "Favorite with highest numeric level", "数値レベルが最も高いお気に入り", "数字等级最高的收藏"],
  ["Favoris à départager (niveau ou améliorations à vérifier)", "Choose between favorites (check levels or upgrades)", "お気に入りを比較（レベル・強化を確認）", "比较收藏（检查等级或强化）"],
  ["Plusieurs formes favorites utiles : choisis laquelle renforcer", "Several useful favorite forms: choose which to power up", "複数の有用なお気に入り：強化対象を選択", "多个有用收藏形态：选择强化目标"],
  ["Aucun favori identifié : vérifier la nouvelle acquisition", "No favorite identified: check the new acquisition", "お気に入り未確認：新規取得を確認", "未识别收藏：检查新获得角色"],
  ["Renforcement effectué", "Power-up completed", "強化済み", "已强化"],
  ["Vente effectuée", "Sale completed", "売却済み", "已出售"],
  ["Enregistrer un renforcement effectué", "Record completed power-up", "実行済み強化を記録", "记录已完成强化"],
  ["Enregistrer une vente effectuée", "Record completed sale", "実行済み売却を記録", "记录已完成出售"],
  ["Aucune lignée dans ce filtre", "No line in this filter", "該当する系統なし", "此筛选无进化系"],
  ["Change le filtre ou vérifie les favoris dans la collection.", "Change the filter or verify favorites in Collection.", "フィルターを変更するかお気に入りを確認してください。", "更改筛选或在收藏中确认角色。"],
  ["Précédent", "Previous", "前へ", "上一页"],
  ["← Précédent", "← Previous", "← 前へ", "← 上一页"],
  ["Suivant →", "Next →", "次へ →", "下一页 →"],
  ["Favori confirmé", "Confirmed favorite", "お気に入り確認済み", "已确认收藏"],
  ["Non-favori confirmé", "Confirmed non-favorite", "非お気に入り確認済み", "已确认非收藏"],
  ["Favori estimé", "Estimated favorite", "お気に入り推定", "推测收藏"],
  ["Favori indéterminé", "Favorite status unknown", "お気に入り不明", "收藏状态未知"],
  ["Identification auto", "Auto identification", "自動識別", "自动识别"],
  ["À identifier", "Unidentified", "未識別", "未识别"],
  ["Réservé localement", "Locally reserved", "ローカル予約済み", "本地保留"],
  ["Réservation locale", "Local reservation", "ローカル予約", "本地保留"],
  ["Améliorations terminées", "Upgrades complete", "強化完了", "强化完成"],
  ["Niveau auto", "Auto level", "自動レベル", "自动识别等级"],
  ["Niveau contrôlé", "Verified level", "レベル確認済み", "已确认等级"],
  ["Niveau saisi", "Entered level", "入力レベル", "手动等级"],
  ["Niveau à vérifier", "Level to review", "レベル要確認", "待检查等级"],
  ["Niveau illisible", "Level unreadable", "レベル判読不可", "等级不可读"],
  ["LLB inconnu", "LLB unknown", "LLB不明", "LLB 未知"],
  ["LLB à améliorer (saisi)", "LLB needs improvement (entered)", "LLB未完了（入力済み）", "LLB 待提升（已填写）"],
  ["LLB terminé (saisi)", "LLB complete (entered)", "LLB完了（入力済み）", "LLB 已完成（已填写）"],
  ["LLB non applicable (saisi)", "LLB not applicable (entered)", "LLB対象外（入力済み）", "LLB 不适用（已填写）"],
  ["LLB", "LLB", "LLB", "LLB"],
  ["LLB contrôlé en jeu", "LLB verified in game", "ゲーム内で確認したLLB", "游戏内确认的 LLB"],
  ["LLB contrôlé", "Verified LLB", "確認済みLLB", "已确认 LLB"],
  ["Inconnu", "Unknown", "不明", "未知"],
  ["Inconnues", "Unknown", "不明", "未知"],
  ["À améliorer", "Needs improvement", "未完了", "待提升"],
  ["Terminé", "Complete", "完了", "已完成"],
  ["Non applicable", "Not applicable", "対象外", "不适用"],
  ["Non applicables", "Not applicable", "対象外", "不适用"],
  ["À améliorer (palier non saisi)", "Needs improvement (stage unspecified)", "未完了（段階未入力）", "待提升（阶段未填写）"],
  ["Terminé (palier non saisi)", "Complete (stage unspecified)", "完了（段階未入力）", "已完成（阶段未填写）"],
  ["Toutes maximisées", "All maxed", "全て最大", "全部满级"],
  ["Aptitudes potentielles", "Potential Abilities", "潜在能力", "潜在能力"],
    ["Détecter bordures arc-en-ciel", "Detect rainbow frames", "Detect rainbow frames", "Detect rainbow frames"],
  ["Détection des bordures arc-en-ciel", "Rainbow frame detection", "Rainbow frame detection", "Rainbow frame detection"],
  ["Analyse locale des captures d’origine. Les valeurs d’aptitudes saisies à la main ne sont jamais modifiées.", "Local analysis of original screenshots. Manually entered Potential Abilities are never changed.", "Local analysis of original screenshots. Manually entered Potential Abilities are never changed.", "Local analysis of original screenshots. Manually entered Potential Abilities are never changed."],
  ["Enregistrer les indices visuels", "Save visual evidence", "Save visual evidence", "Save visual evidence"],
  ["Bordure arc-en-ciel détectée", "Rainbow frame detected", "Rainbow frame detected", "Rainbow frame detected"],
  ["Bordure arc-en-ciel à vérifier", "Check rainbow frame", "Check rainbow frame", "Check rainbow frame"],
  ["Bordure détectée", "Frame detected", "Frame detected", "Frame detected"],
  ["Saisie manuelle conservée", "Manual entry preserved", "Manual entry preserved", "Manual entry preserved"],
  ["Bordure arc-en-ciel détectée · saisie manuelle conservée", "Rainbow frame detected · manual entry preserved", "Rainbow frame detected · manual entry preserved", "Rainbow frame detected · manual entry preserved"],
  ["Aptitudes maximisées déduites (bordure arc-en-ciel)", "Potential Abilities inferred maxed (rainbow frame)", "Potential Abilities inferred maxed (rainbow frame)", "Potential Abilities inferred maxed (rainbow frame)"],
  ["Aptitudes inconnues · bordure à vérifier", "Potential Abilities unknown · check frame", "Potential Abilities unknown · check frame", "Potential Abilities unknown · check frame"],
  ["Aptitudes déduites de la bordure ; LLB terminé", "Potential Abilities inferred from frame; LLB complete", "Potential Abilities inferred from frame; LLB complete", "Potential Abilities inferred from frame; LLB complete"],
  ["Aptitudes et LLB5 déduits : à confirmer", "Potential Abilities and LLB5 inferred: verify", "Potential Abilities and LLB5 inferred: verify", "Potential Abilities and LLB5 inferred: verify"],
  ["Aptitudes déduites de la bordure", "Potential Abilities inferred from frame", "Potential Abilities inferred from frame", "Potential Abilities inferred from frame"],
  ["Portraits détectés", "Detected portraits", "Detected portraits", "Detected portraits"],
  ["Portraits à vérifier", "Portraits to verify", "Portraits to verify", "Portraits to verify"],
  ["Aucune capture de box à analyser.", "No box screenshots to analyze.", "No box screenshots to analyze.", "No box screenshots to analyze."],
  ["Réserves automatiques pour une évolution absente", "Automatic reserves for an unowned evolution", "Automatic reserves for an unowned evolution", "Automatic reserves for an unowned evolution"],
  ["Ces copies ne sont pas bloquées dans OPTC. Si tu as déjà consommé l’une d’elles, tu peux l’enregistrer ici. La forme alternative peut rester absente de ta collection.", "These copies are not locked in OPTC by Grand Large. If you have already consumed one, you can record it here. The alternative form may remain missing from your collection.", "These copies are not locked in OPTC by Grand Large. If you have already consumed one, you can record it here. The alternative form may remain missing from your collection.", "These copies are not locked in OPTC by Grand Large. If you have already consumed one, you can record it here. The alternative form may remain missing from your collection."],
  ["Je confirme que les réserves cochées ont été consommées dans le jeu.", "I confirm that the selected reserves have been consumed in the game.", "I confirm that the selected reserves have been consumed in the game.", "I confirm that the selected reserves have been consumed in the game."],
  ["Les favoris et unités protégées restent exclus. Une réserve automatique peut être enregistrée après un renforcement réellement effectué.", "Favorites and protected copies remain excluded. An automatic reserve can be recorded after a power-up actually performed.", "Favorites and protected copies remain excluded. An automatic reserve can be recorded after a power-up actually performed.", "Favorites and protected copies remain excluded. An automatic reserve can be recorded after a power-up actually performed."],
  ["Analyse arrêtée, aucune modification.", "Analysis stopped; no changes made.", "Analysis stopped; no changes made.", "Analysis stopped; no changes made."],
  ["Une capture de même empreinte existe déjà. Passe-la sauf si tu veux volontairement la réexaminer.", "A screenshot with the same fingerprint was already observed. Skip it unless you intentionally want to review it again.", "A screenshot with the same fingerprint was already observed. Skip it unless you intentionally want to review it again.", "A screenshot with the same fingerprint was already observed. Skip it unless you intentionally want to review it again."],
  ["Recouvrement probable", "Likely overlap", "Likely overlap", "Likely overlap"],
  ["Recouvrement ambigu : contrôle manuel", "Ambiguous overlap: manual review", "Ambiguous overlap: manual review", "Ambiguous overlap: manual review"],
  ["Les cases communes sont proposées comme exclusions. Vérifie les deux rangées avant de valider.", "Shared cells are proposed for exclusion. Check both rows before confirming.", "Shared cells are proposed for exclusion. Check both rows before confirming.", "Shared cells are proposed for exclusion. Check both rows before confirming."],
  ["Un motif répété ou un écart visuel peut correspondre à de vrais doublons. Rien n’est exclu automatiquement.", "A repeated pattern or visual discrepancy may represent real duplicates. Nothing is excluded automatically.", "A repeated pattern or visual discrepancy may represent real duplicates. Nothing is excluded automatically.", "A repeated pattern or visual discrepancy may represent real duplicates. Nothing is excluded automatically."],
  ["Comparer les captures", "Compare screenshots", "Compare screenshots", "Compare screenshots"],
  ["Capture précédente", "Previous screenshot", "Previous screenshot", "Previous screenshot"],
  ["Capture actuelle", "Current screenshot", "Current screenshot", "Current screenshot"],
  ["Tout réintégrer", "Include all again", "Include all again", "Include all again"],
  ["Exclure les cases communes", "Exclude shared cells", "Exclude shared cells", "Exclude shared cells"],
  ["Aucun recouvrement suffisamment similaire détecté. Vérifie le cadrage et les éventuelles cases déjà comptées.", "No sufficiently similar overlap detected. Check the grid and any cells already counted.", "No sufficiently similar overlap detected. Check the grid and any cells already counted.", "No sufficiently similar overlap detected. Check the grid and any cells already counted."],
  ["Nouvelle lignée : ajout proposé, à confirmer", "New evolution family: proposed addition, verify", "New evolution family: proposed addition, verify", "New evolution family: proposed addition, verify"],
  ["Les numéros uniques et nouvelles lignées sont proposés. Un même numéro peut aussi être une nouvelle copie : vérifie les propositions. Les doublons et évolutions demandent un choix. Aucune modification avant validation.", "Unique numbers and new evolution families are proposed. A matching number may also be a new copy: verify the suggestions. Duplicates and evolutions require a choice. No changes before confirmation.", "Unique numbers and new evolution families are proposed. A matching number may also be a new copy: verify the suggestions. Duplicates and evolutions require a choice. No changes before confirmation.", "Unique numbers and new evolution families are proposed. A matching number may also be a new copy: verify the suggestions. Duplicates and evolutions require a choice. No changes before confirmation."],
  ["Capture de même empreinte déjà observée. Traiter malgré tout ces portraits ?", "A screenshot with the same fingerprint was already observed. Process these portraits anyway?", "A screenshot with the same fingerprint was already observed. Process these portraits anyway?", "A screenshot with the same fingerprint was already observed. Process these portraits anyway?"],
  ["Recouvrement prudent entre captures du même lot et ajouts différentiels proposés, avec validation explicite. Le japonais et le chinois simplifié sont en bêta : certains textes avancés utilisent encore l’anglais ou le français.", "Conservative overlap detection within a batch and proposed differential additions, with explicit confirmation. Japanese and Simplified Chinese are in beta; some advanced text uses English or French.", "Conservative overlap detection within a batch and proposed differential additions, with explicit confirmation. Japanese and Simplified Chinese are in beta; some advanced text uses English or French.", "Conservative overlap detection within a batch and proposed differential additions, with explicit confirmation. Japanese and Simplified Chinese are in beta; some advanced text uses English or French."],
  ["Ajoute les tirages ou captures de nouveaux exemplaires uniquement. Ajuste la grille et décoche les cases incomplètes ou déjà comptées. Les recouvrements probables sont proposés uniquement entre deux captures consécutives du même lot. Les motifs ambigus restent sélectionnés. Vérifie les deux rangées.", "Add recruits or screenshots of new copies only. Adjust the grid and deselect incomplete or already counted cells. Likely overlaps are proposed only between consecutive screenshots in the same batch. Ambiguous patterns remain selected. Compare both rows.", "Add recruits or screenshots of new copies only. Adjust the grid and deselect incomplete or already counted cells. Likely overlaps are proposed only between consecutive screenshots in the same batch. Ambiguous patterns remain selected. Compare both rows.", "Add recruits or screenshots of new copies only. Adjust the grid and deselect incomplete or already counted cells. Likely overlaps are proposed only between consecutive screenshots in the same batch. Ambiguous patterns remain selected. Compare both rows."],
["Aptitudes potentielles inconnues", "Potential Abilities unknown", "潜在能力不明", "潜在能力未知"],
  ["Aptitudes potentielles à améliorer", "Potential Abilities need improvement", "潜在能力未完了", "潜在能力待提升"],
  ["Aptitudes potentielles maximisées", "Potential Abilities maxed", "潜在能力最大", "潜在能力已满级"],
  ["Aptitudes potentielles non applicables", "Potential Abilities not applicable", "潜在能力対象外", "潜在能力不适用"],
  ["palier 5 probable (indice de capture)", "stage 5 likely (screenshot clue)", "段階5の可能性（画像の手掛かり）", "可能为阶段5（截图线索）"],
  ["indice LLB0, à confirmer", "LLB0 clue, verify", "LLB0の可能性（要確認）", "LLB0 线索，待确认"],
  ["niveau ≤99 : palier non démontré", "level ≤99: stage not established", "Lv.99以下：段階不明", "等级 ≤99：无法确认阶段"],
  ["aucun indice fiable", "no reliable clue", "信頼できる手掛かりなし", "无可靠线索"],
  ["Améliorations à poursuivre (saisie)", "Upgrades remaining (entered)", "強化未完了（入力済み）", "待继续强化（已填写）"],
  ["Améliorations déclarées terminées : ne pas consommer les copies sans besoin.", "Upgrades marked complete: do not consume copies without a reason.", "強化完了済み：不要な消費はしないでください。", "已标记强化完成：不要无故消耗副本。"],
  ["Contrôle le LLB, les aptitudes, le soutien et les autres améliorations en jeu.", "Check LLB, Potential Abilities, Support and other upgrades in game.", "ゲーム内でLLB・潜在能力・サポートなどを確認してください。", "在游戏中检查 LLB、潜在能力、支援及其他强化。"],
  ["LLB et aptitudes déclarés terminés", "LLB and abilities marked complete", "LLB・潜在能力完了と記録", "LLB 和潜在能力已标记完成"],
  ["Aptitudes terminées ; LLB5 déduit à confirmer", "Abilities complete; inferred LLB5 to verify", "潜在能力完了・推定LLB5要確認", "潜在能力完成；推断 LLB5 待确认"],
  ["vente à envisager après contrôle du soutien, du spécial et des réserves.", "consider sale after checking Support, Special and reserved forms.", "サポート・必殺技・保留形態を確認して売却を検討。", "检查支援、必杀技及保留形态后考虑出售。"],
  ["Fermer", "Close", "閉じる", "关闭"],
  ["Annuler", "Cancel", "キャンセル", "取消"],
  ["Enregistrer", "Save", "保存", "保存"],
  ["Informations manquantes uniquement", "Missing information only", "未入力情報のみ", "仅缺失信息"],
  ["Renseigne uniquement les valeurs contrôlées dans le jeu. Les informations inconnues et les autres champs sont conservés si tu ne les modifies pas.", "Enter only values checked in game. Unknown information and other fields are kept if you do not change them.", "ゲーム内で確認した値のみ入力してください。未変更の項目は保持されます。", "仅填写游戏中已确认的值。未修改的信息将保留。"],
  ["Enregistrer les modifications", "Save changes", "変更を保存", "保存修改"],
  ["0 modification", "0 changes", "変更0件", "0 项修改"],
  ["Aucune cible dans ce filtre.", "No target in this filter.", "該当対象なし。", "此筛选无目标。"],
  ["Toute la box", "Entire box", "ボックス全体", "全部角色"],
  ["Favoris à vérifier", "Favorites to review", "お気に入り要確認", "待检查收藏"],
  ["Non-favoris confirmés", "Confirmed non-favorites", "非お気に入り確認済み", "已确认非收藏"],
  ["Tirages", "Recruits", "スカウト", "招募"],
  ["Sans numéro OPTC", "No OPTC number", "OPTC番号なし", "无 OPTC 编号"],
  ["Avec doublons possibles", "With possible duplicates", "重複候補あり", "可能有重复"],
  ["Protégés", "Reserved", "予約済み", "已保留"],
  ["Niveau à renseigner", "Level to record", "レベル未入力", "待填写等级"],
  ["Niveau automatique", "Auto level", "自動レベル", "自动等级"],
  ["Niveau contrôlé / saisi", "Verified / entered level", "確認・入力済みレベル", "已确认／手动等级"],
  ["Tous les groupes", "All groups", "全グループ", "全部组"],
  ["Favori avec autre copie du même numéro", "Favorite with another copy of same number", "同番号コピーのあるお気に入り", "有相同编号副本的收藏"],
  ["Ressemblances", "Visual matches", "外見の一致", "外观相似"],
  ["Numéros ou familles", "Numbers or families", "番号・系統", "编号或进化系"],
  ["Voir la collection", "View collection", "コレクションへ", "查看收藏"],
  ["Voir Renforcement", "View Power-up", "強化へ", "查看强化"],
  ["Les groupes sont des pistes à vérifier dans OPTC. Aucune forme différente ne doit être consommée sur la seule foi de ce regroupement. Va dans Renforcement pour les chemins d’évolution et les réserves. Aucune action dans le jeu.", "Groups are suggestions to verify in OPTC. Do not consume a different form based solely on a grouping. Use Power-up for evolution paths and reservations. No action is taken in the game.", "", "分组仅供游戏内确认。不要仅凭分组消耗不同形态。请在强化中查看进化路径和保留规则。工具不会操作游戏。"],
  ["Aucun groupe trouvé", "No group found", "グループなし", "未找到组"],
  ["Aucun portrait trouvé", "No portrait found", "画像なし", "未找到头像"],
  ["Essaie une autre recherche ou un autre filtre.", "Try another search or filter.", "検索条件を変更してください。", "尝试其他搜索或筛选条件。"],
  ["Vérifie les identifiants manquants et les évolutions absentes du catalogue. Un même code de famille permet de rapprocher deux formes.", "Check missing IDs and evolutions missing from the catalog. A family code can link two forms.", "", ""],
  ["Premier inventaire", "First inventory", "初回登録", "首次登记"],
  ["Commence par une capture de ton effectif.", "Start with a screenshot of your box.", "ボックスのスクリーンショットから始めましょう。", "从角色箱截图开始。"],
  ["Vérifie le cadrage des portraits, puis ajoute tes tirages au fil du jeu. Les captures restent sur ton appareil.", "Check the portrait grid, then add your recruits as you play. Screenshots remain on your device.", "画像の枠を確認し、プレイ中の取得キャラを追加します。画像は端末に保存されます。", "先检查头像网格，再随游戏添加招募角色。截图保存在本机。"],
  ["Lire le guide", "Read the guide", "ガイドを読む", "阅读指南"],
  ["Choisir mes captures", "Choose screenshots", "画像を選択", "选择截图"],
  ["ou dépose-les ici · PNG, JPG, WebP", "or drop them here · PNG, JPG, WebP", "ここにドロップ · PNG, JPG, WebP", "或拖放至此 · PNG, JPG, WebP"],
  ["Cadre la grille", "Frame the grid", "グリッドを調整", "调整网格"],
  ["Compare les copies", "Compare copies", "コピーを比較", "比较副本"],
  ["Garde une trace", "Keep a record", "記録を保存", "保留记录"],
  ["Utilise les rangées entières du menu Choix du perso.", "Use complete rows from the character selection menu.", "キャラ選択画面の行全体を使います。", "使用角色选择界面的完整行。"],
  ["Les numéros proposés relient les évolutions du catalogue. Vérifie les résultats dans le jeu.", "Suggested numbers link catalog evolutions. Verify results in game.", "提案番号はカタログの進化系統を結びます。ゲーム内で確認してください。", "建议编号连接目录进化关系。请在游戏中确认结果。"],
  ["Exporte tes listes pour LibreOffice et conserve une sauvegarde JSON.", "Export your lists for LibreOffice and keep a JSON backup.", "LibreOffice用に一覧を出力しJSONバックアップを保存。", "导出 LibreOffice 列表并保存 JSON 备份。"],
  ["Historique des captures", "Screenshot history", "画像履歴", "截图历史"],
  ["Le retrait d’une capture enlève les exemplaires correspondants de cet inventaire local.", "Removing a screenshot removes its corresponding copies from this local inventory.", "画像の削除は対応するローカル所持キャラを削除します。", "移除截图会从本地库存中移除对应副本。"],
  ["Retirer cet import", "Remove this import", "このインポートを削除", "移除此导入"],
  ["Aucune capture importée.", "No screenshots imported.", "インポート画像なし。", "未导入截图。"],
  ["Ma capture", "My screenshot", "自分の画像", "我的截图"],
  ["Catalogue OPTC", "OPTC catalog", "OPTCカタログ", "OPTC 目录"],
  ["Comparaison des portraits", "Portrait comparison", "画像比較", "头像对比"],
  ["Identification incertaine", "Identification uncertain", "識別不確か", "识别不确定"],
  ["À confirmer", "To confirm", "要確認", "待确认"],
  ["à confirmer", "to confirm", "要確認", "待确认"],
  ["Nom anglais ou numéro OPTC", "English name or OPTC number", "英語名またはOPTC番号", "英文名或 OPTC 编号"],
  ["Rechercher dans le catalogue", "Search catalog", "カタログ検索", "搜索目录"],
  ["Sélectionner un portrait", "Select a portrait", "画像を選択", "选择头像"],
  ["Remplir la fiche", "Fill in record", "情報を入力", "填写角色信息"],
  ["Valider et suivant →", "Confirm and next →", "確認して次へ →", "确认并下一项 →"],
  ["Passer", "Skip", "スキップ", "跳过"],
  ["« Valider et suivant » enregistre le portrait sélectionné, puis ouvre la prochaine fiche sans numéro.", "Confirm and next saves the selected portrait, then opens the next unnumbered record.", "", ""],
  ["Nom ou surnom", "Name or nickname", "名前・ニックネーム", "名称或昵称"],
  ["N° OPTC de cette forme", "OPTC number of this form", "この形態のOPTC番号", "此形态的 OPTC 编号"],
  ["Niveau affiché", "Displayed level", "表示レベル", "显示等级"],
  ["Famille d’évolution", "Evolution line", "進化系統", "进化系"],
  ["Donne le même code aux différentes formes d’une même unité. Utilise des codes distincts pour séparer deux portraits qui se ressemblent.", "Use the same code for forms of one unit. Use distinct codes to separate similar-looking portraits.", "", ""],
  ["★ Favori", "★ Favorite", "★ お気に入り", "★ 收藏"],
  ["Favori / non-favori vérifié dans le jeu ou par le tri", "Favorite/non-favorite verified in game or by sorting", "ゲームまたはソートでお気に入り状態を確認済み", "已在游戏内或通过排序确认收藏状态"],
  ["Réserver cette copie hors favoris (Grand Large)", "Reserve this copy separately (Grand Large)", "このコピーを個別に予約（Grand Large）", "单独保留此副本（Grand Large）"],
  ["Améliorations utiles terminées", "Useful upgrades complete", "必要な強化完了", "有用强化已完成"],
  ["Une étoile de favori protège déjà la copie dans le jeu. La réservation locale est facultative et sert à écarter un exemplaire non favori des recommandations ; elle ne change rien dans OPTC.", "A favorite star already protects a copy in the game. Local reservation is optional and excludes a non-favorite from recommendations; it changes nothing in OPTC.", "", "收藏星标已在游戏中保护该角色。本地保留用于排除非收藏角色，不会改变游戏数据。"],
  ["Notes", "Notes", "メモ", "备注"],
  ["Ex. conserver la forme 6+", "e.g. keep the 6+ form", "例：6+形態を保留", "例如：保留 6+ 形态"],
  ["Retirer de la box locale", "Remove from local box", "ローカルボックスから削除", "从本地角色箱移除"],
  ["Retour à ma collection", "Back to my collection", "コレクションに戻る", "返回我的收藏"],
  ["Avant une fusion", "Before a fusion", "合成前", "合成前"],
  ["Super-évolutions à conserver", "Super Evolutions to preserve", "保留する超進化", "应保留的超进化"],
  ["Priorités", "Priorities", "優先", "优先"],
  ["Dans ma box", "In my box", "ボックス内", "我的角色箱中"],
  ["Toutes les familles", "All lines", "全系統", "全部进化系"],
  ["Aucune famille correspondante identifiée.", "No matching line identified.", "該当系統なし。", "未识别匹配进化系。"],
  ["Les formes et changements de type sont affichés si ton catalogue local les contient. Compare leur utilité avant toute fusion.", "Three community-recommended lines, then type changes to review. A type change does not always justify two copies. Other lines remain available.", "", ""],
  ["Garde une 6★ et une 6+ si possible. Leurs effets diffèrent malgré le même type.", "Keep a 6★ and a 6+ if possible. Their effects differ despite the same type.", "", ""],
  ["Garde les deux formes si tu utilises INT et PSY. Le changement de type modifie les équipes compatibles.", "Keep both forms if you use INT and PSY. The type change affects compatible teams.", "", ""],
  ["Compare la 6★ INT, la 6+ INT et la 6+ QCK. Réserve les formes dont tu utilises les effets avant de fusionner.", "Compare the 6★ INT, 6+ INT and 6+ QCK. Reserve the forms whose effects you use before fusing.", "", ""],
  ["Avis de joueurs", "Player advice", "プレイヤーの助言", "玩家建议"],
  ["Mise à jour de la box", "Box update", "ボックス更新", "角色箱更新"],
  ["Journal des opérations", "Operation history", "操作履歴", "操作记录"],
  ["Les actions effectuées dans le jeu sont enregistrées ici, sans toucher à OPTC. Les exemplaires retirés sont archivés et ne comptent plus dans la box. Les imports partiels ne suppriment jamais une unité par absence.", "Actions completed in the game are recorded here without changing OPTC. Removed copies are archived and no longer counted. Partial imports never remove units merely because they are absent.", "", "在游戏中完成的操作记录在此，不修改 OPTC。移除的副本归档且不再计数。部分导入不会因角色缺席而删除角色。"],
  ["Aller au renforcement", "Go to Power-up", "強化へ", "进入强化"],
  ["Annuler le dernier mouvement enregistré", "Undo last recorded operation", "最後の操作を取り消す", "撤销上次记录操作"],
  ["Places libérées par renforcement déclaré", "Slots freed by recorded power-ups", "記録済み強化で解放した枠", "已记录强化释放的空间"],
  ["Places libérées par vente déclarée", "Slots freed by recorded sales", "記録済み売却で解放した枠", "已记录出售释放的空间"],
  ["Total des places libérées journalisées", "Total recorded freed slots", "記録済み解放枠合計", "已记录释放空间总计"],
  ["Retraits locaux (hors gain vérifié)", "Local removals (not verified gains)", "ローカル削除（確認済み解放外）", "本地移除（不计确认收益）"],
  ["Aucun mouvement enregistré. Après une fusion ou une vente en jeu, ouvre la lignée dans Renforcement.", "No operation recorded. After a fusion or sale in game, open the line in Power-up.", "ゲーム内で合成・売却したら強化画面から記録してください。", "游戏内完成合成或出售后，在强化中打开进化系进行记录。"],
  ["Exemplaires archivés", "Archived copies", "アーカイブ済みコピー", "已归档副本"],
  ["Retrait local", "Local removal", "ローカル削除", "本地移除"],
  ["Vente", "Sale", "売却", "出售"],
  ["À utiliser", "Use", "使用", "使用"],
  ["après", "after", "後に", "之后"],
  ["l’action dans OPTC. Coche uniquement les exemplaires qui ne figurent plus dans ta box en jeu. Les réserves, favoris et unités protégées n’apparaissent pas ici.", "the action in OPTC. Select only copies no longer in your in-game box. Reserved and favorite copies do not appear here.", "", "在 OPTC 完成操作后。仅勾选游戏内已不存在的副本。保留和收藏角色不显示在此。"],
  ["La vente n’est pas encore recommandée par les données de cette cible : vérifie que tu as bien vendu ces copies en jeu.", "Sale is not yet recommended for this target: check you really sold these copies in game.", "", "当前目标尚不建议出售：请确认这些副本已在游戏内出售。"],
  ["Copies effectivement consommées", "Copies actually consumed", "実際に消費したコピー", "实际消耗的副本"],
  ["Copies effectivement vendues", "Copies actually sold", "実際に売却したコピー", "实际出售的副本"],
  ["Mettre à jour la cible (facultatif)", "Update target (optional)", "対象を更新（任意）", "更新目标（可选）"],
  ["Nouveau niveau observé", "New observed level", "新しい表示レベル", "新观察到的等级"],
  ["Conserver la valeur actuelle", "Keep current value", "現在の値を維持", "保留当前值"],
  ["Améliorations utiles globales", "Overall useful upgrades", "必要な強化全体", "整体有用强化"],
  ["Terminées", "Complete", "完了", "已完成"],
  ["Pas terminées", "Not complete", "未完了", "未完成"],
  ["J’ai déjà effectué cette action dans OPTC.", "I already completed this action in OPTC.", "この操作はOPTCで実行済みです。", "我已在 OPTC 完成此操作。"],
  ["Enregistrer dans ma box", "Record in my box", "ボックスに記録", "记录到我的角色箱"],
  ["0 copie sélectionnée", "0 copies selected", "選択0件", "已选 0 个副本"],
  ["Actualisation", "Update", "更新", "更新"],
  ["Lecture de la capture…", "Reading screenshot…", "画像を読み取り中…", "正在读取截图…"],
  ["Box", "Box", "ボックス", "角色箱"],
  ["Tirage", "Recruit", "スカウト", "招募"],
  ["Arrêter l’import", "Stop import", "インポートを停止", "停止导入"],
  ["Vérifier le cadrage", "Check framing", "枠を確認", "检查裁剪"],
  ["Fais glisser la grille sur la capture. Clique sur un portrait ci-dessous pour l’exclure ou le réintégrer.", "Drag the grid over the screenshot. Click a portrait below to exclude or reinclude it.", "グリッドを画像上で移動し、下の画像をクリックして対象外・対象を切り替えます。", "在截图上拖动网格。点击下方头像排除或重新包含该角色。"],
  ["Tri FAVORIS : première case non favorite (facultatif)", "FAVORITES sort: first non-favorite cell (optional)", "お気に入り順：最初の非お気に入り位置（任意）", "收藏排序：首个非收藏位置（可选）"],
  ["Vide = indéterminé", "Blank = unknown", "空欄＝不明", "留空＝未知"],
  ["0 = tous favoris ; 1 = aucun ; 11 = cases 1 à 10 favorites. Renseigne seulement si tu as vérifié le tri.", "0 = all favorites; 1 = none; 11 = cells 1–10 are favorites. Enter only if you verified sorting.", "0＝全てお気に入り、1＝なし、11＝1～10がお気に入り。ソートを確認した場合のみ入力。", "0＝全部收藏；1＝无收藏；11＝位置 1 至 10 为收藏。仅在确认排序后填写。"],
  ["Régler la grille en pixels", "Adjust grid in pixels", "ピクセル単位でグリッド調整", "以像素调整网格"],
  ["Le pas correspond à la distance entre deux débuts de case. Après réglage, vérifie de nouveau la sélection.", "Step is the distance between adjacent cell starts. Recheck selection after adjustment.", "", ""],
  ["Gauche", "Left", "左", "左"],
  ["Haut", "Top", "上", "上"],
  ["Taille", "Size", "サイズ", "大小"],
  ["Pas horizontal", "Horizontal step", "横間隔", "水平间距"],
  ["Pas vertical", "Vertical step", "縦間隔", "垂直间距"],
  ["Colonnes", "Columns", "列", "列"],
  ["Rangées", "Rows", "行", "行"],
  ["Bonus X", "Bonus X", "ボーナスX", "奖励 X"],
  ["Bonus Y", "Bonus Y", "ボーナスY", "奖励 Y"],
  ["Ajouter le portrait bonus", "Add bonus portrait", "ボーナス画像を追加", "添加奖励角色头像"],
  ["Cadrage initial", "Reset framing", "初期枠に戻す", "初始裁剪"],
  ["Rangées contiguës", "Contiguous rows", "連続行", "相邻行"],
  ["Aligner sur la dernière rangée précédente", "Align on previous last row", "前の最終行に合わせる", "对齐上一张截图最后一行"],
  ["Hors cadre", "Out of frame", "枠外", "超出边框"],
  ["Ajouter", "Add", "追加", "添加"],
  ["★ Favori estimé si étoile détectée. Sans étoile : indéterminé (clignotement possible). Le tri renseigné prime.", "★ Favorite estimated when star detected. No star means unknown (may blink). Verified sorting takes priority.", "★ 星を検出した場合はお気に入り推定。星がなくても不明（点滅の場合あり）。ソート確認を優先。", "★ 检测到星标则推测收藏。无星标为未知（可能闪烁）。已确认排序优先。"],
  ["Les tirages sont ajoutés sans étoile. Tu peux les marquer favoris dans la collection.", "Recruits are added without a star. You can mark them as favorites in Collection.", "スカウトは星なしで追加されます。コレクションでお気に入りを設定できます。", "招募角色不带星标添加，可在收藏中标记。"],
  ["Rapprochement des captures", "Screenshot reconciliation", "画像の照合・更新", "截图比对更新"],
  ["Les identifiants locaux sont conservés. Une capture partielle ne supprime rien. Les numéros uniques et nouvelles lignées sont proposés. Un même numéro peut aussi être une nouvelle copie : vérifie les propositions. Les doublons et évolutions demandent un choix. Aucune modification avant validation.", "Local IDs are preserved. A partial screenshot removes nothing. Unique numbers are suggested, but duplicates require a choice. Nothing changes before confirmation.", "管理IDは保持されます。部分画像から削除は行いません。同番号が複数ある場合は選択が必要です。確認前は変更しません。", "保留本地 ID。部分截图不会删除角色。唯一编号会建议匹配，重复编号需选择。确认前不会修改。"],
  ["Nom, numéro ou capture", "Name, number or screenshot", "名前・番号・画像", "名称、编号或截图"],
  ["Toutes les observations", "All observations", "全観測", "全部观察"],
  ["À contrôler / ignorées", "To review / ignored", "要確認・無視", "待检查／忽略"],
  ["Rapprochements choisis", "Selected matches", "選択した照合", "已选匹配"],
  ["Nouveaux exemplaires choisis", "Selected new copies", "選択した新規コピー", "已选新副本"],
  ["Tout ignorer", "Ignore all", "全て無視", "全部忽略"],
  ["Appliquer les choix", "Apply choices", "選択を適用", "应用选择"],
  ["N° OPTC", "OPTC number", "OPTC番号", "OPTC 编号"],
  ["Action", "Action", "操作", "操作"],
  ["Ignorer", "Ignore", "無視", "忽略"],
  ["Ajouter un nouvel exemplaire distinct", "Add a distinct new copy", "別の新規コピーを追加", "添加独立的新副本"],
  ["Numéro unique : rapprochement proposé", "Unique number: match suggested", "一意の番号：照合候補", "唯一编号：建议匹配"],
  ["Numéro incertain : à contrôler", "Uncertain number: verify", "番号不明：要確認", "编号不确定：待确认"],
  ["Numéro absent : ajout ou évolution à confirmer", "Number absent: confirm addition or evolution", "所持番号なし：追加・進化を確認", "编号不存在：确认新增或进化"],
  ["Valeurs différentes : choisir la copie exacte", "Values differ: select the exact copy", "値が異なる：正しいコピーを選択", "数值不同：选择准确副本"],
  ["Plusieurs exemplaires ou observations : choix manuel", "Several copies or observations: choose manually", "複数コピー・観測：手動選択", "多个副本或观察：手动选择"],
  ["Identité saisie : vérifier la copie correspondante", "Entered identity: check corresponding copy", "識別入力済み：対応コピー確認", "已填写编号：确认对应副本"],
  ["Capture non stockée", "Screenshot not stored", "画像未保存", "截图未保存"],
  ["Image absente", "Image missing", "画像なし", "缺少图片"],
  ["Sauvegarde ultralégère", "Ultralight backup", "軽量バックアップ", "超轻量备份"],
  ["Cette copie JSON omet les captures des fiches identifiées et renseignées ; les numéros OPTC, signatures, favoris, niveaux, aptitudes, réserves et journal restent intacts. Conserve une sauvegarde complète à part si tu veux pouvoir réexaminer les captures.", "This JSON copy omits screenshots of identified, documented records. OPTC numbers, signatures, favorites, levels, abilities, reservations and history remain intact. Keep a separate full backup to revisit screenshots.", "識別・記録済み画像のみ省略し、番号・署名・お気に入り・レベル・能力・予約・履歴は保持します。元画像確認用に完全バックアップを別途保存してください。", "此 JSON 副本省略已识别并填写的截图；编号、签名、收藏、等级、能力、保留及记录均保留。请另存完整备份以便重新检查截图。"],
  ["Je confirme aussi les identifications automatiques de cette collection", "I also confirm automatic identifications in this collection", "自動識別も確認済みとする", "我也确认此收藏中的自动识别结果"],
  ["Télécharger le JSON léger", "Download light JSON", "軽量JSONをダウンロード", "下载精简 JSON"],
  ["Reconnaissance locale du niveau", "Local level recognition", "ローカルレベル認識", "本地等级识别"],
  ["Les niveaux déjà renseignés ne sont jamais remplacés. Aucune modification avant validation.", "Recorded levels are never overwritten. Nothing changes before confirmation.", "記録済みレベルは上書きしません。確認前は変更しません。", "已记录等级不会被覆盖。确认前不会修改。"],
  ["Arrêter", "Stop", "停止", "停止"],
  ["Valider la sélection", "Confirm selection", "選択を確定", "确认选择"],
  ["Analyser les couleurs de Lv.MAX", "Analyze Lv.MAX clues", "Lv.MAXの手掛かりを解析", "分析 Lv.MAX 线索"],
  ["Les portraits d’origine sont conservés. Une couleur lue est un indice, jamais une validation du LLB ou des aptitudes potentielles.", "Original portraits are preserved. A color clue is never confirmation of LLB or Potential Abilities.", "", ""],
  ["Valider les couleurs", "Confirm clues", "手掛かりを確定", "确认线索"],
  ["Recalage par capture", "Screenshot alignment", "画像位置調整", "截图对齐"],
  ["Seules les fiches sans numéro, nom ni famille seront analysées. Garde cet onglet ouvert.", "Only records without a number, name or family are analyzed. Keep this tab open.", "", ""],
  ["Décoche les correspondances à écarter. Les portraits ambigus resteront sans numéro. Vérifie les propositions dans le jeu.", "Uncheck matches to discard. Ambiguous portraits remain unnumbered. Verify suggestions in game.", "", ""],
  ["Appliquer la sélection", "Apply selection", "選択を適用", "应用选择"],
  ["Mode d’emploi", "Instructions", "使い方", "使用说明"],
  ["De la capture à la vérification en jeu", "From screenshot to in-game verification", "画像からゲーム内確認まで", "从截图到游戏内确认"],
  ["Conserver son travail", "Keep your work", "作業を保存", "保存工作"],
  ["Effectif.", "Box.", "ボックス。", "角色箱。"],
  ["Import.", "Import.", "インポート。", "导入。"],
  ["Tirage.", "Recruit.", "スカウト。", "招募。"],
  ["Identification.", "Identification.", "識別。", "识别。"],
  ["Doublons.", "Duplicates.", "重複。", "重复。"],
  ["Mise à jour.", "Update.", "更新。", "更新。"],
  ["famille", "family", "系統", "进化系"],
  ["Choisir la cible ·", "Choose target ·", "対象を選択 ·", "选择目标 ·"],
  ["indices LLB", "LLB clues", "LLB手掛かり", "LLB 线索"],
  ["Ouvrir", "Open", "開く", "打开"],
  ["Pré-évolution", "Pre-evolution", "進化前", "进化前"],
  ["Même n°", "Same number", "同番号", "相同编号"],
  ["Branche à vérifier", "Branch to verify", "分岐要確認", "待检查分支"],
  ["Enregistré dans ce navigateur • Pense à sauvegarder en JSON", "Saved in this browser • Remember to back up JSON", "ブラウザに保存済み • JSONバックアップを保存してください", "已保存在此浏览器 • 请记得备份 JSON"],
  ["Stockage local activé • Aucun envoi de captures", "Local storage active • No screenshots sent", "ローカル保存有効 • 画像送信なし", "已启用本地存储 • 不上传截图"],
  ["Stockage local indisponible. Sauvegarde en JSON avant de fermer.", "Local storage unavailable. Save JSON before closing.", "ローカル保存不可。閉じる前にJSONを保存してください。", "本地存储不可用。关闭前请保存 JSON。"],
  ["Échec du stockage local. Sauvegarde en JSON avant de fermer.", "Local storage failed. Save JSON before closing.", "ローカル保存に失敗しました。閉じる前にJSONを保存してください。", "本地存储失败。关闭前请保存 JSON。"],
  ["Session temporaire", "Temporary session", "一時セッション", "临时会话"],
  ["Disponible hors ligne", "Available offline", "オフライン利用可能", "可离线使用"],
  ["Vérification en cours…", "Checking…", "確認中…", "正在检查…"],
  ["Inventaire restauré", "Inventory restored", "ボックス復元済み", "角色箱已恢复"],
  ["Modification annulée", "Change undone", "変更を取り消しました", "修改已撤销"],
  ["Mouvement annulé dans la box locale", "Operation undone in local box", "ローカル操作を取り消しました", "本地操作已撤销"],
  ["Rapprochement annulé", "Reconciliation canceled", "照合をキャンセルしました", "比对已取消"],
  ["Analyse arrêtée, aucune modification.", "Analysis stopped, no changes.", "解析停止、変更なし。", "分析已停止，无修改。"],
  ["Aucune capture à actualiser.", "No screenshot to update.", "更新画像なし。", "没有待更新截图。"],
  ["Aucune copie compatible à enregistrer dans cette lignée.", "No compatible copy to record in this line.", "記録できる適合コピーなし。", "此进化系无可记录的兼容副本。"],
  ["Aucune fiche vierge à analyser.", "No blank record to analyze.", "解析対象の空欄なし。", "无空白记录可分析。"],
  ["Aucune rangée commune trouvée. Ajuste le cadrage manuellement.", "No matching row found. Adjust framing manually.", "共通行なし。枠を手動調整してください。", "未找到重叠行，请手动调整裁剪。"],
  ["Rangée retrouvée. Vérifie aussi le bas de la capture.", "Row found. Check the bottom of the screenshot too.", "行を検出。画像下部も確認してください。", "找到匹配行，也请检查截图底部。"],
  ["Choisis un fichier PNG, JPEG ou WebP", "Choose a PNG, JPEG or WebP file", "PNG・JPEG・WebPを選択", "选择 PNG、JPEG 或 WebP 文件"],
  ["Fin de la file de vérification", "End of review queue", "確認キュー終了", "检查队列结束"],
  ["Importe une capture ou restaure ta sauvegarde JSON.", "Import a screenshot or restore your JSON backup.", "画像をインポートするかJSONを復元してください。", "导入截图或恢复 JSON 备份。"],
  ["Le catalogue a changé. Relance la recherche.", "Catalog changed. Restart the search.", "カタログ変更。再検索してください。", "目录已更新，请重新搜索。"],
  ["Tous les niveaux lisibles sont déjà renseignés. Les tirages sans niveau ne sont pas analysés.", "All readable levels are already recorded. Recruits without levels are not analyzed.", "", ""],
  ["Toutes les fiches sont déjà renseignées.", "All records are already filled.", "全情報入力済み。", "所有记录已填写。"],
  ["Utilise les champs de la liste pour ce contrôle groupé.", "Use the fields in the list for this bulk review.", "一括確認は一覧の入力欄を使用します。", "请使用列表中的字段进行批量检查。"],
  ["Ce numéro appartient déjà à une autre famille. Vérifie le numéro ou le code.", "This number already belongs to another line. Check the number or family code.", "", ""],
  ["Indique 0, ou une première case non favorite valide.", "Enter 0 or a valid first non-favorite cell.", "0または有効な最初の非お気に入り枠を入力。", "输入 0 或有效的首个非收藏位置。"],
  ["Indique le numéro OPTC en chiffres ou laisse ce champ vide.", "Enter a numeric OPTC number or leave blank.", "OPTC番号を数字で入力するか空欄にしてください。", "输入数字 OPTC 编号或留空。"],
  ["Indique un niveau de 1 à 150, MAX ou laisse vide.", "Enter a level from 1 to 150, MAX or leave blank.", "1～150、MAXまたは空欄。", "输入 1 至 150、MAX 或留空。"],
  ["Saisis un niveau de 1 à 150, MAX, ou laisse vide.", "Enter a level from 1 to 150, MAX or leave blank.", "1～150、MAXまたは空欄。", "输入 1 至 150、MAX 或留空。"],
  ["La capture n’est pas stockée : conserve le numéro ou actualise la fiche avec une nouvelle capture.", "The screenshot is not stored. Keep the number or update with a new screenshot.", "画像未保存。番号を保持するか新しい画像で更新してください。", "截图未保存。请保留编号或用新截图更新。"],
  ["Le dernier mouvement ne peut plus être annulé sans écraser d’autres modifications. Utilise une sauvegarde précédente ou corrige la fiche.", "The last operation can no longer be undone without overwriting other changes. Use an earlier backup or edit the record.", "", ""],
  ["Les copies ont changé. Rouvre la lignée pour vérifier.", "The copies have changed. Reopen the line to review.", "コピーが変更されました。系統を開き直してください。", "副本已更改，请重新打开进化系检查。"],
  ["Numéro absent du catalogue.", "Number not in catalog.", "カタログにない番号です。", "目录中无此编号。"],
  ["Sauvegarde ZIP ou JSON invalide ou incompatible.", "Invalid or incompatible ZIP/JSON backup.", "ZIPまたはJSONが無効・非対応です。", "ZIP 或 JSON 备份无效或不兼容。"],
  ["Une copie existante est sélectionnée deux fois ou son numéro a changé. Corrige les choix avant de valider.", "An existing copy is selected twice or its number changed. Correct the choices before confirming.", "同じコピーが二重に選択されたか番号が変わりました。修正してください。", "同一现有副本被选择两次或编号已更改。确认前请修正。"],
  ["Annuler le dernier mouvement dans Grand Large uniquement ? N’effectue pas cette action si les copies sont toujours absentes du jeu.", "Undo last operation in Grand Large only? Do not do this if the copies are still absent in game.", "Grand Largeだけで操作を取り消しますか？ゲームにキャラがいない場合は実行しないでください。", "仅在 Grand Large 撤销上次操作？如果角色在游戏中仍不存在，请不要执行。"],
  ["Cette forme 6★ / 6+ peut avoir un rôle distinct. L’exclure des réserves personnelles ? Vérifie en jeu avant toute fusion ou vente.", "This 6★ / 6+ form may serve a distinct role. Remove it from personal reservations? Verify in game before fusion or sale.", "6★/6+は別の役割を持つ場合があります。保留対象から外しますか？合成・売却前に確認してください。", "此 6★／6+ 形态可能有独特用途。取消个人保留？合成或出售前请在游戏中确认。"],
  ["Fichier déjà présent. Ajouter malgré tout ces portraits ?", "File already present. Add these portraits anyway?", "ファイル登録済み。追加しますか？", "文件已存在，仍然添加这些头像？"],
  ["Retirer tous les exemplaires de cette capture de la collection locale ?", "Remove all copies from this screenshot from the local collection?", "この画像の全コピーをローカルから削除しますか？", "从本地收藏中移除此截图的所有副本？"],
  ["Impossible de créer l’ODS. Sauvegarde d’abord en JSON.", "Could not create ODS. Save JSON first.", "ODSを作成できません。先にJSONを保存。", "无法创建 ODS。请先保存 JSON。"],
  ["Aucun résultat", "No result", "結果なし", "无结果"],
  ["Remplir la fiche", "Fill in record", "情報を入力", "填写角色信息"],
  ["Conservation conseillée", "Recommended preservation", "保留推奨", "建议保留"],
  ["Changement de type", "Type change", "属性変更", "属性更改"],
  ["À comparer", "Compare", "比較", "待比较"],
  ["Mes exemplaires", "My copies", "所持コピー", "我的副本"],
  ["Les conseils sont indicatifs. Vérifie le numéro en jeu, puis ouvre ta carte et coche « Protéger cette copie » si nécessaire.", "Suggestions are indicative. Verify the number in game and reserve the copy in the record if needed.", "", ""],
  ["Vérifie les formes alternatives et les aptitudes dans le jeu.", "Check alternative forms and abilities in the game.", "別形態・能力をゲーム内で確認してください。", "在游戏内确认不同形态和能力。"],
  ["Seules les fiches sans numéro, nom ni famille seront analysées. Garde cet onglet ouvert.", "Only records without a number, name or family are analyzed. Keep this tab open.", "", ""],
  ["Une capture de même empreinte existe déjà. Passe-la sauf si tu veux volontairement la réexaminer.", "This file has already been imported. Skip it to avoid double counting.", "この画像は登録済みです。二重登録を避けてスキップしてください。", "此文件已导入，请跳过以避免重复计数。"],
  ["Certaines cases sont hors du cadre.", "Some cells are outside the frame.", "一部の枠が画像外です。", "部分位置超出边框。"],
  ["Vérifie les cases.", "Check the cells.", "枠を確認してください。", "请检查位置。"],
  ["Grand Large fonctionne localement. Les noms du catalogue restent en anglais, même si tu changes la langue de l’interface.", "Grand Large runs locally. Catalog names stay in English even if you change the interface language.", "Grand Largeは端末内で動作します。画面言語を変更してもカタログ名は英語のままです。", "Grand Large 在本地运行。即使切换界面语言，目录角色名仍保留英文。"],
  ["Version 2026.12.28-03.", "Version 2026.12.28-03.", "バージョン 2026.12.28-03。", "版本 2026.12.28-03。"],
  ["Nouvelle vue compacte, contrôle groupé, rapprochement des captures et sauvegarde légère. Le japonais et le chinois simplifié sont en bêta : certains textes avancés utilisent encore l’anglais ou le français.", "New compact view, bulk review, screenshot reconciliation and light backup. Japanese and Simplified Chinese are in beta: some advanced text still falls back to English or French.", "コンパクト表示、一括確認、画像照合、軽量バックアップを追加。日本語・簡体字中国語はベータ版のため、一部の詳しい説明は英語またはフランス語です。", "新增紧凑视图、批量检查、截图比对和精简备份。日语和简体中文处于测试阶段，部分高级说明仍使用英文或法文。"],
  ["Désactive les filtres inutiles. Prends des captures dans l’ordre avec une ligne commune. Renseigne la première case non favorite si tu as vérifié le tri, car les étoiles peuvent clignoter.", "Disable unnecessary filters. Take screenshots in order with an overlapping row. Enter the first non-favorite cell if sorting was verified, since stars may blink.", "不要な絞り込みを解除し、1行重ねて順番に撮影します。星は点滅するため、ソートを確認した場合は最初の非お気に入り枠を入力します。", "关闭不必要的筛选。按顺序截图，保留一行重叠。星标可能闪烁，若确认排序请填写首个非收藏位置。"],
  ["Ajoute les tirages ou captures de nouveaux exemplaires uniquement. Ajuste la grille et décoche les cases incomplètes ou déjà comptées. Les recouvrements probables sont proposés uniquement entre deux captures consécutives du même lot. Les motifs ambigus restent sélectionnés. Vérifie les deux rangées.", "Add only recruits or screenshots of new copies. Adjust the grid and uncheck incomplete or already counted cells. The alignment button suggests an overlap to verify.", "新規取得キャラのみ追加します。グリッドを調整し、不完全・重複カウントの枠を外します。位置調整の重なり候補を確認してください。", "仅添加新招募或新副本截图。调整网格，取消勾选不完整或已计数的位置。对齐按钮会提出待确认的重叠行。"],
  ["Le numéro OPTC identifie une forme ; le repère P0001 identifie ton exemplaire. Un portrait source reste consultable s’il a été conservé. Vérifie les propositions incertaines avant de continuer.", "The OPTC number identifies a form; P0001 identifies your individual copy. A source portrait remains available if retained. Review uncertain suggestions before continuing.", "OPTC番号は形態、P0001は個別コピーの管理IDです。元画像を保存していれば確認できます。不確かな候補は確認してください。", "OPTC 编号标识形态；P0001 标识你的单个副本。若保留原始截图，仍可查看。继续前确认不确定的建议。"],
  ["Choisis le favori cible, contrôle le LLB, les aptitudes et la compatibilité des copies en jeu. Les réservations locales et les favoris priment sur les règles de conservation des formes. Le contrôle groupé permet de saisir plusieurs valeurs vérifiées en une fois.", "Choose the target favorite and verify LLB, abilities and copy compatibility in game. Favorites and local reservations override form preservation rules. Bulk review records multiple verified values at once.", "強化対象のお気に入りを選び、LLB・潜在能力・素材適合性をゲーム内で確認します。お気に入りや個別予約が形態ルールより優先されます。一括確認で複数の確認済み値を記録できます。", "选择收藏强化目标，在游戏中确认 LLB、潜在能力及副本兼容性。收藏和本地保留优先于形态保留规则。批量检查可一次填写多个确认值。"],
  ["Enregistre les renforcements et ventes après les avoir effectués dans OPTC. Pour une nouvelle série de captures, utilise Actualiser par captures : les numéros uniques et nouvelles lignées sont proposés, mais les doublons et évolutions demandent un choix. Aucune unité n’est supprimée automatiquement.", "Record power-ups and sales after completing them in OPTC. For a new screenshot set, use Update from screenshots: unique numbers are suggested, while duplicates require a choice. No unit is removed automatically.", "ゲームで強化・売却してから記録します。新しい画像セットは「画像で更新」を使い、一意の番号は候補提示、重複は手動選択します。自動削除はありません。", "在 OPTC 完成强化或出售后再记录。新的截图用“通过截图更新”：唯一编号会建议匹配，重复编号需选择。不会自动删除角色。"],
  ["Les niveaux 100–105, 106–110, 111–120, 121–130 et 131–150 indiquent respectivement un palier minimal de 1 à 5. Un indice ne remplace jamais un palier contrôlé en jeu. Les aptitudes potentielles restent manuelles.", "Levels 100–105, 106–110, 111–120, 121–130 and 131–150 imply minimum stages 1 through 5 respectively. A clue never replaces in-game confirmation. Potential Abilities remain manual.", "Lv.100–105、106–110、111–120、121–130、131–150はそれぞれ最低段階1～5を示します。推定値はゲーム内確認の代わりになりません。潜在能力は手入力です。", "等级 100–105、106–110、111–120、121–130、131–150 分别表示最低阶段 1 至 5。线索不能替代游戏内确认。潜在能力仍需手动填写。"],
  ["Le stockage dépend du navigateur et du chemin du fichier. Avant de changer de version, sauvegarde puis restaure ton dernier JSON ou ZIP dans le nouveau HTML. Le JSON léger ne modifie pas ta box active : il crée une copie sans certaines captures confirmées. Conserve une sauvegarde complète à part. Les fichiers légers nécessitent cette version ou une version ultérieure.", "Local storage depends on the browser and file path. Before upgrading, save your latest JSON or ZIP and restore it in the new HTML. Light JSON does not change your active box: it creates a copy without certain confirmed screenshots. Keep a separate full backup. Light files require this version or later.", "保存先はブラウザとファイルパスに依存します。更新前に最新JSON/ZIPを保存し、新しいHTMLで復元します。軽量JSONは現在のボックスを変更せず、確認済み画像の一部を省略したコピーを作ります。完全バックアップを別途保存してください。", "本地存储取决于浏览器和文件路径。升级前保存最新 JSON 或 ZIP，并在新版 HTML 中恢复。精简 JSON 不修改当前角色箱，只创建省略部分确认截图的副本。请另存完整备份。精简文件需要此版本或更新版本。"],
  ["Cette distribution ne contient aucun catalogue, image du jeu ou modèle visuel. Le mode manuel fonctionne hors ligne. Un paquet local de ressources autorisées peut être ajouté à la compilation. Aucune capture n’est envoyée.", "The community catalog stays built in and available offline. GitHub checking is optional, and no screenshots are sent.", "コミュニティカタログは内蔵され、オフラインで利用可能です。GitHub確認は任意で、画像は送信されません。", "社区目录内置并可离线查看。GitHub 检查可选，不发送任何截图。"],
  ["Renforcement.", "Power-up.", "強化。", "强化。"],
  ["LLB.", "LLB.", "LLB。", "LLB。"],
  ["Dernière observation :", "Last observation:", "最終観測：", "上次观察："]
];
LANG_ROWS.push(
 ['Aucun catalogue local : mode manuel','No local catalog: manual mode','ローカルカタログなし：手動モード','无本地目录：手动模式'],
 ['Ressources locales','Local resources','ローカルリソース','本地资源'],
 ['Cette distribution ne contient aucune vignette du jeu ni modèle de reconnaissance. Saisis les numéros et niveaux manuellement, ou compile avec un paquet de ressources que tu as le droit d’utiliser.','This distribution bundles no game thumbnails or recognition models. Enter numbers and levels manually, or build with a resource pack you are authorized to use.','ゲーム画像や認識モデルは同梱されません。番号とレベルを手入力するか、使用許可のあるリソースでビルドしてください。','此版本不包含游戏头像或识别模型。请手动输入编号与等级，或使用已获授权的本地资源构建。'],
 ['Cette distribution ne contient aucun catalogue, image du jeu ou modèle visuel. Le mode manuel fonctionne hors ligne. Un paquet local de ressources autorisées peut être ajouté à la compilation. Aucune capture n’est envoyée.','This distribution contains no catalog, game imagery or visual model. Manual mode works offline. A local, authorized resource pack may be added at build time. No screenshots are sent.','',''],
 ['Les formes et changements de type sont affichés si ton catalogue local les contient. Compare leur utilité avant toute fusion.','Forms and type changes appear if supplied by your local catalog. Compare their roles before fusion.','',''],
 ['Modèle visuel absent. Les indices numériques restent disponibles.','No visual model. Numeric clues remain available.','','']
);
LANG_ROWS.push(...[["Ventes","Sales","売却","出售"],["Ventes : mosaïque des surplus","Sales: surplus portrait grid","売却候補一覧","待售角色拼图"],["Mosaïque","Mosaic","モザイク","拼图"],["Compacte","Compact","コンパクト","紧凑"],["Détaillée","Detailed","詳細","详细"],["Affichage","Layout","表示","布局"],["Voir les ventes","View sales","売却候補を見る","查看待售"],["Identifier en lot","Identify in bulk","一括特定","批量识别"],["Identification groupée","Bulk identification","一括特定","批量识别"],["Calcul des premiers choix…","Finding top matches…","第一候補を計算中…","计算首选匹配…"],["Le premier choix est présélectionné. Compare les deux portraits, décoche les erreurs ou choisis une autre proposition. Aucun numéro existant n’est modifié.","The top match is preselected. Compare the portraits, uncheck errors or pick another match. Existing IDs are never changed.","",""],["Tout cocher","Select all","すべて選択","全选"],["Tout décocher","Clear all","すべて解除","取消全选"],["Catalogue","Catalog","カタログ","图鉴"],["Capture","Screenshot","スクリーンショット","截图"],["Choisir le numéro OPTC","Choose the OPTC ID","OPTC番号を選択","选择 OPTC 编号"],["J’ai vérifié les correspondances cochées.","I have checked the selected matches.","選択した候補を確認しました。","我已核对所选匹配。"],["Valider les identifications cochées","Confirm selected identifications","選択した特定を確定","确认所选识别"],["Niveau présumé (tirage)","Assumed level (pull)","推定レベル（ガチャ）","推定等级（抽卡）"],["Tirages sans niveau → Lv.1","Missing pull levels → Lv.1","ガチャの未入力レベル → Lv.1","抽卡缺失等级 → Lv.1"],["Aucun tirage sans niveau.","No pulls with missing levels.","",""],["Définir Lv.1 présumé pour tous les tirages sans niveau ? Les niveaux déjà saisis restent inchangés.","Set assumed Lv.1 for all pulls with no level? Entered levels remain unchanged.","",""],["Niveau 1 vérifié dans le jeu","Level 1 checked in-game","ゲームでレベル1を確認","已在游戏确认等级1"],["Supporter : aptitudes N/A","Supporter: abilities N/A","サポート専用：潜在能力なし","支援角色：潜能不适用"],["Confirmer que cette unité n’a pas d’aptitudes potentielles ? Le LLB reste indépendant.","Confirm this unit has no potential abilities? LLB stays independent.","",""],["Formes, protections et cible","Forms, protections and target","形態・保護・対象","形态、保护和目标"],["Surplus à examiner","Surplus to review","余剰コピー要確認","待检查多余角色"],["Copies à examiner","Copies to review","コピー要確認","待检查副本"],["Critères renseignés","Criteria recorded","条件入力済み","条件已记录"],["À vérifier davantage","Further review","追加確認","需进一步核对"],["Tous les surplus","All surplus copies","全余剰コピー","所有多余角色"],["Surplus à contrôler","Surplus to check","余剰を確認","核对多余角色"],["Vérification supplémentaire","Further verification","追加確認","进一步核对"],["Vendue en jeu","Sold in game","ゲームで売却済み","游戏中已出售"],["Type puis numéro OPTC","Type then OPTC ID","属性・OPTC番号順","属性后按编号"],["Numéro OPTC","OPTC ID","OPTC番号","OPTC 编号"],["Imports récents en premier","Newest imports first","新しいインポート順","最新导入优先"],["Imports anciens en premier","Oldest imports first","古いインポート順","最早导入优先"],["Niveau croissant","Level ascending","レベル昇順","等级升序"],["Tri","Sort","並べ替え","排序"],["Filtre","Filter","フィルター","筛选"],["copies cochées","copies checked","選択コピー","已勾选副本"],["Enregistrer les ventes effectuées","Record completed sales","売却済みを記録","记录已出售"],["Aucun surplus dans ce filtre.","No surplus in this filter.","",""],["Les propositions concernent les lignées dont la cible a ses aptitudes et son LLB terminés ou présumés terminés. Les favoris, réserves et formes à conserver restent exclus.","Suggestions cover targets with completed or inferred-complete LLB and completed/N/A potentials. Favorites, reserved copies and protected forms are excluded.","",""],["Compare les portraits avec le jeu avant de vendre. Trie par type ou par ordre d’importation pour retrouver les tirages récents. L’ordre d’importation est une approximation de l’ordre d’obtention en jeu.","Compare portraits with the game before selling. Sort by type or import order to find recent pulls. Import order only approximates acquisition order.","",""],["Tu vas uniquement archiver les exemplaires ci-dessous dans Grand Large. Aucune action n’est effectuée dans OPTC.","Only the copies below will be archived in Grand Large. No action is taken in OPTC.","",""],["J’ai déjà vendu toutes ces copies dans OPTC et vérifié les formes alternatives.","I have already sold all these copies in OPTC and checked alternative forms.","全コピーを売却し別形態も確認しました。","我已在游戏中售出这些副本并核对其他形态。"],["La sélection a changé. Vérifie les portraits.","The selection changed. Review the portraits.","",""],["Les copies ont changé. Vérifie la sélection.","The copies changed. Review the selection.","",""],["Recouvrement prudent entre captures du même lot et ajouts différentiels proposés, avec validation explicite.","New mosaic layout, bulk identification, assumed Lv.1 for pulls, and visual sales.","",""]]);
LANG_ROWS.push(...[["Appliquer les choix (auto)","Apply matches (auto)","候補を自動適用","自动应用候选"],["Attribuer automatiquement les choix cochés ? Ils resteront à contrôler avant une fusion ou une vente.","Assign selected matches automatically? Review them before consuming or selling copies.","",""],["Identification auto à contrôler","Automatic ID to review","自動特定・要確認","自动识别待核对"],["Numéro OPTC vérifié dans le jeu","OPTC ID checked in game","ゲームでOPTC番号を確認","已在游戏核对编号"],["LLB à vérifier","Review LLB","LLBを確認","核对 LLB"]]);
const langMap=new Map(LANG_ROWS.map(a=>[a[0],{en:a[1],ja:a[2]||a[1],zh:a[3]||a[1]}]));
let uiLanguage='en';try{let l=localStorage.getItem('grandLargeLanguage');if(['fr','en','ja','zh'].includes(l))uiLanguage=l}catch{}
const uiLocales={fr:'fr-FR',en:'en-GB',ja:'ja-JP',zh:'zh-CN'};
const langIndex=()=>({en:0,ja:1,zh:2})[uiLanguage]||0;
const L=(en,ja,zh)=>[en,ja||en,zh||en][langIndex()];
function trCore(s){
 if(uiLanguage==='fr'||!s)return s;
 let hit=langMap.get(s);if(hit)return hit[uiLanguage]||s;
 let m;
 if(m=s.match(/^LLB ([0-5]) \(contrôlé\)$/))return L('LLB '+m[1]+' (verified)','LLB '+m[1]+'（確認済み）','LLB '+m[1]+'（已确认）');
 if(m=s.match(/^LLB ([0-5]) \(saisi\)(.*)$/))return L('LLB '+m[1]+' (entered)','LLB '+m[1]+'（入力済み）','LLB '+m[1]+'（已填写）')+(m[2]?L(' · check level inconsistency',' · レベル不一致を確認',' · 检查等级不一致'):'');
 if(m=s.match(/^(LLB )?≥([1-4]) déduit \(niveau (\d+)\)$/))return (m[1]||'')+L('≥'+m[2]+' inferred (level '+m[3]+')','≥'+m[2]+' 推定（Lv.'+m[3]+'）','推断 ≥'+m[2]+'（等级 '+m[3]+'）');
 if(m=s.match(/^(LLB )?palier 5 déduit \(niveau (\d+)\)$/))return (m[1]||'')+L('stage 5 inferred (level '+m[2]+')','段階5推定（Lv.'+m[2]+'）','推断阶段5（等级 '+m[2]+'）');
 if(s==='LLB palier 5 probable (indice de capture)')return 'LLB '+trCore('palier 5 probable (indice de capture)');
 if(m=s.match(/^Revoir les inconnus \((\d+)\)$/))return trCore('Revoir les inconnus')+' ('+m[1]+')';
 if(m=s.match(/^famille #(\d+)$/i))return L('family #','系統 #','进化系 #')+m[1];
 if(m=s.match(/^Cible proposée(.*)$/))return trCore('Cible proposée')+m[1];
 if(m=s.match(/^Choisir la cible(.*)$/))return trCore('Choisir la cible')+m[1].replace(/(\d+) choix/g,(_x,n)=>L(n+' choices',n+'候補',n+' 个选项'));
 if(m=s.match(/^(.*) \((\d+)\)$/)){let k=langMap.get(m[1]);if(k)return k[uiLanguage]+' ('+m[2]+')'}
 if(m=s.match(/^([\d.,\s]+) (lignée\(s\)|résultat\(s\)|cible\(s\)|fiche\(s\) modifiée\(s\)|exemplaires?|favoris?|autres|à examiner|à préserver|mises à jour|ajouts|ignorées\.|copie\(s\) sélectionnée\(s\)|exemplaire\(s\) archivés\.|mouvement\(s\)|observations préparées)$/)){
  const [en,ja,zh]=({
   'lignée(s)':['lines','系統',' 个进化系'],'résultat(s)':['results','件',' 项结果'],'cible(s)':['targets','対象',' 个目标'],'fiche(s) modifiée(s)':['records changed','件変更',' 项记录已修改'],'exemplaires':['copies','コピー',' 个副本'],'exemplaire':['copy','コピー',' 个副本'],'favoris':['favorites','お気に入り',' 个收藏'],'favori':['favorite','お気に入り',' 个收藏'],'autres':['others','その他',' 其他'],'à examiner':['to review','要確認',' 待检查'],'à préserver':['to preserve','保留',' 待保留'],'mises à jour':['updates','更新',' 项更新'],'ajouts':['additions','追加',' 项新增'],'ignorées.':['ignored.','無視。',' 项已忽略。'],'copie(s) sélectionnée(s)':['copies selected','件選択',' 个副本已选'],'exemplaire(s) archivés.':['copies archived.','件アーカイブ。',' 个副本已归档。'],'mouvement(s)':['operations','操作',' 次操作'],'observations préparées':['observations staged','件準備済み',' 项观察已准备']})[m[2]];
  return m[1]+L(' '+en,' '+ja,' '+zh)
 }
 if(m=s.match(/^([\d.,\s]+) copie\(s\) Lv\.1 à vérifier$/))return m[1]+L(' Lv.1 copies to review',' Lv.1コピー要確認',' 个 Lv.1 副本待检查');
 if(m=s.match(/^(\d+) copies à examiner pour renforcer · (\d+) surplus à examiner pour vendre\. Ce ne sont pas des places garanties\.$/))return L(m[1]+' copies to review for power-up · '+m[2]+' surplus copies to review for sale. These are not guaranteed slots.',m[1]+' 件の強化候補・'+m[2]+' 件の売却候補。空き枠は未確定です。',m[1]+' 个待强化副本 · '+m[2]+' 个待出售副本。非保证空位。');
 if(m=s.match(/^(\d+) copies Lv\.1 à examiner pour renforcer · (\d+) surplus Lv\.1 à examiner pour vendre\. Ce ne sont pas des places garanties\.$/))return L(m[1]+' Lv.1 copies to review for power-up · '+m[2]+' Lv.1 surplus to review for sale. These are not guaranteed slots.',m[1]+'件のLv.1強化候補 · '+m[2]+'件のLv.1売却候補。空き枠は未確定。',m[1]+' 个 Lv.1 强化候选 · '+m[2]+' 个 Lv.1 出售候选。并非保证释放空间。');
 if(m=s.match(/^(\d+) capture\(s\) pourront être omises\. Les fiches incomplètes gardent leur image\.$/))return L(m[1]+' screenshots can be omitted. Incomplete records keep their image.',m[1]+'件の画像を省略できます。未完了の情報には画像を保持します。','可省略 '+m[1]+' 张截图。未完成的记录保留图片。');
 if(m=s.match(/^([\d.,\s]+) (?:mises à jour|mise\(s\) à jour) et (\d+) (?:ajouts enregistrés|ajout\(s\) distinct\(s\) à l’inventaire local \? Aucune suppression\.)$/))return L(m[1]+' updates and '+m[2]+' additions',m[1]+'件更新・'+m[2]+'件追加',m[1]+' 项更新，'+m[2]+' 项新增');
 if(m=s.match(/^Appliquer (\d+) mise\(s\) à jour et (\d+) ajout\(s\) distinct\(s\) à l’inventaire local \? Aucune suppression\.$/))return L('Apply '+m[1]+' update(s) and '+m[2]+' distinct addition(s) to the local inventory? No deletion.','ローカルに'+m[1]+'件更新、'+m[2]+'件追加しますか？削除なし。','应用 '+m[1]+' 项更新及 '+m[2]+' 个独立新增角色？不删除任何角色。');
 if(m=s.match(/^Remplacer les (\d+) exemplaires actuels par les (\d+) de cette sauvegarde \?$/))return L('Replace '+m[1]+' current copies with '+m[2]+' copies from this backup?','現在の'+m[1]+'件をバックアップの'+m[2]+'件で置き換えますか？','将当前 '+m[1]+' 个副本替换为备份中的 '+m[2]+' 个？');
 if(m=s.match(/^Enregistrer (le renforcement|la vente) de (\d+) copie\(s\) \((.*)\) dans l’inventaire local \?$/))return L('Record the '+(m[1]==='la vente'?'sale':'power-up')+' of '+m[2]+' copies ('+m[3]+') in the local inventory?',m[2]+'件（'+m[3]+'）の'+(m[1]==='la vente'?'売却':'強化')+'をローカルに記録しますか？','在本地记录 '+m[2]+' 个副本 ('+m[3]+') 的'+(m[1]==='la vente'?'出售':'强化')+'？');
 if(m=s.match(/^Retirer (P\d+) de cet inventaire local uniquement \?$/))return L('Remove '+m[1]+' from this local inventory only?',m[1]+'をローカルのみから削除しますか？','仅从本地库存移除 '+m[1]+'？');
 if(m=s.match(/^([\d.,\s]+) fiche\(s\) actualisée\(s\)$/))return L(m[1]+' records updated',m[1]+'件更新済み','已更新 '+m[1]+' 条记录');
 if(m=s.match(/^([\d.,\s]+) copie\(s\) archivée\(s\), inventaire recalculé$/))return L(m[1]+' copies archived, inventory recalculated',m[1]+'件アーカイブ、再計算済み','已归档 '+m[1]+' 个副本，重新计算库存');
 if(m=s.match(/^Réserve #(\d+)$/))return L('Reserve #'+m[1],'保留 #'+m[1],'保留 #'+m[1]);
 if(m=s.match(/^Réserve possible pour une forme alternative absente \(#(\d+)\)$/))return L('Possible reserve for unowned alternative (#'+m[1]+')','未所持の別形態の保留候補 (#'+m[1]+')','未拥有其他形态的保留候选 (#'+m[1]+')');
 if(m=s.match(/^(\d+) \/ (\d+) cases communes exclues\.$/))return L(m[1]+' / '+m[2]+' shared cells excluded.',m[1]+' / '+m[2]+' shared cells excluded.',m[1]+' / '+m[2]+' shared cells excluded.');
 if(m=s.match(/^(\d+) cases de recouvrement exclues pendant l’import\.$/))return L(m[1]+' overlap cells excluded during import.',m[1]+' overlap cells excluded during import.',m[1]+' overlap cells excluded during import.');
 if(m=s.match(/^Exemplaires existants \((\d+)\)$/))return L('Existing copies ('+m[1]+')','Existing copies ('+m[1]+')','Existing copies ('+m[1]+')');
 if(m=s.match(/^Règle du n° (\d+) enregistrée$/))return L('Rule for #'+m[1]+' saved','#'+m[1]+'のルールを保存','已保存 #'+m[1]+' 的规则');
 if(m=s.match(/^(Ajouter|Préparer) (\d+) portraits?$/))return L((m[1]==='Ajouter'?'Add ':'Stage ')+m[2]+' portraits',m[2]+'件'+(m[1]==='Ajouter'?'追加':'準備'),' '+(m[1]==='Ajouter'?'添加':'准备')+m[2]+' 个头像');
 if(m=s.match(/^(\d+) capture\(s\) restante\(s\)$/))return L(m[1]+' screenshots remaining','残り'+m[1]+'枚','剩余 '+m[1]+' 张截图');
 if(m=s.match(/^Dernière vérification le (.*)$/))return L('Last checked '+m[1],'最終確認 '+m[1],'上次检查 '+m[1]);
 if(m=s.match(/^Vérifié le (.*)$/))return L('Checked '+m[1],'確認 '+m[1],'已检查 '+m[1]);
 if(m=s.match(/^(\d+) fiches$/))return L(m[1]+' catalog records',m[1]+'件',m[1]+' 条目录记录');
 if(m=s.match(/^Indice LLB : (.*)$/))return L('LLB clue: ','LLBの手掛かり：','LLB 线索：')+trCore(m[1]);
 if(m=s.match(/^Actualiser (P\d+)(.*)$/))return L('Update ','更新 ','更新 ')+m[1]+m[2];
 if(m=s.match(/^Règle de conservation du numéro (\d+)$/))return L('Preservation rule for number '+m[1],m[1]+'の保留ルール','编号 '+m[1]+' 的保留规则');
 if(m=s.match(/^(\d+) captures omises de la copie ; inventaire inchangé$/))return L(m[1]+' screenshots omitted from backup; inventory unchanged',m[1]+'枚をバックアップから省略、ボックス変更なし','备份已省略 '+m[1]+' 张截图，库存未修改');
 if(m=s.match(/^(\d+) mises à jour · (\d+) ajouts\.$/))return L(m[1]+' updates · '+m[2]+' additions.',m[1]+'件更新・'+m[2]+'件追加',m[1]+' 项更新 · '+m[2]+' 项新增');
 if(m=s.match(/^Dernière actualisation par captures : (.*)$/))return L('Last screenshot update: ','最終画像更新：','上次截图更新：')+m[1];
 if(m=s.match(/^Formes alternatives du catalogue absentes : (.*)$/))return L('Alternative catalog forms not owned: ','未所持の別形態：','未拥有的目录其他形态：')+m[1];
 if(m=s.match(/^Conserver : (.*)$/))return L('Keep: ','維持：','保留：')+m[1];
 if(m=s.match(/^Case (\d+)$/))return L('Cell ','枠 ','位置 ')+m[1];
 if(m=s.match(/^(.+) \(\s*(\d+)\s*\)$/)){let k=langMap.get(m[1]);if(k)return k[uiLanguage]+' ('+m[2]+')'}
 return s
}
function trText(raw){
 if(uiLanguage==='fr'||!raw)return raw;
 const str=String(raw),trim=str.trim();if(!trim)return str;
 let result=trim.startsWith('· ')?'· '+trCore(trim.slice(2)):trCore(trim);
 if(result===trim&&trim.includes(' · '))result=trim.split(' · ').map(trCore).join(' · ');
 return str.slice(0,str.indexOf(trim))+result+str.slice(str.indexOf(trim)+trim.length)
}
const trCache=new WeakMap(),attrCache=new WeakMap();
function localizeText(node){
 const p=node.parentElement;if(!p||p.closest('script,style,pre,textarea,[data-no-i18n]'))return;
 const prev=trCache.get(node),raw=prev&&prev.rendered===node.nodeValue?prev.raw:node.nodeValue;
 const rendered=trText(raw);trCache.set(node,{raw,rendered});if(node.nodeValue!==rendered)node.nodeValue=rendered;
}
function localizeAttributes(el){
 if(!el||el.nodeType!==1||el.closest('script,style,pre,[data-no-i18n]'))return;
 let map=attrCache.get(el)||{};
 for(let k of ['placeholder','aria-label','title']){
   if(!el.hasAttribute(k)||k==='title'&&el.hasAttribute('data-edit'))continue;
   const curr=el.getAttribute(k),prior=map[k],raw=prior&&prior.rendered===curr?prior.raw:curr,rendered=trText(raw);
   map[k]={raw,rendered};if(curr!==rendered)el.setAttribute(k,rendered)
 }
 attrCache.set(el,map)
}
function localizeTree(root){
 if(!root)return;
 if(root.nodeType===3){localizeText(root);return}
 if(root.nodeType!==1&&root.nodeType!==9&&root.nodeType!==11)return;
 if(root.nodeType===1&&root.matches('script,style,pre,textarea,[data-no-i18n]'))return;
 if(root.nodeType===1)localizeAttributes(root);
 for(let el of root.querySelectorAll('[placeholder],[aria-label],[title]'))localizeAttributes(el);
 const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n;while(n=walk.nextNode())localizeText(n);
}
let translationObserver;
function refreshLanguage(){
 document.documentElement.lang=uiLanguage==='zh'?'zh-Hans':uiLanguage;localizeTree(document.documentElement);if(state.items.length){$('total').textContent=fmt(state.items.length);$('favcount').textContent=fmt(state.items.filter(i=>i.star&&favoriteChecked(i)).length);$('levelcount').textContent=fmt(state.items.filter(i=>!!i.level).length);$('matches').textContent=queue.length?'…':fmt(groups.length)}
}
function setupI18n(){
 const nativeAlert=window.alert.bind(window),nativeConfirm=window.confirm.bind(window);
 window.alert=s=>nativeAlert(trText(s));window.confirm=s=>nativeConfirm(trText(s));
 $('language').value=uiLanguage;
 $('language').onchange=e=>{uiLanguage=e.target.value;try{localStorage.setItem('grandLargeLanguage',uiLanguage)}catch{}refreshLanguage()};
 refreshLanguage();
 translationObserver=new MutationObserver(records=>{for(let m of records){
   if(m.type==='characterData')localizeText(m.target);
   else if(m.type==='attributes')localizeAttributes(m.target);
   else for(let node of m.addedNodes)localizeTree(node)
 }});
 translationObserver.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['placeholder','aria-label','title']})
}

setupI18n();init();
