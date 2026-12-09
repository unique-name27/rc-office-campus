/* ===================== game part 4: input, UI, search, HUD, multiplayer, data, setup, boot ===================== */

/* ---------- input ---------- */
const keys={},tc={gas:false,brake:false,boost:false,drift:false,jump:false,joy:false,jx:0};
const q=$("q"),typing=()=>{const a=document.activeElement;return!!a&&(a.tagName==="INPUT"||a.tagName==="TEXTAREA"||a.tagName==="SELECT"||a.isContentEditable)};
let edOpen=false,pickOpen=false; // pickOpen: the first screen (Drive or Map) is up
function readDrive(){
  const k=keys,up=k.KeyW||k.ArrowUp,dn=k.KeyS||k.ArrowDown,lf=k.KeyA||k.ArrowLeft,rt=k.KeyD||k.ArrowRight;
  const boost=!!(k.ShiftLeft||k.ShiftRight||tc.boost),drift=me.kind==="car"&&!!(k.Space||tc.drift);let thr=0,steer=0;
  // both camera views: forward is the way you face, left and right turn (top-down too)
  thr=(up?1:0)-(dn?1:0)+(tc.gas?1:0)-(tc.brake?1:0);steer=(lf?1:0)-(rt?1:0)-(tc.joy?tc.jx*1.3:0);
  const jumpHeld=!!(k.KeyJ||(me.kind!=="car"&&k.Space)||tc.jump); // held jump: the cat doubles by itself near the top
  return{thr:clamp(thr,-1,1),steer:clamp(steer,-1,1),boost,drift,jumpHeld,park:false};
}
function overviewKey(){if(fly||trans)return;if(mode!=="overview")flyTo("overview");else if(WKIND==="floor")goCampus();else flyTo("drive",2.4)}
// (a floor or the campus picked by hand closes the 3D route view: its card and labels belong to the route's own floors)
function goCampus(){if(rv)rvClose(true);return goWorld("campus",{mode:"overview",title:DATA.campus.name||"Campus",sub:plural(DATA.campus.buildings.length,"building")})}
function goFloor(key,dest){if(rv)rvClose(true);return goWorld(key,{mode:"overview"}).then(ok=>{if(ok&&dest){setTarget(dest);routeVisuals();ov.tx=dest.x*.5;ov.tz=dest.z*.5}return ok})}
addEventListener("keydown",e=>{
  if(edOpen)return;
  audio();
  if(!$("setup").hidden){if(e.key==="Escape"&&!$("dlg")){closeSetup()}return}
  if(pickOpen){pickKey(e);return} // the first screen has its own keys
  if(mapOpen){mapKey(e);return} // the directions map has its own keys
  if(e.key==="/"&&!typing()){e.preventDefault();openFind();return}
  if(e.key==="Escape"){if(typing()){if(document.activeElement===wq&&(wList.length||wMsg)){renderWhere([]);return}document.activeElement.blur();return}if(!$("mePop").hidden){closeMe();return}if($("panel").classList.contains("open")){closeFind();return}if(rv&&mode==="overview"){rvClose();return}if(!$("result").hidden){closeResult();return}if(elevAt){elevDismissed=elevAt.id;hideElev();return}if(mode!=="overview"&&!fly&&!trans){setOpts(!optsOpen);return}}
  if(typing())return;
  if(e.ctrlKey||e.metaKey||e.altKey)return;
  const tag=document.activeElement&&document.activeElement.tagName;
  if(rv&&mode==="overview"&&document.body.dataset.find!=="1"&&$("mePop").hidden&&(e.key==="ArrowRight"||e.key==="ArrowLeft")){e.preventDefault();if(!e.repeat&&!fly&&!trans)rvStepBy(e.key==="ArrowRight"?1:-1);return} // the 3D route view: step by step
  if(mode==="drive"&&(e.code==="Space"||e.code.startsWith("Arrow")))e.preventDefault();
  keys[e.code]=true;
  if(e.repeat)return;
  if(/^(Digit|Numpad)[0-9]$/.test(e.code)){const n=+e.code.slice(-1);if(elevAt){const b=bldgOfKey(WKEY);if(b&&n>=1&&n<=b.floors)ride(n)}return}
  switch(e.code){
    case"KeyO":overviewKey();break;
    case"KeyG":e.preventDefault();openMap({});break; // (no "g" typed into the map's search)
    case"KeyV":if(mode==="drive")cycleCam();break;
    case"KeyM":setMuted(!muted);toast(muted?"Sound off":"Sound on");break;
    case"KeyH":if(mode==="drive")honk();break;
    case"KeyR":if(mode==="drive"&&!fly&&!trans){if(run)runStart();else if(race)startRace(race.dest);else{const s=WM.spawn||{x:0,z:0,a:0};spawnNear(s.x,s.z,s.a||0);toast("Back at the start")}}break;
    case"KeyT":tidyChairs();toast("Chairs tidied");break;
    case"KeyX":if(route||target){clearRoute();toast("Route cleared")}break;
    case"KeyJ":if(mode==="drive"&&!fly&&!trans)me.jumpReq=true;break;
    case"Space":if(mode==="drive"&&!fly&&!trans&&me.kind!=="car")me.jumpReq=true;break;
    case"KeyY":joinRace();break;
    case"KeyP":cycleAvatar();break;
    case"KeyL":openMyLook();break;
    case"Enter":if(elevAt&&tag!=="BUTTON"){const f=routeNextFloor();if(f)ride(f);else toast("Press a floor number, or drive off");break}if(mode==="drive"&&!fly&&tag!=="BUTTON"){if(run)runCancel("Coffee run cancelled");else if(race)raceCancel("Race cancelled");else runStart()}break;
  }
});
addEventListener("keyup",e=>{keys[e.code]=false;if(e.key==="Meta")stopKeys();if(mode==="drive"&&e.code==="Space")e.preventDefault()});
addEventListener("blur",()=>stopKeys());
// the camera button: names the view you're in, and (for screen readers and the tooltip) the one V switches to
function camBtn(){const nx=CAMNEXT[camMode]||"third",b=$("bCam");b.innerHTML=camName(camMode)+' <kbd>V</kbd>';b.setAttribute("aria-label",`Camera: ${camName(camMode)}. Switch to ${camName(nx)}`);b.title=`Switch to ${camName(nx)} (V)`}
function cycleCam(){setCam(CAMNEXT[camMode]||"third")}
function setCam(m){camMode=CAMNEXT[m]?m:"third";store.set("rc-cam",camMode);camBtn();camYawOff=0;isoW=null;
  const zoom=document.body.classList.contains("touch")?"pinch to zoom":"scroll to zoom";
  toast(camMode==="top"?"Top-down: forward is the way you're facing":camMode==="iso"?"2.5D: forward is the way you're facing · "+zoom:"3rd person")}
// canvas pointer: overview orbit/zoom + picking, drive look-around
const ptrs=new Map();let pinch=0;
const pickRay=new THREE.Raycaster(),_ndc=new THREE.Vector2();
function ndc(e){const r=cv.getBoundingClientRect();_ndc.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);pickRay.setFromCamera(_ndc,camera)}
function bldgAt(e){if(!bldgMeshes.length)return null;ndc(e);const h=pickRay.intersectObjects(bldgMeshes,false)[0];if(!h)return null;const b=bldg(h.object.userData.bldg);if(!b)return null;return{b,f:clamp(Math.floor(h.point.y/FLOOR_H)+1,1,b.floors)}}
function deskAt(e){
  if(WKIND!=="floor"||!(WM.desks||[]).length)return null;ndc(e);
  const objs=[deskG&&deskG.mesh,...chairPickMeshes(),...figMeshes()].filter(Boolean),h=objs.length?pickRay.intersectObjects(objs,false)[0]:null;
  if(h){const fd=figDeskOf(h),di=fd>=0?fd:deskG&&h.object===deskG.mesh?instDesk[h.instanceId]:(chairOfHit(h)||{}).desk;if(di!=null&&di>=0)return di}
  // lab benches and shared tables are furniture: take the seat nearest to where the click meets the work surface
  const r=pickRay.ray;if(Math.abs(r.direction.y)<1e-4)return null;const t=(.8-r.origin.y)/r.direction.y;if(t<0)return null;
  const px=r.origin.x+r.direction.x*t,pz=r.origin.z+r.direction.z*t;let best=1.2,bi=null;
  WM.desks.forEach((d,k)=>{const dd=Math.hypot(d.x-px,d.z-pz);if(dd<best){best=dd;bi=k}});return bi;
}
const tip=$("tip");
cv.addEventListener("pointerdown",e=>{
  audio();if(typing())document.activeElement.blur();if(e.button>0&&!(mode==="overview"&&e.button===2))return;
  try{cv.setPointerCapture(e.pointerId)}catch(_){}
  ptrs.set(e.pointerId,{x:e.clientX,y:e.clientY,t0:performance.now(),moved:0,pan:mode==="overview"&&(e.button===2||e.shiftKey)});
  if(ptrs.size>1)for(const p of ptrs.values())p.multi=true; // a pinch's fingers are never taps
  if(mode==="overview")ov.lastUser=performance.now();
  pinch=0;
});
cv.addEventListener("pointermove",e=>{
  const o=ptrs.get(e.pointerId);
  if(!o){if(mode==="overview"&&e.pointerType==="mouse"&&!fly&&!trans){
      const ta=tagActAt(e),hit=!ta&&WKIND==="campus"?bldgAt(e):null,tx=ta?rvTagTip(ta):hit?`${hit.b.name} · Floor ${hit.f}`:"";
      if(tx){tip.hidden=false;tip.textContent=tx;tip.style.left=e.clientX+"px";tip.style.top=e.clientY+"px";cv.style.cursor="pointer"}else if(cv.style.cursor||!tip.hidden){tip.hidden=true;cv.style.cursor=""}}
    return}
  const dx=e.clientX-o.x,dy=e.clientY-o.y;o.x=e.clientX;o.y=e.clientY;o.moved+=Math.abs(dx)+Math.abs(dy);
  if(mode==="overview"){
    ov.lastUser=performance.now();tip.hidden=true;
    if(ptrs.size>=2){const a=[...ptrs.values()],d=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y);if(pinch)ov.zoom=clamp(ov.zoom*pinch/d,.1,1.8);pinch=d;ovPan(dx/2,dy/2)}
    else if(o.pan)ovPan(dx,dy);
    else{ov.a-=dx*.005;ov.e=clamp(ov.e+dy*.004,.3,1.45)}
  }else if(mode==="drive"){
    if(camMode==="iso"&&ptrs.size>=2){const a=[...ptrs.values()],d=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y);if(pinch&&d>0)isoS=clamp(isoS*pinch/d,ISO.sMin,ISO.sMax);pinch=d;return}
    if(camMode==="top")return;camYawOff=clamp(camYawOff-dx*.006,-3,3);camDrag=true}
});
function ptrUp(e){
  const o=ptrs.get(e.pointerId);
  if(o&&!o.multi&&e.type==="pointerup"&&!o.pan&&o.moved<8&&performance.now()-o.t0<600&&mode==="overview"&&!fly&&!trans&&ptrs.size===1){
    const ta=tagActAt(e);
    if(ta){tip.hidden=true;cv.style.cursor="";rvTag(ta)}
    else if(WKIND==="campus"){const hit=bldgAt(e);if(hit){tip.hidden=true;goFloor(CAMPUS.key(hit.b.id,hit.f))}}
    else{const di=deskAt(e);if(di!=null){const d=WM.desks[di];if(d.person>=0){const it=(buildIndex()).find(x=>x.w===WKEY&&x.id==="desk:"+d.id);if(it){openFind(true);showPick(it)}}}}
  }
  ptrs.delete(e.pointerId);if(!ptrs.size){camDrag=false;pinch=0}
}
cv.addEventListener("pointerup",ptrUp);cv.addEventListener("pointercancel",ptrUp);cv.addEventListener("lostpointercapture",e=>{if(ptrs.has(e.pointerId))ptrUp(e)});
cv.addEventListener("pointerleave",()=>{tip.hidden=true});
cv.addEventListener("contextmenu",e=>{if(mode==="overview")e.preventDefault()}); // (the right button moves the overview)
// the route's door / elevator labels in the overview that take you to the next part of the way (or back): which one is under the pointer
function tagActAt(e){const l=ribT.filter(t=>t.act&&t.s.visible);if(!l.length)return null;ndc(e);const h=pickRay.intersectObjects(l.map(t=>t.s),false)[0];return h?h.object.userData.act:null}
// move the point the overview turns around with the pointer (it stays over the floor)
function ovPan(dx,dy){
  const mpp=2*camPos.distanceTo(camLook)*Math.tan(camera.fov*Math.PI/360)/Math.max(1,innerHeight),fy=mpp/Math.max(.35,Math.sin(ov.e)),s=Math.sin(ov.a),c=Math.cos(ov.a);
  ov.tx=clamp(ov.tx-c*dx*mpp-s*dy*fy,-PW/2,PW/2);ov.tz=clamp(ov.tz+s*dx*mpp-c*dy*fy,-PD/2,PD/2);ov.lastUser=performance.now();
}
cv.addEventListener("wheel",e=>{e.preventDefault();if(mode==="overview"){ov.zoom=clamp(ov.zoom*Math.exp(e.deltaY*.0012),.1,1.8);ov.lastUser=performance.now()}else if(mode==="drive"&&camMode==="top"){topH=clamp(topH*Math.exp(e.deltaY*.0012),3.5,WKIND==="campus"?60:24)}else if(mode==="drive"&&camMode==="iso"){isoS=clamp(isoS*Math.exp(e.deltaY*.0012),ISO.sMin,ISO.sMax)}},{passive:false});
// touch controls
const joy=$("joy"),knob=$("knob");let joyId=null;
function setKnob(x,y){knob.style.transform=`translate(${x*40}px,${y*40}px)`}
joy.addEventListener("pointerdown",e=>{audio();joyId=e.pointerId;try{joy.setPointerCapture(e.pointerId)}catch(_){}joyMove(e);e.preventDefault()});
// the stick only steers (Go and Brake are the throttle), so its knob moves only sideways
function joyMove(e){if(e.pointerId!==joyId)return;const r=joy.getBoundingClientRect(),x=clamp((e.clientX-(r.left+r.width/2))/50,-1,1);tc.joy=true;tc.jx=x;setKnob(x,0)}
joy.addEventListener("pointermove",joyMove);
const joyEnd=e=>{if(e.pointerId!==joyId)return;joyId=null;tc.joy=false;tc.jx=0;setKnob(0,0)};
joy.addEventListener("pointerup",joyEnd);joy.addEventListener("pointercancel",joyEnd);
const PEDALS=[["pGas","gas"],["pBrake","brake"],["pBoost","boost"],["pDrift","drift"]];
function reassertPedals(){for(const[id,k]of PEDALS)if($(id).dataset.on==="1")tc[k]=true}
PEDALS.forEach(([id,k])=>{const b=$(id);
  const on=e=>{audio();tc[k]=true;b.dataset.on="1";try{b.setPointerCapture(e.pointerId)}catch(_){}e.preventDefault()},off=()=>{tc[k]=false;b.dataset.on="0"};
  b.addEventListener("pointerdown",on);b.addEventListener("pointerup",off);b.addEventListener("pointercancel",off);b.addEventListener("contextmenu",e=>e.preventDefault())});
$("pHorn").addEventListener("pointerdown",e=>{e.preventDefault();audio();honk()});

/* ---------- the look ---------- */
// One look for everyone: Studio (ST[0]), at the Low quality level (HD keeps it there).
function styleUI(){
  const root_=document.documentElement;root_.dataset.theme=S.ui;root_.style.setProperty("--ground",S.bg);root_.style.setProperty("--accent",S.acc);root_.style.setProperty("--on-accent",(()=>{const a=lum(S.acc),d=lum("#14161f");return(a+.05)/(d+.05)>1.05/(a+.05)?"#14161f":"#ffffff"})());
  $("scan").hidden=!S.scan;$("vig").hidden=!S.vignette;
  renderer.toneMapping=S.tone?THREE.NeutralToneMapping:THREE.NoToneMapping;renderer.toneMappingExposure=S.exposure||1;
  cv.style.filter=S.glowCss||"";
}
const swatches=()=>me.kind==="car"?PAINTS:COATS[me.kind];
function setPaint(p){paint=p;me.paint=p;store.set(me.kind==="car"?"rc-paint":"rc-coat-"+me.kind,p);if(root){dropVis(me.vis);me.vis=xrayAdd(makeAvatar(me.kind,p),p)}if(meTag){disposeSprite(meTag);meTag=tagSprite(myName||"You",p);tags.add(meTag)}
  const b=$("paintB"),n=(swatches().find(x=>x[0]===p)||[0,""])[1];b.firstChild.style.background=p;b.title=`${me.kind==="car"?"Paint":"Coat"}: ${n}. Press for the next color`;b.setAttribute("aria-label",b.title)}
// one swatch beside the car, dog and cat: each press is the next color
$("paintB").onclick=()=>{const L=swatches(),i=L.findIndex(x=>x[0]===paint);setPaint(L[(i+1)%L.length][0])};
// play as an RC car, a dog or a cat
function setAvatar(av){
  if(!AV_KINDS.has(av))av="car";me.kind=av;store.set("rc-av",av);makeRoomFor(av);document.body.classList.toggle("animal",av!=="car");
  document.querySelectorAll("#avChips .chip[data-av]").forEach(c=>c.setAttribute("aria-checked",String(c.dataset.av===av)));
  $("pBoost").textContent=av==="car"?"Boost":"Sprint";$("pHorn").textContent=av==="dog"?"Woof":av==="cat"?"Meow":"Horn";$("pJump").textContent=av==="cat"?"Jump ×2":"Jump";
  $("tSkillTag").textContent=SKILL_TAG[av];me.drift=false;me.driftTier=0;me.driftT=0;me.turboPend=0;me.turboT=0;me.flipT=0;me.woofT=0;me.woofReq=false;me.airJumps=me.air?1:0;
  const L=swatches(),saved=store.get(av==="car"?"rc-paint":"rc-coat-"+av);setPaint(L.some(x=>x[0]===saved)?saved:L.some(x=>x[0]===paint)?paint:L[0][0]);
  camBtn();setHelp();
  renderBoard();
  // the toolbar button says what it does: switch to the next one (it shows that one's icon); P does the same
  const nk=AV_NEXT[av],nx=AV_WHO[nk],b=$("bAv");b.innerHTML=`<span class="ai" aria-hidden="true">${AV_ICON[nk]}</span> Switch to ${nk==="car"?"car":nx} <kbd>P</kbd>`;b.title=`Switch to the ${nx} (P)`;b.setAttribute("aria-label",`Playing as the ${AV_WHO[av]}. Switch to the ${nx}`);
}
const AV_LBL={car:"Car",dog:"Dog",cat:"Cat"},AV_WHO={car:"RC car",dog:"dog",cat:"cat"},AV_NEXT={car:"dog",dog:"cat",cat:"car"};
const AV_TIP={car:"RC car: hold Space through a turn for a turbo · Shift boost · J jump · H horn",dog:"Dog: Space jump · Shift sprint · H big woof pushes chairs away",cat:"Cat: Space jump, press again (or keep holding) to double jump · H meow"};
// each avatar's special skill: its HUD tag, and the hint the touch layout gets on the first drive
const SKILL_TAG={car:"Turbo",dog:"Woof",cat:"2× Jump"};
const SKILL_TOUCH={car:"Hold Drift through a turn for a turbo.",dog:"Woof pushes chairs away.",cat:"Hold Jump to double jump."};
// P or the toolbar button: car -> dog -> cat, right where you are
function cycleAvatar(){pickAvatar(AV_NEXT[me.kind]||"car")}
function pickAvatar(next){
  if(trans||next===me.kind)return;
  if(run||race){toast(`Finish or cancel the ${race?"race":"coffee run"} first (Enter), then switch`);return}
  setAvatar(next);toast(document.body.classList.contains("touch")?AV_WHO[next][0].toUpperCase()+AV_WHO[next].slice(1)+". "+SKILL_TOUCH[next]:AV_TIP[next]);
  if(mode==="drive")for(let k=0;k<6;k++)puff(me.x+(Math.random()-.5)*.3,me.y+.05,me.z+(Math.random()-.5)*.3,"#ffffff");
}
$("bAv").onclick=()=>cycleAvatar();
const AV_ICON={car:"🏎️",dog:"🐶",cat:"🐱"};
AVATARS.forEach(([k,n])=>{const b=document.createElement("button");b.type="button";b.className="chip";b.dataset.av=k;const ic=document.createElement("span");ic.className="ai";ic.setAttribute("aria-hidden","true");ic.textContent=AV_ICON[k]||"";b.append(ic,n);b.setAttribute("role","radio");b.setAttribute("aria-checked","false");b.onclick=()=>{if(mode==="overview")setAvatar(k);else pickAvatar(k)};$("avChips").appendChild(b)});
$("avChips").addEventListener("keydown",e=>{if(!/Arrow(Left|Right|Up|Down)/.test(e.key)||!e.target.closest(".chip[data-av]"))return;e.preventDefault();e.stopPropagation();const i=AVATARS.findIndex(x=>x[0]===me.kind),n=(i+(/Right|Down/.test(e.key)?1:-1)+AVATARS.length)%AVATARS.length;if(mode==="overview")setAvatar(AVATARS[n][0]);else pickAvatar(AVATARS[n][0]);$("avChips").querySelector(`.chip[data-av="${me.kind}"]`).focus()});
{const pj=$("pJump"),off=()=>{tc.jump=false;pj.dataset.on="0"};
  pj.addEventListener("pointerdown",e=>{e.preventDefault();audio();if(mode!=="drive")return;me.jumpReq=true;tc.jump=true;pj.dataset.on="1";try{pj.setPointerCapture(e.pointerId)}catch(_){}});
  pj.addEventListener("pointerup",off);pj.addEventListener("pointercancel",off);pj.addEventListener("lostpointercapture",off);pj.addEventListener("contextmenu",e=>e.preventDefault())}
// Let's go in the overview: a route not started yet (planned on the map or here) starts at its start; one you were driving, where you are
$("go").onclick=()=>{if(mode==="overview"){if(!fly&&!trans){if(route&&route.plan&&route.pending&&route.from&&route.from.w&&(route.from.w!==WKEY||Math.hypot(route.from.x-me.x,route.from.z-me.z)>3)){mapGo();return}flyTo("drive",2.4)}}else setOpts(false)};
$("bOver").onclick=()=>{if(!fly&&!trans)flyTo("overview")};
$("bUp").onclick=()=>{if(!fly&&!trans)goCampus()};
$("bCam").onclick=cycleCam;
$("bar").addEventListener("click",e=>{const b=e.target.closest("button");if(b&&e.detail>0&&document.activeElement===b)b.blur()});
$("bRun").onclick=()=>{if(run)runCancel("Coffee run cancelled");else runStart()};
// While you drive, the start card stays up as the options card (Esc, Hide or the toolbar button tuck it away).
// A pointer click mustn't leave a chip focused there: arrow keys would change the chip instead of steering.
let optsOpen=true;
function setOpts(on){optsOpen=!!on;document.body.dataset.opts=optsOpen?"1":"0";$("bOpts").setAttribute("aria-expanded",String(optsOpen));if(!optsOpen&&$("start").contains(document.activeElement))document.activeElement.blur()}
$("bOpts").onclick=()=>{if($("panel").classList.contains("open")){closeFind();setOpts(true)}else setOpts(!optsOpen)};
$("optsHide").onclick=()=>setOpts(false);
$("start").addEventListener("click",e=>{const b=e.target.closest("button");if(b&&e.detail>0&&mode!=="overview"&&document.activeElement===b)b.blur()});
// from the options card: straight to a floor's lobby or outside, staying in the driver's seat
function jumpTo(k,m){
  if(trans||k===WKEY)return;
  const camp=k==="campus",p=camp?null:CAMPUS.parseKey(k),b=p&&bldg(p.b);
  goWorld(k,{mode:m||mode,title:camp?"Outside":(b?b.name:floorName(k)),sub:camp?(DATA.campus.name||"Campus"):"Floor "+p.f}).then(ok=>{
    if(ok&&!camp){const m=modelFor(k),n=m&&m.stats&&m.stats.occupied;toast(floorName(k)+(n?" · "+plural(n,"person","people"):""))}});
}
// the game opens in the driver's seat: a short swoop down onto your car, with the options card open beside it
function introDrive(){
  ovPose(camPos,camLook);camera.fov=fovFor("overview");me.camH=me.h;camYawOff=0;camHintShown=false; // the keys hint follows (again, if a loading screen hid the first)
  fly={t:0,dur:REDUCED?.3:1.5,p0:camPos.clone(),l0:camLook.clone(),f0:camera.fov,to:"drive"};document.body.dataset.fly="1";
  setMode("drive");
}
$("bSound").onclick=()=>{audio();setMuted(!muted)};
function closeTimes(){$("side").classList.remove("open");$("bTimes").setAttribute("aria-expanded","false");$("start").classList.remove("tucked")}
$("bTimes").onclick=()=>{const o=$("side").classList.toggle("open");$("bTimes").setAttribute("aria-expanded",String(o));$("start").classList.toggle("tucked",o)};
document.addEventListener("pointerdown",()=>audio(),{once:true});

/* ---------- start card and brand ---------- */
function updateBrand(){
  $("brandT").textContent=WKIND==="campus"?(DATA.campus.name||"Campus"):floorName(WKEY);
  $("brandS").textContent=WKIND==="campus"?"RC office":(WM.stats?plural(WM.stats.occupied||0,"person","people"):"RC office");
  $("mapCap").textContent=WKIND==="campus"?"Outside":floorShort(WKEY);
}
function renderStart(){
  if(!DATA)return;
  const camp=WKIND==="campus";
  $("myDesk").hidden=$("myLook").hidden=!myDesk;
  $("bSetup").hidden=$("bSetup2").hidden=!canSetup;$("suggestB").hidden=!canSuggest();
  const ban=$("banner");ban.hidden=!DATA.demo;ban.textContent=canSetup?"These are sample people. Load your real seating in Set up.":"These are sample people until the page owner loads real seating.";
  if(camp)$("planT").hidden=true;
  else{const sp=DATA.floors[WKEY];$("planT").hidden=!(sp&&sp.plan&&sp.plan.asset);$("planT").textContent=planOn?"Hide floor plan":"Show floor plan"}
  $("go").textContent=mode==="overview"?"Let's go":"Keep driving";
  renderLegend();
  if(mapOpen){mapRenderChrome();mapEditLink()} // who may edit is known once the page's capabilities arrive
  if(pickOpen)$("firstH").textContent=DATA.campus.name||"Campus"; // (the page's own campus may arrive after the sample)
}

/* ---------- where to: type a person, team, room or floor and get taken there; or a surprise ---------- */
// every floor and the outside, alongside the people, rooms and amenities Find knows
function wherePlaces(){
  const out=[],ks=new Set(floorKeys());
  for(const b of DATA.campus.buildings)for(let f=1;f<=b.floors;f++){const k=CAMPUS.key(b.id,f);if(!ks.has(k))continue;const n=(DATA.rosters[k]||[]).length;
    out.push({w:k,kind:"floor",id:"floor:"+k,name:`${b.name} · Floor ${f}`,sub:n?plural(n,"person","people"):"Floor "+f,s:`${b.name} ${b.short||""} floor ${f} ${f}f level`.toLowerCase()})}
  out.push({w:"campus",kind:"outside",id:"outside",name:"Outside",sub:"Around the buildings",s:"outside outdoors campus parking lot"});
  return out;
}
// "floor 2", "2f", "fl 2" pick a floor number and "building 1", "b1", "bldg 1" a building, so "floor 2" doesn't also find
// Building 2 · Floor 1; any other words must match the floor's name
function whereSearch(v){
  v=v.trim().toLowerCase();if(!v)return[];
  let q=v;const bm=q.match(/\b(?:building|bldg|b)\s*(\d+)\b/);if(bm)q=q.replace(bm[0]," "); // the building first: "building 2 floor 3"
  const fm=q.match(/\b(?:floor|fl|f)\s*(\d+)\b|\b(\d+)\s*(?:st|nd|rd|th)?\s*(?:f|fl|floor)\b/);if(fm)q=q.replace(fm[0]," ");
  const rest=q.split(/\s+/).filter(Boolean);
  const on=it=>{if(it.w==="campus")return false;const p=CAMPUS.parseKey(it.w),b=p&&bldg(p.b),bn=b&&(String(b.name).match(/\d+/)||[])[0];
    return(!fm||p.f===+(fm[1]||fm[2]))&&(!bm||bn===bm[1]||String(p.b)===bm[1])};
  // places match at word starts, so "di" or "el" doesn't list floors ("building", "level") ahead of the people
  const starts=(it,toks)=>{const w=it.s.split(/\s+/);return toks.every(t=>w.some(x=>x.startsWith(t)))};
  if(!fm&&!bm)return wherePlaces().filter(it=>starts(it,v.split(/\s+/))).slice(0,4).concat(search(v)).slice(0,7);
  const fl=wherePlaces().filter(it=>it.kind==="floor"&&on(it)&&starts(it,rest));
  return fl.slice(0,4).concat(rest.length?search(rest.join(" "),on):[]).slice(0,7);
}
const wq=$("wq"),wres=$("wres");let wList=[],wSel=-1,wMsg="";
// a list's "nothing matches" note sits under it (a listbox holds only options) and a screen reader hears it
function srSay(t){const r=$("dirLive");r.textContent="";setTimeout(()=>{r.textContent=t},30)}
function listMsg(id,msg){const m=$(id);if(m){m.textContent=msg||"";m.hidden=!msg}if(msg)srSay(msg)}
function renderWhere(list,msg){
  wres.innerHTML="";wList=list;wSel=-1;wMsg=msg||"";wq.removeAttribute("aria-activedescendant");
  list.forEach((it,i)=>{const li=document.createElement("li"),b=document.createElement("button");li.setAttribute("role","presentation");b.type="button";b.setAttribute("role","option");b.id="wr"+i;b.setAttribute("aria-selected","false");b.tabIndex=-1;
    const n=document.createElement("span");n.className="rn";n.textContent=it.name;const kl=it.kind==="floor"?"Floor":it.kind==="outside"?"":KIND_LABEL(it);if(kl){const k=document.createElement("span");k.className="kd";k.textContent=kl;n.appendChild(k)}
    const m=document.createElement("span");m.className="rm";m.textContent=it.sub;b.append(n,m);b.onclick=()=>whereGo(it);li.appendChild(b);wres.appendChild(li)});
  listMsg("wresMsg",msg);
  wq.setAttribute("aria-expanded",String(!!list.length));
}
wq.addEventListener("input",()=>{const v=wq.value.trim();if(!v){renderWhere([]);return}const h=whereSearch(v);renderWhere(h,h.length?"":`Nothing matches “${v}”. Try a first name, a team, “kitchen” or “floor 2”.`)});
wq.addEventListener("keydown",e=>{
  if(e.isComposing||e.keyCode===229)return; // (Enter that confirms an IME composition)
  if(e.key==="ArrowDown"||e.key==="ArrowUp"){if(!wList.length)return;e.preventDefault();wSel=(wSel+(e.key==="ArrowDown"?1:-1)+wList.length)%wList.length;wres.querySelectorAll("button[role=option]").forEach((b,i)=>b.setAttribute("aria-selected",String(i===wSel)));wq.setAttribute("aria-activedescendant","wr"+wSel);const b=$("wr"+wSel);b&&b.scrollIntoView({block:"nearest"})}
  else if(e.key==="Enter"){e.preventDefault();e.stopPropagation();const it=wList[wSel>=0?wSel:0];if(it)whereGo(it)}
});
// go there: a floor or the outside through the fade; a person, room or amenity by a route you drive
function whereGo(it,msg){
  if(!it||trans)return;
  wq.value="";renderWhere([]);wq.blur();setOpts(false);
  if(it.kind==="floor"||it.kind==="outside"){if(it.w===WKEY){if(mode==="overview")flyTo("drive",1.6);toast("You're already here")}else jumpTo(it.w,"drive");return}
  if(mode==="overview")flyTo("drive",1.8)
  const ok=routeTo(it,!!msg);if(msg)toast(ok?msg:`Couldn't find a way to ${it.name} from here. Try Surprise me again.`);
}
// somewhere you haven't asked for: mostly a coworker's desk, sometimes a room or amenity; never right where you are
function surprise(){
  const idx=buildIndex().filter(x=>x.w!=="campus");if(!idx.length){toast("Nothing to pick yet: no people or rooms on any floor.");return}
  const pos=curPos(),far=x=>x.w!==pos.w||Math.hypot(x.x-pos.x,x.z-pos.z)>8;
  const ppl=idx.filter(x=>x.kind==="desk"&&far(x)),rooms=idx.filter(x=>x.kind!=="desk"&&far(x));
  const pool=(Math.random()<.7&&ppl.length?ppl:rooms.length?rooms:ppl.length?ppl:idx),it=pool[Math.floor(Math.random()*pool.length)];
  const where=it.w===WKEY?"":" · "+floorName(it.w);
  whereGo(it,it.kind==="desk"?`Surprise! Go say hi to ${it.name}${it.team?" ("+it.team+")":""}${where}`:`Surprise! Head to ${it.name}${where}`);
}
$("surprise").onclick=surprise;
function rebuildScene(){clearRoot();buildWorld();buildCars();rebuildTags();restoreCups();setTarget(target);routeVisuals();updateGates();drawMapBase();labelsClear()}
$("planT").onclick=()=>{planOn=!planOn;store.set("rc-plan",planOn?"1":"0");rebuildScene();renderStart()};
$("suggestB").onclick=()=>{setOpts(false);openSuggest(WKEY)};
function renderLegend(){
  const lg=$("legend");lg.innerHTML="";if(WKIND!=="floor")return;
  (WM.teams||[]).filter(t=>t.team&&t.count).slice(0,10).forEach(t=>{const el=document.createElement("span"),i=document.createElement("i"),n=document.createElement("em"),b=document.createElement("b");i.style.background=teamColorOf(t.team);n.textContent=t.team;b.textContent=t.count;el.append(i,n,b);lg.appendChild(el)});
}

/* ---------- find: people, rooms and amenities on every floor ---------- */
let peopleIdx=null;
function buildIndex(){
  if(peopleIdx)return peopleIdx;const out=[];
  for(const k of floorKeys()){const m=modelFor(k);if(!m)continue;const byId=new Map();(m.desks||[]).forEach((d,i)=>byId.set("desk:"+d.id,i));
    for(const d of m.dests||[]){
      if(!isFinite(d.x)||!isFinite(d.z))continue;
      if(d.kind==="desk"){const di=byId.get(d.id);const desk=di!=null?m.desks[di]:null;if(!desk||desk.person<0)continue;const p=m.people[desk.person];if(!p)continue;
        out.push({w:k,kind:"desk",id:d.id,di,name:p.name,team:p.team,sub:`${p.title?p.title+" · ":""}${p.team||"No team"} · ${floorShort(k)} · Desk ${desk.id}`,x:d.x,z:d.z,a:d.a||0,s:(p.name+" "+(p.team||"")+" "+(p.title||"")+" "+desk.id).toLowerCase()})}
      else{if(/^elev:/.test(d.id)||d.id==="exit")continue;out.push({w:k,kind:d.kind,id:d.id,name:d.name,sub:(d.sub?d.sub+" · ":"")+floorShort(k),x:d.x,z:d.z,a:d.a||0,s:(d.name+" "+(d.sub||"")+" "+floorName(k)).toLowerCase()})}
    }
  }
  const E=extModel();if(E)for(const d of E.dests||[])if(isFinite(d.x))out.push({w:"campus",kind:"amenity",id:d.id,name:d.name,sub:d.sub||"Outside",x:d.x,z:d.z,a:d.a||0,s:(d.name+" "+(d.sub||"")).toLowerCase()});
  peopleIdx=out;findMyDesk();return out;
}
// the index's current entry for a place picked earlier (the data may have changed since): same floor and id (a desk also
// the same person), else that person at their new desk; null when it's gone
function freshDest(d){if(!d)return null;const ix=buildIndex();return ix.find(x=>x.w===d.w&&x.id===d.id&&(d.kind!=="desk"||x.name===d.name))||(d.kind==="desk"?ix.find(x=>x.kind==="desk"&&x.name===d.name):null)||null}
const results=$("results");let resList=[],resSel=-1,picked=null;
function openFind(keepPick){$("panel").classList.add("open");document.body.dataset.find="1";$("bOpts").setAttribute("aria-expanded","false");$("bFind").setAttribute("aria-expanded","true");const idx=buildIndex(),n=idx.filter(x=>x.kind==="desk").length,m=idx.length-n;$("findK").textContent=`${DATA.campus.name||"Campus"} · ${nf(n)} ${n===1?"person":"people"} · ${nf(m)} ${m===1?"room":"rooms"}`;if(!keepPick){$("pick").hidden=true;picked=null}if(!keepPick||innerWidth>760)q.focus()}
function closeFind(){$("panel").classList.remove("open");document.body.dataset.find="0";$("bOpts").setAttribute("aria-expanded",String(optsOpen));$("bFind").setAttribute("aria-expanded","false");q.blur()}
$("bFind").onclick=()=>$("panel").classList.contains("open")?closeFind():openFind();
function search(v,keep){
  v=v.trim().toLowerCase();if(!v)return[];const toks=v.split(/\s+/);const out=[];
  for(const it of buildIndex()){if(keep&&!keep(it)||!toks.every(t=>it.s.includes(t)))continue;const nm=it.name.toLowerCase();let sc=nm.startsWith(v)?0:nm.split(/\s+/).some(w=>w.startsWith(toks[0]))?1:nm.includes(v)?2:3;if(it.w===WKEY)sc-=.5;if(it.kind!=="desk")sc+=.2;out.push([sc,it])}
  out.sort((a,b)=>a[0]-b[0]||a[1].name.localeCompare(b[1].name));return out.slice(0,8).map(a=>a[1]);
}
const KIND_LABEL=it=>it.kind==="desk"?"":it.id==="kitchen"?"Kitchen":/^room:/.test(it.id)?"Room":"Place";
function renderResults(list,msg){
  results.innerHTML="";resList=list;resSel=-1;
  list.forEach((it,i)=>{const li=document.createElement("li"),b=document.createElement("button");li.setAttribute("role","presentation");b.type="button";b.setAttribute("role","option");b.id="res"+i;b.setAttribute("aria-selected","false");
    const n=document.createElement("span");n.className="rn";n.textContent=it.name;const kl=KIND_LABEL(it);if(kl){const k=document.createElement("span");k.className="kd";k.textContent=kl;n.appendChild(k)}
    const m=document.createElement("span");m.className="rm";m.textContent=it.sub;b.append(n,m);b.onclick=()=>showPick(it);li.appendChild(b);results.appendChild(li)});
  listMsg("findMsg",msg);
}
q.addEventListener("input",()=>{const v=q.value.trim();if(!v){renderResults([]);return}const hits=search(v);renderResults(hits,hits.length?"":`No one or nothing matches “${v}”.`)});
q.addEventListener("keydown",e=>{
  if(e.isComposing||e.keyCode===229)return;
  if(e.key==="ArrowDown"||e.key==="ArrowUp"){if(!resList.length)return;e.preventDefault();resSel=(resSel+(e.key==="ArrowDown"?1:-1)+resList.length)%resList.length;results.querySelectorAll("button[role=option]").forEach((b,i)=>b.setAttribute("aria-selected",String(i===resSel)));q.setAttribute("aria-activedescendant","res"+resSel);const b=$("res"+resSel);b&&b.scrollIntoView({block:"nearest"})}
  else if(e.key==="Enter"){const it=resList[resSel>=0?resSel:0];if(it)showPick(it)}
});
function showPick(it){
  picked=it;$("pick").hidden=false;$("pickN").textContent=it.name;$("pickM").textContent=it.sub;
  $("pView").hidden=mode!=="overview"&&it.w===WKEY;$("pView").textContent=it.w===WKEY?"Show on floor":"See "+floorShort(it.w);
  $("pRace").hidden=it.w===WKEY&&Math.hypot(it.x-(WM.spawn||{x:0}).x,it.z-(WM.spawn||{z:0}).z)<6;
  pMeUI(it);
  setTarget(it);routeVisuals();
  $("pRoute").focus();
}
function pMeUI(it){const cs=deskClaimState(it);$("pMe").hidden=!cs||cs==="taken";$("pMe").textContent=cs==="mine"?"My look":"This is me"}
$("pMe").onclick=()=>{const it=picked;if(!it)return;const claim=deskClaimState(it)!=="mine";if(innerWidth<=760)closeFind();openMe(it,claim)};
$("pRoute").onclick=()=>{const it=picked;if(!it)return;
  if(routeTo(it)){closeFind();if(mode==="overview")rvOpen()}};
$("pRace").onclick=()=>{const it=picked;if(!it)return;closeFind();startRace(it)};
$("pView").onclick=()=>{const it=picked;if(!it)return;closeFind();if(it.w!==WKEY)goFloor(it.w,it).then(()=>{if(mode!=="overview")flyTo("overview")});else{if(mode!=="overview")flyTo("overview");setTarget(it);routeVisuals();ov.tx=it.x*.5;ov.tz=it.z*.5}};
$("rand").onclick=()=>{const ppl=buildIndex().filter(x=>x.kind==="desk");if(!ppl.length)return;const local=ppl.filter(x=>x.w===WKEY),pool_=local.length&&Math.random()<.6?local:ppl;showPick(pool_[Math.floor(Math.random()*pool_.length)])};
$("clear").onclick=()=>{clearRoute();$("pick").hidden=true};
let myDesk=null;
const normName=s=>String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
// match the signed-in name to the seating (only the floor that has them gets built): every script first (PEOPLE.norm, as claims
// compare names), then the old Latin-only key, so a profile name written in two scripts still finds its Latin seating row
function findMyDesk(){
  myDesk=DATA?myClaimItem():null;
  if(!myDesk&&DATA)for(const nf of [PEOPLE.norm,normName]){const n=nf(myName);if(!n)continue;
    for(const k of floorKeys()){
      if(!(DATA.rosters[k]||[]).some(p=>nf(p.name)===n))continue;
      const m=modelFor(k);if(!m)break;const pi=(m.people||[]).findIndex(p=>nf(p.name)===n),p=m.people[pi],d=p&&m.desks[p.desk];
      const dest=d&&(m.dests||[]).find(x=>x.id==="desk:"+d.id);
      if(dest)myDesk={w:k,kind:"desk",id:dest.id,di:p.desk,name:p.name,team:p.team,sub:`${p.title?p.title+" · ":""}${p.team||"No team"} · ${floorShort(k)} · Desk ${d.id}`,x:dest.x,z:dest.z,a:dest.a||0,s:""};
      break;
    }
    if(myDesk)break;
  }
  $("myDeskB").hidden=!myDesk;$("myDesk").hidden=!myDesk;$("myLook").hidden=!myDesk;
  mapDeskChanged();
}
const isMyDesk=di=>!!(myDesk&&myDesk.w===WKEY&&myDesk.di===di);
$("myDeskB").onclick=$("myDesk").onclick=()=>{if(!myDesk)return;showPick(myDesk);openFind(true);if(mode!=="overview"||myDesk.w===WKEY){routeTo(myDesk)}};

/* ---------- labels near you ---------- */
const labelCache=new Map(),liveLabels=new Set();
function labelFor(di){if(labelCache.has(di))return labelCache.get(di);const d=WM.desks[di],p=WM.people[d.person];const s=spriteFrom(textCanvas([p?p.name:"Open desk",d.id],{size:48,pad:18,stripe:p?teamColorOf(d.team):"#BDBBB3"}),.26);const ch=d.chair>=0&&WM.chairs[d.chair];s.position.set(ch?(d.x*.55+ch.x*.45):d.x,1.52,ch?(d.z*.55+ch.z*.45):d.z);labelCache.set(di,s);return s}
function labelsClear(){for(const i of liveLabels){const s=labelCache.get(i);if(s)scene.remove(s)}liveLabels.clear();for(const s of labelCache.values())disposeSprite(s);labelCache.clear()}
function updateLabels(){
  if(WKIND!=="floor"){if(liveLabels.size)labelsClear();return}
  let fxp,fzp,rng,max;
  if(mode==="drive"&&!fly){fxp=me.x;fzp=me.z;rng=camMode==="top"?Math.min(9,topH*.9):camMode==="iso"?Math.min(9,isoSpan()*.75):5.5;max=camMode==="top"?44:26}else{rng=-1;max=0}
  const near=[],desks=WM.desks||[];if(rng>0)for(let i=0;i<desks.length;i++){const d=desks[i];if(d.person<0)continue;const dd=Math.abs(d.x-fxp)+Math.abs(d.z-fzp);if(dd<rng*1.42){const e=Math.hypot(d.x-fxp,d.z-fzp);if(e<rng)near.push([e,i])}}
  near.sort((a,b)=>a[0]-b[0]);const want=new Set(near.slice(0,max).map(a=>a[1]));if(target&&target.kind==="desk"&&target.w===WKEY&&target.di>=0&&mode!=="overview")want.add(target.di);
  for(const i of liveLabels)if(!want.has(i)){scene.remove(labelFor(i));liveLabels.delete(i)}
  for(const i of want)if(!liveLabels.has(i)&&WM.desks[i]&&WM.desks[i].person>=0){scene.add(labelFor(i));liveLabels.add(i)}
  const sc=mode==="drive"&&camMode==="top"?clamp(topH/5,1,3.2):mode==="drive"&&camMode==="iso"?clamp(isoSpan()/5,1,3.2):1;
  for(const i of liveLabels){const s=labelFor(i);s.scale.set(.26*sc*s.userData.ar,.26*sc,1)}
}

/* ---------- tags over cars + honk pops ---------- */
function tagSprite(name,col){return spriteFrom(textCanvas([name],{size:44,pad:16,stripe:col}),.13,true)}
let meTag=null,botTag=null;
function rebuildTags(){
  disposeSprite(meTag);disposeSprite(botTag);meTag=tagSprite(myName||"You",paint);botTag=tagSprite("Mailbot",bot.paint);tags.add(meTag);tags.add(botTag);
  for(const r of remotes.values()){disposeSprite(r.tag);r.tag=null}
}
// a tag or pop grows with distance to keep its size on screen; under a narrower lens than 42 degrees (2.5D's 26) it grows less
function tagZoom(){return Math.min(1,Math.tan(camera.fov*Math.PI/360)/.3839)}
function placeTag(s,x,y,z){if(!s)return;s.position.set(x,y,z);const d=camera.position.distanceTo(s.position)*tagZoom(),k=clamp(d/4.2,1,15)*s.userData.h;s.scale.set(k*s.userData.ar,k,1)}
const pops=[];
function pop(x,y,z,txt,col){const s=spriteFrom(textCanvas([txt],{size:52,pad:14,stripe:col}),.12,true);s.position.set(x,y,z);tags.add(s);pops.push({s,t:0})}
function popsFrame(dt){for(let i=pops.length-1;i>=0;i--){const p=pops[i];p.t+=dt;p.s.position.y+=dt*.5;const d=camera.position.distanceTo(p.s.position)*tagZoom(),k=clamp(d/3.2,1,26)*p.s.userData.h*(1+Math.min(1,p.t*6)*.3);p.s.scale.set(k*p.s.userData.ar,k,1);p.s.material.opacity=1-Math.max(0,(p.t-.5)/.4);if(p.t>.9){disposeSprite(p.s);pops.splice(i,1)}}}
let hornCount=0,lastHonk=0;
const HONK={car:["horn","HONK"],dog:["bark","WOOF"],cat:["meow","MEOW"]};
function honk(){const n=performance.now();if(n-lastHonk<350)return;lastHonk=n;if(me.kind==="dog")me.woofReq=true;hornCount++;const h=HONK[me.kind]||HONK.car;SFX[h[0]](1);pop(me.x,me.y+.5+tagH(me.kind)-.36,me.z,h[1],paint)}
const tagH=k=>k==="dog"?.66:k==="cat"?.52:.36;

/* ---------- look card (while you drive: whose desk you're under / whose chair you bumped) ---------- */
const lookEl=$("look");let lastLook=-2,bumpMsg=null;
function deskInfo(di){const d=WM.desks[di],p=d&&d.person>=0?WM.people[d.person]:null;return{d,p}}
function bumpedChair(ch){if(ch.desk<0)return;const{d,p}=deskInfo(ch.desk);if(!d)return;bumpMsg={i:ch.desk,t:performance.now(),txt:p?"You bumped "+p.name+"'s chair":"You bumped an open desk's chair"}}
function underDesk(x,z){const desks=WM.desks||[];for(let k=0;k<desks.length;k++){const d=desks[k];if(d.arr==="hot"||d.arr==="lab")continue;const dx=x-d.x,dz=z-d.z;if(Math.abs(dx)>1.2||Math.abs(dz)>1.2)continue;const c=Math.cos(d.a||0),s=Math.sin(d.a||0),lx=dx*c-dz*s,lz=dx*s+dz*c,w=d.w||1.56,dd=d.dd||.78;if(Math.abs(lx)<w/2&&Math.abs(lz)<dd/2)return k}return -1}
function updateLookCard(force){
  let i=null,title="",meta="";
  if(WKIND==="floor"&&mode==="drive"&&!fly){
    if(bumpMsg&&performance.now()-bumpMsg.t<1800){i=1e6+bumpMsg.i;title=bumpMsg.txt;const{d,p}=deskInfo(bumpMsg.i);meta=p?`${p.title?p.title+" · ":""}${d.id}`:d.id}
    else{const k=underDesk(me.x,me.z);if(k>=0){const{d,p}=deskInfo(k);i=k;const on=me.y>.5;title=p?(on?"On ":"Under ")+(isMyDesk(k)?"your desk":p.name+"'s desk"):(on?"On an open desk":"Under an open desk");meta=p?`${p.title?p.title+" · ":""}${p.team||""}`:d.id}}
  }
  if(i===lastLook&&!force)return;lastLook=i;
  if(i==null){lookEl.hidden=true;return}
  lookEl.hidden=false;$("lookName").textContent=title;$("lookMeta").textContent=meta;
}

/* ---------- toast ---------- */
let toastT=0;function toast(m){const t=$("toast");t.textContent=m;t.dataset.show="1";clearTimeout(toastT);toastT=setTimeout(()=>t.dataset.show="0",2800)}
function toastAir(s){if(s>.45)pop(me.x,me.y+.5,me.z,s.toFixed(1)+"s air",paint)}

/* ---------- minimap ---------- */
const map=$("map"),mg=map.getContext("2d"),mbase=document.createElement("canvas");mbase.width=map.width;mbase.height=map.height;
let msc=1,mox=0,moz=0;const mx=x=>mox+(x+PW/2)*msc,mz=z=>moz+(z+PD/2)*msc;
function drawMapBase(){
  const g=mbase.getContext("2d"),dark=S.ui==="dark",ink=dark?"#C9D2E3":"#5D655F",W_=mbase.width,H_=mbase.height;g.clearRect(0,0,W_,H_);
  msc=Math.min(W_/PW,H_/PD)*.97;mox=(W_-PW*msc)/2;moz=(H_-PD*msc)/2;
  if(!WM)return;
  if(WKIND==="campus"){
    g.fillStyle=dark?"rgba(255,255,255,.05)":"#DCE5D2";g.fillRect(mx(-PW/2),mz(-PD/2),PW*msc,PD*msc);
    const AC2={road:dark?"rgba(255,255,255,.16)":"#B9B7AF",parking:dark?"rgba(255,255,255,.1)":"#CFCDC6",plaza:dark?"rgba(255,255,255,.08)":"#EDEAE2",walk:dark?"rgba(255,255,255,.08)":"#EDEAE2",grass:dark?"rgba(120,255,140,.08)":"#CFE0C3"};
    (WM.areas||[]).forEach(a=>{g.fillStyle=AC2[a.kind]||AC2.plaza;g.fillRect(mx(a.x-a.w/2),mz(a.z-a.d/2),a.w*msc,a.d*msc)});
    (WM.buildings||[]).forEach(b=>{g.fillStyle=ink;g.fillRect(mx(b.x-b.w/2),mz(b.z-b.d/2),b.w*msc,b.d*msc);g.fillStyle=dark?"#07071A":"#FFFFFF";g.font="700 18px Archivo, sans-serif";g.textAlign="center";g.textBaseline="middle";g.fillText(b.short||b.id,mx(b.x),mz(b.z));if(b.door){g.fillStyle=S.acc;g.beginPath();g.arc(mx(b.door.x),mz(b.door.z),5,0,7);g.fill()}});
    return;
  }
  g.fillStyle=dark?"rgba(255,255,255,.05)":"#E4E2DB";g.fillRect(mx(-PW/2),mz(-PD/2),PW*msc,PD*msc);
  (WM.areas||[]).forEach(a=>{const c=a.team?teamColorOf(a.team):a.kind==="esd"?"#3F7FB0":a.kind==="tile"?"#FFFFFF":null;if(!c)return;g.fillStyle=c+(dark?"44":"33");g.fillRect(mx(a.x-a.w/2),mz(a.z-a.d/2),a.w*msc,a.d*msc)});
  (WM.rooms||[]).forEach(r=>{if(r.type==="open")return;g.fillStyle=r.solid?(dark?"rgba(255,255,255,.18)":"#C9C6BD"):"transparent";g.fillRect(mx(r.x-r.w/2),mz(r.z-r.d/2),r.w*msc,r.d*msc)});
  (WM.desks||[]).forEach(d=>{g.fillStyle=d.person>=0?teamColorOf(d.team):"#BDBBB3";const w=(Math.abs(Math.sin(d.a||0))>.5?d.dd:d.w)||1.5,dd=(Math.abs(Math.sin(d.a||0))>.5?d.w:d.dd)||.78;g.fillRect(mx(d.x-w/2),mz(d.z-dd/2),Math.max(1,w*msc),Math.max(1,dd*msc))});
  g.strokeStyle=ink;g.lineCap="round";(WM.walls||[]).forEach(w=>{g.lineWidth=w.kind==="ext"?3:w.kind==="part"?.8:w.kind==="glass"?1:1.6;g.globalAlpha=w.kind==="glass"?.6:1;g.beginPath();g.moveTo(mx(w.x1),mz(w.z1));g.lineTo(mx(w.x2),mz(w.z2));g.stroke()});g.globalAlpha=1;
  g.fillStyle="#F2C14E";(WM.ramps||[]).forEach(r=>{const l=r.k==="hump"?r.len:r.len+KB,w=r.w;r.ax==="x"?g.fillRect(mx(r.x-l/2),mz(r.z-w/2),l*msc,w*msc):g.fillRect(mx(r.x-w/2),mz(r.z-l/2),w*msc,l*msc)});
  g.fillStyle=S.acc;(WM.elevators||[]).forEach(e=>{if(e.pad)g.fillRect(mx(e.pad.x)-4,mz(e.pad.z)-4,8,8)});if(WM.exit){g.beginPath();g.arc(mx(WM.exit.x),mz(WM.exit.z),5,0,7);g.fill()}
}
function mapArrow(x,z,h,col,big){mg.save();mg.translate(mx(x),mz(z));mg.rotate(-h);mg.fillStyle=col;mg.strokeStyle=S.ui==="dark"?"#07071A":"#ffffff";mg.lineWidth=2;const s=big?1.3:1;mg.beginPath();mg.moveTo(0,-9*s);mg.lineTo(6*s,7*s);mg.lineTo(-6*s,7*s);mg.closePath();mg.fill();mg.stroke();mg.restore()}
function drawMap(){
  mg.clearRect(0,0,map.width,map.height);mg.drawImage(mbase,0,0);
  const leg=race?{pts:race.pts}:curLeg();
  if(leg&&leg.pts&&leg.pts.length>1){mg.strokeStyle=S.acc;mg.lineWidth=3;mg.lineJoin="round";mg.beginPath();leg.pts.forEach((p,i)=>i?mg.lineTo(mx(p[0]),mz(p[1])):mg.moveTo(mx(p[0]),mz(p[1])));mg.stroke();const e=leg.pts[leg.pts.length-1];mg.fillStyle=S.acc;mg.beginPath();mg.arc(mx(e[0]),mz(e[1]),6,0,7);mg.fill()}
  else{const obj=objective();if(obj){mg.strokeStyle=S.acc;mg.setLineDash([6,6]);mg.lineWidth=2;mg.beginPath();mg.moveTo(mx(me.x),mz(me.z));mg.lineTo(mx(obj.x),mz(obj.z));mg.stroke();mg.setLineDash([]);mg.fillStyle=S.acc;mg.beginPath();mg.arc(mx(obj.x),mz(obj.z),7,0,7);mg.fill()}}
  if(BOTPATH.length)mapArrow(bot.x,bot.z,bot.h,bot.paint);
  for(const r of remotes.values()){if(!r.has||r.w!==WKEY||r.m==="o")continue;mapArrow(r.car.x,r.car.z,r.car.h,r.paint)}
  mapArrow(me.x,me.z,me.h,paint,mode==="drive");
  $("coords").textContent=`${me.x.toFixed(0)}, ${me.z.toFixed(0)} m`;
}
function objective(){if(run){const s=ROUTE[run.stage];return{x:s.x,z:s.z,k:"run",s}}if(race){const g=race.gates[race.gi];return g?{x:g.x,z:g.z,k:"race"}:null}if(target&&target.w===WKEY)return{x:target.x,z:target.z,k:"pin"};return null}

/* ---------- HUD ---------- */
const statusEl=$("status");let statusKey="";
const ARROW='<svg class="cmp" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l7 18-7-4-7 4z" fill="currentColor"/></svg>';
let hudSk=-1,hudTier=-1,hudLock=null,hudTag=null,cmpDeg=0;
function hudFrame(){
  const sp=Math.abs(me.vF)*3.6;$("spd").textContent=Math.round(sp);
  $("boostBar").style.transform=`scaleX(${me.boost.toFixed(3)})`;
  $("tBoostTag").dataset.on=me.boosting?"1":"0";$("tDriftTag").dataset.on=me.drift?"1":"0";$("tAirTag").dataset.on=me.air?"1":"0";
  // the skill meter: the drift charge (car), the woof cooling down (dog), the air jump still in hand (cat)
  const k=me.kind,sk=k==="car"?(me.drift?Math.min(1,me.driftT/1.4):me.turboT>0?1:0):k==="dog"?1-me.woofCd/1.5:(me.airJumps<1?1:0),tier=k==="car"?(me.drift?me.driftTier:me.turboT>0?(me.sl||1):0):k==="dog"?(me.woofCd<=0?3:0):(me.airJumps<1?3:0);
  const tagOn=(k==="car"?tier>0:k==="dog"?tier===3:me.air&&tier===3)?"1":"0";
  if(hudSk!==sk||hudTier!==tier||hudLock!==me.boostLock||hudTag!==tagOn){hudSk=sk;hudTier=tier;hudLock=me.boostLock;hudTag=tagOn;$("skillBar").style.transform=`scaleX(${sk.toFixed(3)})`;$("skillBar").dataset.tier=tier;$("boostBar").dataset.lock=me.boostLock?"1":"0";$("tSkillTag").dataset.on=tagOn}
  if(mode==="overview"){if(!statusEl.hidden)statusEl.hidden=true;statusKey="";return}
  if(joinable&&performance.now()<joinable.until&&mode==="drive"&&!run&&!race){ // a coworker just started a race here: offer a tappable Join
    const key="join|"+joinable.rc.t0;
    if(key!==statusKey){statusKey=key;statusEl.innerHTML='<span class="tx"><em></em> is racing to <em></em></span><button class="tb" type="button" id="joinB">Join race <kbd>Y</kbd></button>';const ems=statusEl.querySelectorAll("em");ems[0].textContent=joinable.r.name||"A coworker";ems[1].textContent=joinable.rc.n;$("joinB").onclick=joinRace}
    statusEl.hidden=false;return;
  }
  let kind=null,tx,tz,txt,em="",dist,clock=null,closable=false;
  if(run){const s=ROUTE[run.stage];kind="run";tx=s.x;tz=s.z;clock=run.t;txt=run.phase==="count"?"Get ready":s.k==="pickup"?"Next: kitchen":"Deliver to <em></em>";em=s.name||"";dist=Math.hypot(tx-me.x,tz-me.z)}
  else if(race){const g=race.gates[race.gi]||race.gates[race.gates.length-1];kind="race";tx=g.x;tz=g.z;clock=race.t;txt=race.phase==="count"?"Get ready":`Gate ${race.gi+1}/${race.gates.length} · <em></em>`;em=race.dest.name;dist=Math.hypot(tx-me.x,tz-me.z)}
  else if(route){const leg=curLeg();closable=true;
    if(leg&&route.tr){kind="route";const a=route.tr.ahead||leg.pts[leg.pts.length-1];tx=a[0];tz=a[1];dist=route.tr.remain;
      if(leg.end.kind==="dest"){txt=route.arrived?"Arrived at <em></em>":"To <em></em>";em=route.to.name}else{txt="<em></em>";em=leg.end.label||"Keep going"}
      // the next step of the directions (the same words as on the map) and how far it is; a screen reader hears each new one
      // (the arrival line waits until you are close: far off, the bar keeps "To <name>" and its distance)
      const st0=!route.arrived&&route.guide&&GUIDE.next(route.guide,route.li,route.tr.along),st=st0&&!(st0.k==="arrive"&&st0.li===route.li&&st0.s-route.tr.along>12)?st0:null;
      if(st&&st.short){txt="<em></em>";em=st.short;if(st.li===route.li&&isFinite(st.s))dist=st.s-route.tr.along>.5?st.s-route.tr.along:null; // (a start step is right here: no distance)
        if(st.n!==route.said){route.said=st.n;$("dirLive").textContent=st.text}}}
    else{kind="route";tx=route.to.x;tz=route.to.z;dist=null;txt="Finding a route to <em></em>";em=route.to.name}}
  else if(target&&target.w===WKEY){kind="pin";closable=true;tx=target.x;tz=target.z;dist=Math.hypot(tx-me.x,tz-me.z);txt="Pinned: <em></em>";em=target.name}
  // on another floor: no direction to point (the arrow hides); a short name like "R&D" shows as typed
  else if(target){kind="pin";closable=true;tx=me.x;tz=me.z-1;dist=null;txt="<em></em> is on "+String(floorShort(target.w)||"").replace(/[&<>]/g,c=>c==="&"?"&amp;":c==="<"?"&lt;":"&gt;")+" · open Find for a route";em=target.name}
  if(!kind){if(!statusEl.hidden)statusEl.hidden=true;statusKey="";return}
  const key=kind+"|"+txt+"|"+em+"|"+(clock!=null)+closable;
  if(key!==statusKey){statusKey=key;statusEl.innerHTML=ARROW+(clock!=null?'<span class="tmr"></span>':"")+'<span class="tx">'+txt+'<span class="ds"></span></span>'+(closable?'<button class="x" type="button" aria-label="Clear route" title="Clear route (X)">×</button>':"");const e=statusEl.querySelector("em");if(e)e.textContent=em;const x=statusEl.querySelector(".x");if(x)x.onclick=()=>{clearRoute();$("pick").hidden=true}}
  statusEl.hidden=false;
  const camYaw=Math.atan2(-(camLook.x-camPos.x),-(camLook.z-camPos.z)),bearing=Math.atan2(-(tx-me.x),-(tz-me.z)),rel=camMode==="top"&&mode==="drive"?-bearing:-angDiff(camYaw,bearing);
  // turn the arrow the short way round (rel jumps from +180° to -180° when the target is right behind you)
  {const c=statusEl.querySelector(".cmp"),d=rel*180/Math.PI;cmpDeg+=((d-cmpDeg)%360+540)%360-180;c.style.transform=`rotate(${cmpDeg.toFixed(1)}deg)`;c.style.visibility=kind==="pin"&&dist==null?"hidden":""}
  statusEl.querySelector(".ds").textContent=dist!=null?" · "+Math.max(0,dist).toFixed(0)+" m":"";
  const tm=statusEl.querySelector(".tmr");if(tm)tm.textContent=fmt(clock||0);
}
function setHelp(){
  const h=$("help");
  if(mode==="drive")h.innerHTML=me.kind==="car"?"<kbd>W A S D</kbd> drive · <kbd>Space</kbd> drift (hold through a turn: turbo) · <kbd>J</kbd> jump · <kbd>Shift</kbd> boost · <kbd>H</kbd> horn · <kbd>V</kbd> camera · <kbd>/</kbd> find · <kbd>R</kbd> restart · <kbd>X</kbd> clear route · <kbd>L</kbd> my look · <kbd>G</kbd> map"
    :me.kind==="dog"?"<kbd>W A S D</kbd> run · <kbd>Space</kbd> jump · <kbd>Shift</kbd> sprint · <kbd>H</kbd> big woof (pushes chairs) · <kbd>V</kbd> camera · <kbd>/</kbd> find · <kbd>R</kbd> restart · <kbd>X</kbd> clear route · <kbd>L</kbd> my look · <kbd>G</kbd> map"
    :"<kbd>W A S D</kbd> run · <kbd>Space</kbd> jump, again or hold to double jump · <kbd>Shift</kbd> sprint · <kbd>H</kbd> meow · <kbd>V</kbd> camera · <kbd>/</kbd> find · <kbd>R</kbd> restart · <kbd>X</kbd> clear route · <kbd>L</kbd> my look · <kbd>G</kbd> map";
  else h.innerHTML="";
}

/* ---------- results + leaderboards (one doc per person: races/<id> = {t:{raceKey:seconds}, paint, at}) ---------- */
let raceDocs=[],myRaces={},lbLoaded=false,lbFresh=false,lbTimedOut=false,lbErr=false; // lbErr: the races listener failed (for good)
const validT=v=>typeof v==="number"&&isFinite(v)&&v>.5&&v<3600;
let postDenied=false; // set when a time save is refused for access (rules: races/<you> needs Contributor)
function bestOf(key){const v=myRaces[key];return validT(v)?v:null}
// the dog and the cat jump and move differently from the car, so their times go on boards of their own; the car keeps the original keys
const boardKey=k=>me.kind==="car"?k:k+"|"+me.kind,avSuffix=()=>me.kind==="car"?"":" · "+AV_LBL[me.kind];
function boardFor(key,n){const out=[];for(const d of raceDocs){const v=d.data(),t=v&&v.t&&v.t[key];if(validT(t))out.push({id:d.id,t,paint:HEX.test(v.paint)?v.paint:"#9AA0A6"})}out.sort((a,b)=>a.t-b.t);return out.slice(0,n||10)}
async function fillBoard(ol,list,current){
  let ps={};if(user&&list.length){try{ps=await user.profiles(list.map(d=>d.id))}catch(_){}}
  if(current&&!current())return false;
  ol.innerHTML="";
  list.forEach((d,i)=>{const li=document.createElement("li");const rk=document.createElement("span");rk.className="rk";rk.textContent=i+1;const dot=document.createElement("i");dot.className="dot";dot.style.background=d.paint;const n=document.createElement("span");n.className="nm";n.textContent=(ps[d.id]&&ps[d.id].name)||"Someone";li.append(rk,dot,n);if(myId&&d.id===myId){const y=document.createElement("span");y.className="you";y.textContent="you";li.append(y)}const t=document.createElement("span");t.className="tm";t.textContent=fmt(d.t);li.append(t);ol.appendChild(li)});
}
let boardSeq=0;
async function renderBoard(){
  const ol=$("board"),note=$("boardNote");
  if(WKIND!=="floor"){$("boardH").textContent="Fastest coffee runs";ol.innerHTML="";note.textContent="Open a floor to see its coffee-run times.";return}
  $("boardH").textContent="Fastest coffee runs · "+floorShort(WKEY)+avSuffix();
  if(!db){ol.innerHTML="";note.textContent="Times aren't saved in this view, but you can still race the clock.";return}
  const seq=++boardSeq,key=boardKey(WKEY+":coffee"),list=boardFor(key,10);if(await fillBoard(ol,list,()=>seq===boardSeq)===false||seq!==boardSeq)return;
  if(!lbLoaded){note.textContent=lbErr?"The leaderboard is unavailable right now.":lbTimedOut?"Can't reach the leaderboard yet.":"Loading times…";return}
  const mine=bestOf(key);
  const denied=postDenied||(db&&!myId);
  note.textContent=(lbTimedOut&&!lbFresh?"Times may be out of date. ":"")+(list.length?(mine!=null?"Your best here: "+fmt(mine):denied?"Posting a time needs Contributor access to this page.":"Press Coffee run while driving to set a time."):(denied?"No times yet. Posting a time needs Contributor access to this page.":"No times on this floor yet. Press Coffee run while driving to set the first."));
}
let saving=false;
function showResult(key,t,title,again,againLabel){
  const prev=bestOf(key),isBest=prev==null||t<prev;if(isBest)myRaces[key]=t;
  $("resK").textContent=title;$("resT").textContent=fmt(t);
  $("resM").textContent=isBest?(prev==null?"Your first time here.":"New personal best, "+(prev-t).toFixed(2)+"s faster."):"Your best is "+fmt(prev)+".";
  $("again").textContent=againLabel||"Go again";$("again").onclick=()=>{closeResult();again&&again()};
  // the top five with the time you just set (the board's snapshot doesn't have it yet)
  const top=boardFor(key,1000).filter(d=>d.id!==myId),b=bestOf(key);if(db&&myId&&b!=null&&!postDenied)top.push({id:myId,t:b,paint});top.sort((x,y)=>x.t-y.t);fillBoard($("resBoard"),top.slice(0,5));
  $("result").hidden=false;$("again").focus();
  if(isBest)saveTime(key,t);
}
function closeResult(){$("result").hidden=true}
$("resClose").onclick=()=>{closeResult();cv.focus&&cv.focus()};
async function saveTime(key,t){
  const note=$("resM");
  if(!db||!myId){note.textContent+=" Times can't be saved in this view.";return}
  if(saving)return;saving=true;
  try{
    // read our own doc first; never fall through to a full overwrite on a failed read (it would erase our other best times)
    const ref=db.doc("races/"+myId);let cur_=null;
    try{cur_=await ref.get()}catch(_){await sleep(400+Math.random()*400);cur_=await ref.get()}
    const v=cur_.exists?cur_.data():null,old=v&&v.t&&v.t[key];
    if(validT(old)&&old<=t){myRaces[key]=old;note.textContent="Your best is "+fmt(old)+".";return}
    const tt=Math.round(t*1000)/1000;
    if(v)await ref.update({t:{[key]:tt},paint,at:Date.now()});
    else{const all={};for(const k in myRaces)if(validT(myRaces[k])&&k.length<140)all[k]=Math.round(myRaces[k]*1000)/1000;all[key]=tt;await ref.set({t:all,paint,at:Date.now()})}
    note.textContent+=" Saved to the leaderboard.";
  }catch(e){if(e&&e.code==="invalid_argument"){postDenied=true;renderBoard()}note.textContent+=e&&e.code==="invalid_argument"?" Posting a time needs Contributor access to this page.":e&&e.code==="quota_exceeded"?" The leaderboard is full.":" Couldn't save your time. Try again later."}
  finally{saving=false}
}
function startBoard(){
  if(!db){renderBoard();return}
  const tm=setTimeout(()=>{lbTimedOut=true;renderBoard()},10000);
  try{
    db.collection("races").limit(1000).onSnapshot(s=>{if(!s.metadata.fromCache){lbFresh=true;clearTimeout(tm)}lbLoaded=true;raceDocs=s.docs;renderBoard()},()=>{clearTimeout(tm);lbLoaded=false;lbErr=true;renderBoard()});
    if(myId)db.doc("races/"+myId).onSnapshot(d=>{const v=d.exists?d.data():null;if(v&&v.t&&typeof v.t==="object")for(const k in v.t){if(validT(v.t[k])&&(myRaces[k]==null||v.t[k]<myRaces[k]))myRaces[k]=v.t[k]}renderBoard()},()=>{});
  }catch(_){clearTimeout(tm);lbErr=true;renderBoard()}
}

/* ---------- multiplayer: presence (who's where), names, race invites ---------- */
const capUse=n=>{try{return(window.claude&&typeof window.claude.use==="function")?Promise.resolve(window.claude.use(n)).catch(()=>null):Promise.resolve(null)}catch(_){return Promise.resolve(null)}};
let roomSettled=false,user=null,db=null,room=null,assets=null,downloads=null,myId=null,myName="",canSetup=false,presT=0,lastPres="";
const remotes=new Map();let joinable=null;
function num(v,a,b){return typeof v==="number"&&isFinite(v)?clamp(v,a,b):null}
const WKEY_RE=/^(campus|[A-Za-z0-9]{1,8}-\d{1,2})$/;
function syncPeers(peers){
  const seen=new Set(),now=performance.now();let rn=false,rs=false; // rn: someone came, went or signed in (look up names); rs: a roster line changed
  for(const p of peers){
    if(p.sameTab||p.kind!=="viewer")continue;seen.add(p.peer);
    let r=remotes.get(p.peer);
    if(!r){r={peer:p.peer,uid:null,car:newCar(0,0,0,"#9AA0A6"),paint:"#9AA0A6",name:"",m:"o",w:"",has:false,tx:0,tz:0,ty:0,th:0,tp:0,tr:0,vx:0,vz:0,t:0,pres:null,tag:null,isMe:p.isMe,rc:null};remotes.set(p.peer,r);rn=true}
    if(r.pres===p.presence)continue;r.pres=p.presence;const pr=p.presence||{};
    const uid=p.by||(typeof pr.u==="string"&&pr.u.length<200?pr.u:null);if(uid!==r.uid){r.uid=uid;rn=true}
    const av=pr.av==="dog"||pr.av==="cat"?pr.av:"car";if(av!==r.car.kind){r.car.kind=av;dropVis(r.car.vis);r.car.vis=null}
    const md=pr.m==="d"?"d":"o";if(md!==r.m){r.m=md;rs=true} // (an older view still sending "w" shows as looking)
    const w=typeof pr.w==="string"&&WKEY_RE.test(pr.w)?pr.w:"";
    if(w!==r.w){r.w=w;r.has=false;rs=true;if(r.car.vis){dropVis(r.car.vis);r.car.vis=null}}
    const c=HEX.test(pr.c)?pr.c:"#9AA0A6";if(c!==r.paint){r.paint=c;r.car.paint=c;rs=true;dropVis(r.car.vis);r.car.vis=null;disposeSprite(r.tag);r.tag=null}
    const x=num(pr.x,-400,400),z=num(pr.z,-400,400),h=num(pr.h,-1e5,1e5);
    if(x!=null&&z!=null&&h!=null){
      if(r.has){const dtm=Math.max(.04,(now-r.t)/1000);r.vx=lerp(r.vx,clamp((x-r.tx)/dtm,-15,15),.5);r.vz=lerp(r.vz,clamp((z-r.tz)/dtm,-15,15),.5)}else{r.car.x=x;r.car.z=z;r.car.h=h}
      r.tx=x;r.tz=z;r.ty=num(pr.y,0,6)||0;r.th=h;r.t=now;r.has=true;r.tp=num(pr.p,-1.5,1.5)||0;r.tr=num(pr.r,-1.5,1.5)||0;
      r.car.air=pr.a===1;r.car.vF=num(pr.s,-20,20)||0;r.car.steer=num(pr.st,-1,1)||0;r.car.boosting=pr.b===1;r.car.drift=pr.d===1;r.car.driftDir=Math.sign(r.car.steer)||1;r.car.driftTier=r.car.drift?num(pr.dc,0,2)||0:0;r.car.driftT=r.car.driftTier===2?1.2:r.car.driftTier?.8:0;
    }
    if(r.m!=="d"){r.vx=r.vz=0}
    const rc=pr.rc&&typeof pr.rc==="object"&&typeof pr.rc.k==="string"&&pr.rc.k.length<140&&num(pr.rc.t0,0,1e15)!=null?{k:pr.rc.k,t0:pr.rc.t0,n:typeof pr.rc.n==="string"?pr.rc.n.slice(0,60):"a race"}:null;
    if(rc&&(!r.rc||r.rc.t0!==rc.t0)&&r.w===WKEY&&mode==="drive"&&!race&&!run&&Date.now()-rc.t0<2600&&rc.t0<Date.now()+1500){joinable={r,rc,until:performance.now()+3000};toast(`${r.name||"A coworker"} is racing to ${rc.n} · ${document.body.classList.contains("touch")?"tap Join race":"press Y to join"}`)}
    if(!!rc!==!!r.rc)rs=true;r.rc=rc;
    // presence is untrusted: at most one remote horn per 200 ms, and none queued up while hidden or in the editor
    const hk=typeof pr.hk==="number"?pr.hk:0;if(r.hk!==undefined&&hk>r.hk&&r.has&&r.w===WKEY&&!edOpen&&!document.hidden&&now-(r.hkAt||0)>200){r.hkAt=now;const d=earDist(_P.set(r.car.x,r.car.y,r.car.z));const h=HONK[r.car.kind]||HONK.car;SFX[h[0]](clamp(1-d/30,.12,1));pop(r.car.x,r.car.y+.5,r.car.z,h[1],r.paint)}r.hk=hk;
    // their skills: a turbo, a woof (which also scatters the chairs here), a double jump
    const sx=typeof pr.sx==="number"?pr.sx:0,ev=pr.sk;
    if(r.sx!==undefined&&sx>r.sx&&r.has&&r.w===WKEY&&r.m==="d"&&!edOpen&&!document.hidden&&r.car.vis){const d=earDist(_P.set(r.car.x,r.car.y,r.car.z)),vol=clamp(1-d/30,0,1),kd=r.car.kind;
      if(vol>.04){
        if((ev==="t1"||ev==="t2")&&kd==="car"&&now-(r.fxAt||0)>300){r.fxAt=now;skillFx(r.car,"turbo",vol,ev==="t2"?2:1)}
        else if(ev==="j"&&kd==="cat"&&now-(r.fxAt||0)>300){r.fxAt=now;skillFx(r.car,"jump2",vol)}
        else if(ev==="w"&&kd==="dog"&&now-(r.woofAt||0)>1200){r.woofAt=now;skillFx(r.car,"woof",vol);if(!run&&!race)woofAt(r.car.x,r.car.z,r.car)}
      }}
    r.sx=sx;
  }
  for(const [k,r] of remotes)if(!seen.has(k)){removeRemote(r);remotes.delete(k);rn=true}
  if(rn)resolveNames();else if(rs)renderRoster(); // (presence comes up to once a frame: no rebuild when only positions moved)
}
function joinRace(){
  if(!joinable||performance.now()>joinable.until||mode!=="drive"){toast("No race to join right now.");return}
  const{rc}=joinable;joinable=null;const [w,id]=rc.k.split(">");const dest=buildIndex().find(x=>x.w===w&&x.id===id);
  if(!dest){toast("Couldn't find that race's finish line.");return}
  if(Date.now()-rc.t0>2900){toast("Too late to join that one.");return}
  startRace(dest,rc.t0);
}
function removeRemote(r){dropVis(r.car.vis);r.car.vis=null;disposeSprite(r.tag);r.tag=null}
let nameBusy=false,namePending=false,nameTries=0;
async function resolveNames(){
  if(!user){renderRoster();return}if(nameBusy){namePending=true;return}nameBusy=true;namePending=false;
  try{
    const ids=[...new Set([...remotes.values()].map(r=>r.uid).filter(Boolean).concat(myId?[myId]:[]))];
    if(ids.length){const ps=await user.profiles(ids);nameTries=0;for(const r of remotes.values()){const nm=(r.uid&&ps[r.uid]&&ps[r.uid].name)||"";if(nm!==r.name){r.name=nm;disposeSprite(r.tag);r.tag=null}}const mn=(myId&&ps[myId]&&ps[myId].name)||"";if(mn!==myName){myName=mn;disposeSprite(meTag);meTag=tagSprite(myName||"You",paint);tags.add(meTag);findMyDesk();renderStart()}}
  }catch(_){if(nameTries<3)setTimeout(resolveNames,3000*++nameTries)} // (a few tries: names now resolve only when someone joins or leaves)
  nameBusy=false;renderRoster();if(namePending)resolveNames();
}
function remoteFrame(dt,now){
  let drawn=0;
  for(const r of remotes.values()){
    // only people driving on this floor get a car; viewers in the overview stay in the roster only
    if(!r.has)continue;const c=r.car,here=r.w===WKEY&&r.m!=="o"&&drawn<16;if(here)drawn++;
    if(!here){if(c.vis)c.vis.g.visible=false;if(r.tag)r.tag.visible=false;continue}
    if(!c.vis&&root)c.vis=makeAvatar(c.kind,r.paint);if(c.vis)c.vis.g.visible=true;
    // run ahead of the last update by at most .3 s; a car that stopped sends no more, so ease back onto where it stopped
    const age=(now-r.t)/1000,lead=age<.3?age:Math.max(0,.6-age),px=r.tx+r.vx*lead,pz=r.tz+r.vz*lead;
    if(Math.hypot(px-c.x,pz-c.z)>4){c.x=px;c.z=pz}
    const k=1-Math.exp(-dt*10);c.x+=(px-c.x)*k;c.z+=(pz-c.z)*k;c.y+=(r.ty-c.y)*(1-Math.exp(-dt*16));c.h+=angDiff(c.h,r.th)*k;c.pitch+=(r.tp-c.pitch)*k;c.roll+=(r.tr-c.roll)*k;c.vx=r.vx;c.vz=r.vz;c.lat=0;
    syncCar(c,dt,true);
    if(!r.tag){r.tag=tagSprite(r.name||"Coworker",r.paint);tags.add(r.tag)}r.tag.visible=true;
    placeTag(r.tag,c.x,c.y+tagH(c.kind),c.z);
  }
}
function renderRoster(){
  const ul=$("roster");ul.innerHTML="";
  const add=(col,name,state,you)=>{const li=document.createElement("li");const d=document.createElement("i");d.className="dot";d.style.background=col;const n=document.createElement("span");n.className="nm";n.textContent=name;li.append(d,n);if(you){const y=document.createElement("span");y.className="you";y.textContent="you";li.append(y)}const s=document.createElement("span");s.className="st";s.textContent=state;li.append(s);ul.appendChild(li)};
  const st=(m,w,rc)=>(rc?"racing":m==="d"||m==="drive"?"driving":"looking")+(w?" · "+floorShort(w):"");
  add(paint,myName||"You",st(mode,WKEY,race),true);
  for(const r of remotes.values())add(r.paint,r.name||"Coworker",st(r.m,r.w,r.rc),r.isMe);
  $("rosterNote").textContent=room?(remotes.size||!roomSettled?"":"Just you so far. Share this page and coworkers' cars show up here live."):"Live driving with coworkers isn't available in this view.";
}
function sendPresence(){
  if(!room)return;
  const m=mode==="drive"?"d":"o",r2=v=>Math.round(v*100)/100;
  const o={v:2,m,w:WKEY,c:paint,x:r2(me.x),z:r2(me.z),y:r2(me.y),h:Math.round(me.h*1000)/1000,p:r2(me.pitch),r:r2(me.roll),s:Math.round(me.vF*10)/10,st:r2(me.steer),b:me.boosting||me.turboT>0?1:0,d:me.drift?1:0,hk:hornCount};
  // presence merges per field: send null (never omit) so a cleared value doesn't stick for everyone else
  o.dc=me.drift&&me.driftTier?(me.driftT>1.1?2:me.driftTier):null;if(me.sx){o.sx=me.sx;o.sl=me.sl;o.sk=me.skEv}
  if(myId)o.u=myId;
  o.rc=race?{k:race.key,t0:race.t0,n:race.dest.name.slice(0,60)}:null;
  o.av=me.kind!=="car"?me.kind:null;o.a=me.air?1:null;
  const key=JSON.stringify(o);if(key===lastPres)return;lastPres=key;
  room.presence(o).catch(()=>{});
}

/* ---------- campus data: sample campus, the page's database, merging ---------- */
let dbCampus,dbFloors={},dbRosters={},dbXY={},seen={c:false,f:false,r:false};
const SAFE_ID=/^[A-Za-z0-9]{1,8}$/;
function validCampus(v){
  if(!v||!Array.isArray(v.buildings)||!v.buildings.length)return null;
  const bs=[];for(const b of v.buildings.slice(0,6)){if(!b||!SAFE_ID.test(b.id)||bs.some(x=>x.id===b.id))continue;const n=x=>typeof x==="number"&&isFinite(x);
    bs.push({id:b.id,name:String(b.name||b.id).slice(0,40),short:String(b.short||b.id).slice(0,12),floors:clamp(Math.round(n(b.floors)?b.floors:4),1,12),x:n(b.x)?clamp(b.x,-500,500):0,z:n(b.z)?clamp(b.z,-500,500):0,w:n(b.w)?clamp(b.w,12,300):70,d:n(b.d)?clamp(b.d,12,300):44})}
  if(!bs.length)return null;
  const teams={};if(v.teams&&typeof v.teams==="object")Object.keys(v.teams).slice(0,400).forEach(k=>{const t=v.teams[k];if(!t||typeof k!=="string"||k.length>60)return;teams[k]={color:HEX.test(t.color)?t.color:CAMPUS.teamColor(k,0),arr:LAYOUT.ARR.includes(t.arr)?t.arr:CAMPUS.defaultArr(k)}});
  return{v:1,name:String(v.name||"Campus").slice(0,60),demo:v.demo!==false,buildings:bs,teams,src:typeof v.src==="string"?v.src.slice(0,120):"",at:typeof v.at==="number"?v.at:0};
}
function validSpec(v,id){if(!v||typeof v!=="object"||!CAMPUS.parseKey(id))return null;const p=CAMPUS.parseKey(id);return Object.assign({},v,{key:id,b:p.b,f:p.f})}
function validRoster(v){if(!v||!Array.isArray(v.rows))return null;return v.rows.slice(0,5000).filter(r=>Array.isArray(r)&&typeof r[1]==="string"&&r[1].trim()).map(r=>({desk:String(r[0]||"").slice(0,24),name:String(r[1]).slice(0,80),team:String(r[2]||"").slice(0,60),title:String(r[3]||"").slice(0,80)}))}
// returns null when nothing changed, else {changed:Set of floor keys, all, campus} describing what to rebuild
function mergeData(first){
  const campus=dbCampus||DEMO.campus,real=!!(dbCampus&&dbCampus.demo===false);
  const floors={},rosters={};
  const teams=Object.assign({},DEMO.campus.teams,campus.teams||{});
  const next={campus:Object.assign({},campus,{teams}),floors,rosters,demo:!real};
  const prev=DATA;DATA=next;
  for(const b of campus.buildings)for(let f=1;f<=b.floors;f++){
    const k=CAMPUS.key(b.id,f),demoF=DEMO.floors[k]&&DEMO.floors[k].b===b.id?DEMO.floors[k]:null,dbF=dbFloors[k];
    // sample mode shows the sample people: floors the owner drew by hand stay, layouts generated from a real headcount don't
    floors[k]=real?(dbF||demoF):((dbF&&!dbF.auto)?dbF:demoF);
    rosters[k]=real?(dbRosters[k]||[]):(dbF&&!dbF.auto?CAMPUS.sampleSeat(dbF,DEMO.rosters[k]||[],teams):(DEMO.rosters[k]||[]));
  }
  for(const b of campus.buildings)for(let f=1;f<=b.floors;f++){const k=CAMPUS.key(b.id,f);if(!floors[k])floors[k]=blankSpec(b,f)}
  if(first||!prev){invalidate();return{all:true,changed:new Set(Object.keys(floors)),campus:true}}
  const sig=o=>JSON.stringify(o);
  const teamsChanged=sig(prev.campus.teams)!==sig(next.campus.teams)||sig(prev.campus.buildings)!==sig(next.campus.buildings);
  const campusChanged=teamsChanged||prev.demo!==next.demo||prev.campus.name!==next.campus.name;
  const changed=new Set();
  for(const k of new Set([...Object.keys(prev.floors),...Object.keys(floors)]))if(teamsChanged||sig(prev.floors[k])!==sig(floors[k])||sig(prev.rosters[k])!==sig(rosters[k]))changed.add(k);
  if(!changed.size&&!campusChanged)return null;
  if(teamsChanged)invalidate();else invalidate([...changed]);
  return{all:teamsChanged,changed,campus:campusChanged||[...changed].some(k=>/-1$/.test(k))};
}
let mergeT=0,applying=false;
function scheduleMerge(){clearTimeout(mergeT);mergeT=setTimeout(()=>{if(edOpen||applying){scheduleMerge();return}const ch=mergeData();if(ch)applyChange(ch);else if(seen.c)bootLate=false},250)}
// rebuild the viewer's world only if what they're standing in changed; otherwise just refresh lists and cards
function applyChange(ch){
  if(bootLate&&seen.c){bootLate=false;refreshWorld(true);if(route){const d=freshDest(route.to);if(d)routeTo(d,true);else{const n=route.to.name;clearRoute();toast(n+" isn't on the map any more.")}}return} // the page's campus arrived after the 4 s fallback
  const here=WKEY==="campus"?ch.campus:(ch.all||ch.changed.has(WKEY)||!floorKeys().includes(WKEY));
  if(here){refreshWorld();return}
  peopleIdx=null;recomputeLooks();findMyDesk();if(route){const d=freshDest(route.to);if(d)routeTo(d,true);else{const n=route.to.name;clearRoute();toast(n+" isn't on the map any more.")}}updateBrand();renderStart();if(!$("setup").hidden)renderSetup();mapRefresh();
}
function refreshWorld(boot){
  const keys=floorKeys();
  if(boot){ // the page's own seating just replaced the sample floor the game opened on: open the saved floor (if it exists) afresh
    const k=bootKey&&(bootKey==="campus"||keys.includes(bootKey))?bootKey:WKEY==="campus"||keys.includes(WKEY)?WKEY:(keys[0]||"campus");
    enterWorld(k);if(mode==="drive")introDrive();else poseFor(mode,camPos,camLook);
    peopleIdx=null;recomputeLooks();findMyDesk();renderStart();if(!$("setup").hidden)renderSetup();mapRefresh();return;
  }
  // keep the viewer where they are (and moving) if their floor still exists
  const key=WKEY==="campus"||keys.includes(WKEY)?WKEY:"campus";
  const p={x:me.x,z:me.z,a:me.h},m=mode,hadRun=!!run,vel={vx:me.vx,vz:me.vz,vF:me.vF,boost:me.boost};
  enterWorld(key,mode==="overview"?null:p);
  if(m!=="overview"&&mode===m){spawnNear(p.x,p.z,p.a);if(Math.hypot(me.x-p.x,me.z-p.z)<.3)Object.assign(me,vel)}
  if(hadRun)toast("This floor was just updated, so the coffee run stopped.");else if(m!=="overview")toast("This floor was just updated.");
  peopleIdx=null;if(route){const d=freshDest(route.to);if(d)routeTo(d,true);else{const n=route.to.name;clearRoute();toast(n+" isn't on the map any more.")}}recomputeLooks();findMyDesk();renderStart();if(!$("setup").hidden)renderSetup();mapRefresh();
}
// fresh = the listener has delivered a snapshot confirmed by the store (not a cached copy). Setup writes wait for all three.
const fresh={c:false,f:false,r:false};
let dataErr=false; // a listener failed for good: Set up says so instead of waiting
const dataReady=()=>!db||(fresh.c&&fresh.f&&fresh.r);
function watchData(){
  if(!db){dataSettled=true;findMyDesk();return}
  const done=()=>{if(seen.c&&seen.f&&seen.r&&!dataSettled){dataSettled=true;const ch=mergeData();if(ch)refreshWorld(true);else{findMyDesk();renderStart()}hideLoading(introAtLift)}};
  const onErr=()=>{dataErr=true;seen.c=seen.f=seen.r=true;bootLate=false;done();if(!$("setup").hidden)renderSetup()};
  const mark=(k,s)=>{seen[k]=true;if(s&&s.metadata&&!s.metadata.fromCache){const was=dataReady();fresh[k]=true;if(!was&&dataReady()&&!$("setup").hidden)renderSetup()}};
  try{
    db.doc("campus/main").onSnapshot(d=>{dbCampus=d.exists?validCampus(d.data()):null;mark("c",d);dataSettled?scheduleMerge():done()},onErr);
    db.collection("floors").limit(200).onSnapshot(s=>{const o={};s.docs.forEach(d=>{const v=validSpec(d.data(),d.id);if(v)o[d.id]=v});dbFloors=o;mark("f",s);dataSettled?scheduleMerge():done()},onErr);
    db.collection("roster").limit(200).onSnapshot(s=>{const o={};s.docs.forEach(d=>{const v=validRoster(d.data());if(v)o[d.id]=v});dbRosters=o;mark("r",s);dataSettled?scheduleMerge():done()},onErr);
    db.collection("deskxy").limit(200).onSnapshot(s=>{const o={};s.docs.forEach(d=>{const v=d.data();if(v&&Array.isArray(v.rows))o[d.id]=v.rows.slice(0,5000)});dbXY=o},()=>{});
  }catch(_){onErr()}
  setTimeout(()=>{if(!dataSettled){dataSettled=true;if(!seen.c)bootLate=true;const ch=mergeData();if(ch)refreshWorld(true);hideLoading(introAtLift)}},4000);
}
let dataSettled=false,bootLate=false; // bootLate: the 4 s fallback ran before the campus doc, so its arrival restores the saved floor
// The loading cover (shell.html starts with it on, so the first world opens behind it like goWorld's fade): it lifts once the
// world's baked light is on and compiled out of sight, or after 2.5 s without it (that world then stays realtime this visit).
let coverTok=0;
function showLoading(){coverTok++;const fd=$("fade"),ft=$("fadeT");ft.textContent="Loading the campus…";fd.dataset.on="1"}
const introAtLift=()=>{if(mode==="drive")introDrive()}; // the swoop onto your car, seen (it may have run behind the cover already)
function hideLoading(then){const tok=++coverTok,cov=mapOpen||pickOpen;Promise.race([cov?Promise.resolve():BAKE.ready(),sleep(2500)]).then(()=>sleep(160)).then(()=>{if(tok!==coverTok||trans||$("fade").dataset.on!=="1")return;if(!mapOpen&&!pickOpen)BAKE.reveal();$("fade").dataset.on="0";if(then)then()})} // (over the map, 3D isn't seen yet: no wait for its light, and closeMap reveals it) // (a floor change mid-wait lifts its own fade: nothing left to lift or swoop)

/* ---------- auto floor plans for imported people (keeps the floor's rooms, re-divides team areas by headcount) ---------- */
function autoFloor(base,roster,teams){
  const spec=JSON.parse(JSON.stringify(base));spec.auto=true;spec.ramps=null;
  // a floor with hand-placed desks keeps them (untagged: anyone whose desk id isn't found sits there); only its zones are re-teamed
  const hand=Array.isArray(base.desks)&&base.desks.length>0;spec.desks=hand?base.desks.map(d=>Object.assign({},d,{team:""})):[];
  const slots=(base.zones||[]).map(z=>({x:z.x,z:z.z,w:z.w,d:z.d,dir:z.dir}));
  if(!slots.length&&!hand)slots.push({x:0,z:0,w:Math.max(4,spec.w-4),d:Math.max(4,spec.d-4)});
  const counts=new Map();for(const p of roster){const t=p.team||"";counts.set(t,(counts.get(t)||0)+1)}
  const order=[...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
  const cap=(s,team)=>{try{const c=LAYOUT.capacity(Object.assign({},spec,{zones:[{id:"t",team,arr:null,x:s.x,z:s.z,w:s.w,d:s.d,dir:s.dir}],desks:[]}),teams);return(c.byZone&&c.byZone.t)||0}catch(_){return 0}};
  const sub=(s,hz,f0,f1)=>hz?{x:s.x-s.w/2+s.w*(f0+f1)/2,z:s.z,w:s.w*(f1-f0),d:s.d,dir:s.dir}:{x:s.x,z:s.z-s.d/2+s.d*(f0+f1)/2,w:s.w,d:s.d*(f1-f0),dir:s.dir};
  const zones=[],queue=slots.slice();let zi=0;
  for(const [team,n] of order){
    let need=n;
    while(need>0&&queue.length){
      const s=queue.shift(),c=cap(s,team);if(c<=0)continue;
      if(c<=need*1.25||Math.min(s.w,s.d)<7){zones.push(Object.assign({id:"z"+(++zi),team,arr:null},s));need-=c;continue}
      // split along the long side; never cut a strip thinner than 8 m (thin areas hold almost no desks)
      const hz=s.w>=s.d,len=hz?s.w:s.d,fmin=Math.min(1,8/len);let lo=fmin,hi=1,best=null;
      if(cap(sub(s,hz,0,fmin),team)>=need*1.1)best=fmin;
      else for(let it=0;it<7;it++){const f=(lo+hi)/2,a=sub(s,hz,0,f),ca=cap(a,team);if(ca>=need*1.1){best=f;hi=f}else lo=f}
      let f=best||1;if((1-f)*len<8)f=1;
      const a=sub(s,hz,0,f);zones.push(Object.assign({id:"z"+(++zi),team,arr:null},a));need-=cap(a,team);
      if(f<1){const rest=sub(s,hz,f,1);if(Math.min(rest.w,rest.d)>=6)queue.unshift(rest)}
    }
  }
  queue.forEach(s=>zones.push(Object.assign({id:"z"+(++zi),team:"",arr:null},s)));
  spec.zones=zones;spec.updatedAt=Date.now();return spec;
}

/* ---------- setup: people import, floors, teams, buildings (editors of the page only) ---------- */
let imp=null; // {file, parsed, map, alias, norm, diff}
const FIELDS=[["name","Full name"],["first","First name"],["last","Last name"],["team","Team / department"],["title","Job title"],["building","Building"],["floor","Floor"],["desk","Desk / seat ID"],["x","X (desk position)"],["y","Y (desk position)"],["rot","Rotation"]];
function el(tag,props,kids){const e=document.createElement(tag);if(props)for(const k in props){if(props[k]==null||props[k]===false)continue;if(k==="text")e.textContent=props[k];else if(k==="cls")e.className=props[k];else if(k.startsWith("on"))e[k]=props[k];else e.setAttribute(k,props[k])}(kids||[]).forEach(c=>c&&e.appendChild(typeof c==="string"?document.createTextNode(c):c));return e}
// unsaved edits in the Teams and Names sections survive re-renders (snapshots, imports, other saves)
const setupDraft={teams:{},names:{},campus:null};let setupOpener=null;
const INERT_IDS=["stage","bar","start","side","panel","mePop","mapwrap","status","speedo","look","help","elev","touch","result","funHud","mapScr","rv"];
function setInert(on){INERT_IDS.forEach(id=>{const e=$(id);if(e){if(on)e.setAttribute("inert","");else e.removeAttribute("inert")}})}
// (back from the floor editor, Set up reopens: keep the button that first opened it)
function openSetup(){setupOpener=setupOpener||document.activeElement;$("setup").hidden=false;setInert(true);renderSetup();const h=$("setupBox")&&$("setupBox").querySelector("h2");h&&h.focus()}
function closeSetup(){$("setup").hidden=true;imp=null;setupDraft.teams={};setupDraft.names={};setupDraft.campus=null;setInert(false);if(setupOpener&&setupOpener.focus&&document.contains(setupOpener))setupOpener.focus();setupOpener=null}
$("bSetup").onclick=$("bSetup2").onclick=openSetup;
// close on a click that both started and ended on the backdrop (not a drag out of the dialog)
let setupDownBg=false;
$("setup").addEventListener("pointerdown",e=>{setupDownBg=e.target===$("setup")});
$("setup").addEventListener("click",e=>{if(setupDownBg&&e.target===$("setup"))closeSetup();setupDownBg=false});
function renderSetup(){
  const host=$("setup"),ae=document.activeElement,fk=ae&&host.contains(ae)?ae.getAttribute("aria-label")||ae.textContent:null,st=host.scrollTop;
  host.innerHTML="";const box=el("section",{id:"setupBox",cls:"glass",role:"dialog","aria-modal":"true","aria-labelledby":"setupH"});host.appendChild(box);
  box.appendChild(el("div",{cls:"row",style:"justify-content:space-between"},[el("h2",{id:"setupH",tabindex:"-1",text:"Set up the campus"}),el("button",{cls:"tb",type:"button",text:"Close",onclick:closeSetup})]));
  if(!dataReady()){box.appendChild(el("p",{cls:"note",text:dataErr?"The saved campus data couldn't be loaded, so changes can't be saved right now. Reload the page to try again.":"Loading the saved campus data. You can make changes as soon as it has loaded."}));return}
  renderSetupBody(box);
  host.scrollTop=st;
  if(fk){const t=[...box.querySelectorAll("button,select,input,summary")].find(x=>(x.getAttribute("aria-label")||x.textContent)===fk);if(t)t.focus()}
}
function renderSetupBody(box){
  suggSection(box);
  box.appendChild(el("p",{cls:"note",text:db?"Load your people from a facilities export, draw each floor, and pick how each team sits. Changes show up for everyone who can open this page.":"Try-out mode: changes stay in this browser tab and disappear when you reload. Files you load here never leave your computer."}));
  // 1. people
  const s1=el("div",{cls:"sec"});box.appendChild(s1);
  s1.appendChild(el("h3",{text:"1. People and desks"}));
  s1.appendChild(el("p",{cls:"note",text:DATA.demo?"Right now the campus shows sample people. Export your seating list from your facilities or HR system as a CSV (one row per person: name, team, building, floor, desk) and drop it here. Only name, team, title and desk (plus the desk's X/Y position and rotation, if your file has them) are kept; building and floor say where each person sits. Every other column is ignored.":`Showing your seating${DATA.campus.src?" from "+DATA.campus.src:""}. Drop a newer export to update it; you'll see what changed before anything is saved.`}));
  const drop=el("div",{cls:"drop"});const fin=el("input",{type:"file",accept:".csv,text/csv,.txt,.tsv,.xlsx,.xls",class:"vh",id:"impFile"});
  drop.append(el("div",{text:"Drop a CSV here, or"}),el("div",{cls:"row"},[el("button",{cls:"tb",type:"button",text:"Choose file",onclick:()=>fin.click()}),el("button",{cls:"tb",type:"button",text:"Download template",onclick:()=>saveFile("seating-template.csv",IMPORT.template())}),el("button",{cls:"tb",type:"button",text:"Export current seating",onclick:exportSeating})]),fin);
  fin.onchange=()=>{if(fin.files[0])readImport(fin.files[0])};
  drop.addEventListener("dragover",e=>{e.preventDefault();drop.dataset.over="1"});drop.addEventListener("dragleave",()=>drop.dataset.over="0");drop.addEventListener("drop",e=>{e.preventDefault();drop.dataset.over="0";const f=e.dataTransfer.files&&e.dataTransfer.files[0];if(f)readImport(f)});
  s1.appendChild(drop);
  if(imp)s1.appendChild(importView());
  // 2. floors
  const s2=el("div",{cls:"sec"});box.appendChild(s2);
  s2.appendChild(el("h3",{text:"2. Floor plans"}));
  s2.appendChild(el("p",{cls:"note",text:"Open a floor to load its plan (PNG, JPG, PDF or CAD walls as DXF), trace rooms, place team areas, or place desks from your facilities coordinates. Floors you haven't drawn are laid out automatically from the people on them."}));
  const how=el("details",{cls:"how"},[el("summary",{text:"How to load a floor plan"}),el("ol",null,[
    el("li",{text:"Ask Facilities for each floor's plan as a PDF or PNG (an export from their CAD or space-planning tool). If they can share CAD, ask for a DXF too: its walls can be imported directly."}),
    el("li",{text:"Open the floor, choose Load floor plan, then Set scale: click two points whose real distance you know (a column-grid bay or a wall length) and type the distance in feet or meters. Use Match floor to plan so the floor is the same size."}),
    el("li",{text:"Trace what matters for driving and directions: rooms (conference rooms, labs, kitchen, restrooms), the elevators, and the front door on floor 1. Or use Import CAD walls."}),
    el("li",{text:"Draw a team area over each neighborhood and pick how that team sits (open benches, cubicles, offices, lab benches or hot desks). Desks fill in automatically."}),
    el("li",{text:"If your seating export has desk X and Y coordinates, use Place desks from your facilities file: click where two of those desks are on the plan and every other desk lines up."})])]);
  s2.appendChild(how);
  const grid=el("div",{cls:"fgrid"});s2.appendChild(grid);
  for(const k of floorKeys()){const m=modelFor(k),sp=DATA.floors[k]||{},st=(m&&m.stats)||{};
    const card=el("div",{cls:"fcard"},[el("b",{text:floorName(k)}),el("span",{text:`${nf(st.occupied||0)} people · ${nf(st.desks||0)} desks`}),el("span",{text:(sp.plan?"Plan image ✓":"No plan image")+" · "+(sp.auto?"auto layout":dbFloors[k]&&DATA.floors[k]===dbFloors[k]?"drawn":"sample layout")}),st.unplaced?el("span",{text:`${st.unplaced} without a desk`,style:"color:var(--warn)"}):null,el("button",{cls:"tb",type:"button",text:"Edit floor",onclick:()=>openEditor(k)})]);
    grid.appendChild(card)}
  // 3. teams
  const s3=el("div",{cls:"sec"});box.appendChild(s3);
  s3.appendChild(el("h3",{text:"3. Teams and how they sit"}));
  const counts=new Map();for(const k of floorKeys())for(const p of DATA.rosters[k]||[])counts.set(p.team,(counts.get(p.team)||0)+1);
  const tnames=[...counts.keys()].filter(Boolean).sort((a,b)=>counts.get(b)-counts.get(a));
  const draft={};tnames.forEach(t=>draft[t]=Object.assign({color:teamColorOf(t),arr:teamArrOf(t)},setupDraft.teams[t]||{}));
  const tw=el("div",{cls:"tscroll"}),tb=el("table",{cls:"tbl"});tw.appendChild(tb);
  tb.appendChild(el("thead",null,[el("tr",null,[el("th",{text:"Team"}),el("th",{text:"People"}),el("th",{text:"Color"}),el("th",{text:"Seating"})])]));
  const tbody=el("tbody");tb.appendChild(tbody);
  tnames.forEach(t=>{const sel=el("select",{"aria-label":"Seating for "+t});LAYOUT.ARR.forEach(a=>{const o=el("option",{value:a,text:CAMPUS.ARR_NAMES[a]||a});if(a===draft[t].arr)o.selected=true;sel.appendChild(o)});sel.onchange=()=>{draft[t].arr=sel.value;setupDraft.teams[t]=Object.assign({},draft[t])};
    const col=el("input",{type:"color",value:draft[t].color,"aria-label":"Color for "+t});col.oninput=()=>{draft[t].color=col.value;setupDraft.teams[t]=Object.assign({},draft[t])};
    tbody.appendChild(el("tr",null,[el("td",{text:t}),el("td",{text:String(counts.get(t))}),el("td",null,[col]),el("td",null,[sel])]))});
  s3.appendChild(tw);
  s3.appendChild(el("div",{cls:"row"},[el("button",{cls:"primary",type:"button",text:"Save teams",onclick:async()=>{const teams=Object.assign({},(dbCampus&&dbCampus.teams)||{},draft);try{await saveCampus({teams});setupDraft.teams={};toast("Teams saved")}catch(_){}}})]));
  // 4. buildings
  const s4=el("div",{cls:"sec"});box.appendChild(s4);
  s4.appendChild(el("h3",{text:"4. Campus and buildings"}));
  const cn=el("input",{type:"text",cls:"fld",value:setupDraft.campus!=null?setupDraft.campus:(DATA.campus.name||""),"aria-label":"Campus name",maxlength:"60"});cn.oninput=()=>setupDraft.campus=cn.value;
  s4.appendChild(el("label",{cls:"row"},[el("span",{cls:"lbl",text:"Campus name"}),cn]));
  const bIn=DATA.campus.buildings.map(b=>{const i=el("input",{type:"text",cls:"fld",value:setupDraft.names[b.id]!=null?setupDraft.names[b.id]:b.name,"aria-label":"Name of "+b.id,maxlength:"40"});i.oninput=()=>setupDraft.names[b.id]=i.value;s4.appendChild(el("label",{cls:"row"},[el("span",{cls:"lbl",text:b.id}),i]));return[b,i]});
  s4.appendChild(el("div",{cls:"row"},[el("button",{cls:"primary",type:"button",text:"Save names",onclick:async()=>{const bs=DATA.campus.buildings.map(b=>{const p=bIn.find(x=>x[0].id===b.id);return Object.assign({},b,{name:((p?p[1].value:"").trim()||b.name).slice(0,40)})});try{await saveCampus({name:(cn.value.trim()||"Campus").slice(0,60),buildings:bs});setupDraft.names={};setupDraft.campus=null;toast("Names saved")}catch(_){}}})]));
  if(!DATA.demo)s4.appendChild(el("p",{cls:"note"},["Want the sample people back? ",el("button",{cls:"lnk",type:"button",text:"Show sample people",onclick:()=>confirmDlg("Show the sample people to everyone instead of your seating? Your seating stays saved, and you can switch back here.","Show sample people",async()=>{try{await saveCampus({demo:true});toast("Showing sample people")}catch(_){}})})]));
  else if(Object.keys(dbRosters).some(k=>(dbRosters[k]||[]).length))s4.appendChild(el("p",{cls:"note"},["Your saved seating is hidden right now. ",el("button",{cls:"lnk",type:"button",text:"Show my seating again",onclick:async()=>{try{await saveCampus({demo:false});toast("Showing your seating")}catch(_){}}})]));
  if(db)renderClaimsSec(box);
}
function confirmDlg(msg,ok,fn){const back=document.activeElement,done=()=>{d.remove();if(back&&back.focus&&document.contains(back)&&!back.closest("[hidden]"))back.focus()};const d=el("section",{cls:"dlg glass",id:"dlg",role:"alertdialog","aria-modal":"true","aria-labelledby":"dlgMsg"},[el("p",{id:"dlgMsg",text:msg}),el("div",{cls:"row"},[el("button",{cls:"primary",type:"button",text:ok,onclick:()=>{done();fn()}}),el("button",{cls:"tb",type:"button",text:"Cancel",onclick:done})])]);document.body.appendChild(d);d.querySelector("button").focus();d.addEventListener("keydown",e=>{if(e.key==="Escape"){e.stopPropagation();done()}})}
async function saveFile(name,text){
  if(!downloads)downloads=await capUse("downloads");
  if(downloads){try{await downloads.save({filename:name,data:text});return}catch(e){if(e&&e.code==="declined")return}}
  try{const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([text],{type:"text/csv"}));a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500)}catch(_){toast("Downloads aren't available here.")}
}
function exportSeating(){
  const rows=[["Building","Floor","Desk","Name","Team","Title"]];
  for(const k of floorKeys()){const m=modelFor(k),p=CAMPUS.parseKey(k),b=bldg(p.b);if(!m)continue;for(const pp of m.people||[]){const d=m.desks[pp.desk];rows.push([b.name,String(p.f),d?d.id:"",pp.name,pp.team||"",pp.title||""])}}
  saveFile("campus-seating.csv",IMPORT.toCSV(rows));
}
async function readImport(file){
  if(file.size>15e6){toast("That file is too big. Export just the seating columns.");return}
  // pass bytes, not text: the importer detects UTF-16 ("Unicode text") and Windows-1252 Excel exports
  const buf=await file.arrayBuffer().catch(()=>null);if(buf==null){toast("Couldn't read that file.");return}
  // a workbook (zip: .xlsx/.ods; OLE2: old .xls) would parse as binary noise: say what to do instead
  const mb=new Uint8Array(buf,0,Math.min(4,buf.byteLength));
  if((mb[0]===0x50&&mb[1]===0x4B&&mb[2]===0x03&&mb[3]===0x04)||(mb[0]===0xD0&&mb[1]===0xCF&&mb[2]===0x11&&mb[3]===0xE0)){imp={file:file.name,error:"That's a spreadsheet workbook (like Excel's .xlsx), not a CSV. Save it as CSV first (in Excel: File > Save As > CSV UTF-8), then load the .csv here."};renderSetup();return}
  let parsed;try{parsed=IMPORT.parseCSV(buf)}catch(e){parsed=null}
  if(!parsed||!parsed.header||!parsed.rows||!parsed.rows.length){imp={file:file.name,error:"That file doesn't look like a CSV with a header row and people in it."};renderSetup();return}
  const mc=IMPORT.mapColumns(parsed.header);imp={file:file.name,parsed,map:Object.assign({},mc.map),ignored:mc.ignored||[],alias:{}};runNormalize();renderSetup();
}
function runNormalize(){
  try{imp.norm=IMPORT.normalize(imp.parsed,imp.map,DATA.campus,imp.alias)}catch(e){console.error(e);imp.norm=null;imp.error="Couldn't read the people in that file."}
  if(imp.norm){const nr={};for(const k in imp.norm.floors)nr[k]=imp.norm.floors[k].filter(r=>!r.vacant);try{imp.diff=IMPORT.diff(dbRosters,nr)}catch(_){imp.diff=null}}
}
function importView(){
  const v=el("div",{cls:"sec"});
  if(imp.error){v.appendChild(el("p",{cls:"prob",text:imp.error}));return v}
  v.appendChild(el("h3",{text:"Reading "+imp.file}));
  // column mapping
  const tw=el("div",{cls:"tscroll"}),tb=el("table",{cls:"tbl"});tw.appendChild(tb);
  tb.appendChild(el("thead",null,[el("tr",null,[el("th",{text:"We need"}),el("th",{text:"Column in your file"})])]));
  const tbody=el("tbody");tb.appendChild(tbody);
  FIELDS.forEach(([f,label])=>{const sel=el("select",{"aria-label":label});sel.appendChild(el("option",{value:"-1",text:"— not in file —"}));imp.parsed.header.forEach((h,i)=>{const o=el("option",{value:String(i),text:String(h||"Column "+(i+1)).slice(0,40)});if(imp.map[f]===i)o.selected=true;sel.appendChild(o)});sel.onchange=()=>{imp.map[f]=+sel.value;runNormalize();renderSetup()};tbody.appendChild(el("tr",null,[el("td",{text:label}),el("td",null,[sel])]))});
  v.appendChild(tw);
  if(imp.ignored&&imp.ignored.length)v.appendChild(el("p",{cls:"note",text:"Ignored, not stored: "+imp.ignored.slice(0,12).join(", ")+(imp.ignored.length>12?` and ${imp.ignored.length-12} more`:"")}));
  const n=imp.norm;if(!n){v.appendChild(el("p",{cls:"prob",text:"Pick at least the name column."}));return v}
  // buildings
  const raws=Object.keys(n.buildings||{});
  if(raws.length){v.appendChild(el("div",{cls:"lbl",text:"Buildings in your file"}));
    raws.slice(0,20).forEach(raw=>{const sel=el("select",{"aria-label":"Building for "+raw});sel.appendChild(el("option",{value:"",text:"— skip these rows —"}));DATA.campus.buildings.forEach(b=>{const o=el("option",{value:b.id,text:b.name});if(n.buildings[raw]===b.id)o.selected=true;sel.appendChild(o)});sel.onchange=()=>{imp.alias[raw]=sel.value||null;runNormalize();renderSetup()};v.appendChild(el("label",{cls:"row"},[el("span",{text:raw||"(blank)",style:"min-width:120px;font-weight:700"}),sel]))})}
  // summary
  let people=0,floorsN=0,withXY=0;for(const k in n.floors){const rows=n.floors[k];const p=rows.filter(r=>!r.vacant).length;if(p)floorsN++;people+=p;withXY+=rows.filter(r=>isFinite(r.x)&&isFinite(r.y)).length}
  const d=imp.diff||{added:[],removed:[],moved:[]};
  v.appendChild(el("div",{cls:"stats"},[["People",nf(people)],["Floors",String(floorsN)],["New",nf(d.added.length)],["Moved",nf(d.moved.length)],["Leaving",nf(d.removed.length)]].map(([a,b])=>el("div",null,[el("b",{cls:"stat",text:b}),el("span",{text:a})]))));
  if(withXY)v.appendChild(el("p",{cls:"note",text:`${nf(withXY)} rows have desk coordinates. After applying, open a floor and use “Place desks from your facilities file” to put desks exactly where they are.`}));
  if(n.problems&&n.problems.length){v.appendChild(el("div",{cls:"lbl",text:`${n.problems.length} rows need a look`}));const ul=el("ul",{cls:"prob"});n.problems.slice(0,25).forEach(p=>ul.appendChild(el("li",{text:`Row ${p.row}: ${p.msg}`})));if(n.problems.length>25)ul.appendChild(el("li",{text:`…and ${n.problems.length-25} more`}));v.appendChild(ul)}
  const ok=people>0;
  v.appendChild(el("div",{cls:"row"},[el("button",{cls:"primary",type:"button",text:applying?"Saving…":ok?`Apply to the campus`:"Nothing to apply",disabled:ok&&!applying?null:"true",onclick:()=>applyImport()}),el("button",{cls:"tb",type:"button",text:"Cancel",disabled:applying?"true":null,onclick:()=>{imp=null;renderSetup()}})]));
  return v;
}
async function applyImport(){
  // take the file name now: closing the dialog mid-save clears imp, and the save must still finish
  const n=imp&&imp.norm,file=imp&&imp.file;if(!n||applying)return;
  if(!dataReady()){toast("The saved campus data hasn't loaded yet. Try again in a moment.");return}
  applying=true;renderSetup();
  try{await applyImportNow(n,file)}finally{applying=false;if(!$("setup").hidden)renderSetup();scheduleMerge()}
}
async function applyImportNow(n,file){
  const rosters={},xy={},names=new Set();
  for(const k of floorKeys()){const rows=n.floors[k]||[];rosters[k]=rows.filter(r=>!r.vacant&&r.name).map(r=>({desk:r.desk||"",name:r.name,team:r.team||"",title:r.title||""}));
    const pts=rows.filter(r=>r.desk&&isFinite(r.x)&&isFinite(r.y)).map(r=>[String(r.desk).slice(0,24),+r.x,+r.y,isFinite(r.rot)?+r.rot:0]);if(pts.length)xy[k]=pts;
    rosters[k].forEach(p=>p.team&&names.add(p.team))}
  // keep the colors and seating already saved for the teams in the file (also while sample people are shown); give new teams
  // distinct palette colors
  const prev=(dbCampus&&dbCampus.teams)||{},teams={},used=new Set();
  for(const t of names)if(prev[t]){teams[t]=prev[t];used.add(prev[t].color)}
  let ci=1;for(const t of [...names].sort()){if(teams[t])continue;let c=CAMPUS.teamColor(t,ci);for(let g=0;g<40&&used.has(c);g++)c=CAMPUS.teamColor(t,++ci);ci++;used.add(c);teams[t]={color:c,arr:CAMPUS.defaultArr(t)}}
  // never overwrite a floor someone drew by hand: ask the store which floors are drawn right now
  let drawn;
  if(db){let fs=null;try{fs=await db.collection("floors").limit(200).get()}catch(_){}
    if(!fs||fs.metadata.fromCache){toast("Saved floors can't be reached right now. Try again in a moment.");return}
    drawn=new Set(fs.docs.filter(d=>{const v=d.data();return v&&!v.auto}).map(d=>d.id))}
  else drawn=new Set(Object.keys(dbFloors).filter(k=>!dbFloors[k].auto));
  const floors={};
  for(const k of floorKeys()){if(drawn.has(k))continue;const base=(DEMO.floors[k]&&DEMO.floors[k].b===CAMPUS.parseKey(k).b)?DEMO.floors[k]:DATA.floors[k];floors[k]=autoFloor(base,rosters[k],teams)}
  const src=String(file||"").slice(0,80)+" · "+new Date().toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"});
  try{
    if(db){
      // the campus doc (real seating on, the teams) goes last: viewers still on the sample people switch once the rest is in
      // place, and a write that fails on the way leaves them there
      for(const k of floorKeys())await db.doc("roster/"+k).set({v:1,rows:rosters[k].map(p=>[p.desk,p.name,p.team,p.title]),src,updatedAt:Date.now()});
      for(const k in floors)await db.doc("floors/"+k).set(floors[k]);
      for(const k in xy)await db.doc("deskxy/"+k).set({rows:xy[k],updatedAt:Date.now()});
      await saveCampus({teams,demo:false,src,at:Date.now()},true);
    }else{
      DATA.campus=Object.assign({},DATA.campus,{teams,demo:false,src});dbCampus=Object.assign({},DATA.campus);for(const k in rosters)dbRosters[k]=rosters[k];for(const k in floors)dbFloors[k]=floors[k];Object.assign(dbXY,xy);mergeData();refreshWorld();
    }
    if(imp&&imp.norm===n)imp=null;toast(`Seating loaded: ${nf(Object.values(rosters).reduce((a,r)=>a+r.length,0))} people`);
  }catch(e){toast(e&&e.code==="invalid_argument"?"Only editors of this page can change the seating.":e&&e.code==="quota_exceeded"?"The page's storage is full.":"Couldn't save the seating. Try again.")}
}
async function saveCampus(patch,quiet){
  if(db&&!dataReady()){const e=new Error("not loaded");if(!quiet)toast("The saved campus data hasn't loaded yet. Try again in a moment.");throw e}
  const next=Object.assign({},DATA.campus,patch);
  const doc={v:1,name:next.name,demo:next.demo!==false,buildings:next.buildings,teams:patch.teams||(dbCampus&&dbCampus.teams)||{},src:next.src||"",at:next.at||Date.now()};
  if(db){try{await db.doc("campus/main").set(doc)}catch(e){if(!quiet)toast(e&&e.code==="invalid_argument"?"Only editors of this page can change this.":"Couldn't save. Try again.");throw e}}
  else{dbCampus=validCampus(doc);if(mergeData())refreshWorld()}
}
// floor editor bridge
// plan images over 4096 px on the long side are scaled down once, before upload, so every viewer gets a bounded texture
async function shrinkPlan(blob){
  try{const bm=await createImageBitmap(blob),s=Math.min(1,4096/Math.max(bm.width,bm.height));if(s>=1){bm.close&&bm.close();return blob}
    const c=document.createElement("canvas");c.width=Math.round(bm.width*s);c.height=Math.round(bm.height*s);c.getContext("2d").drawImage(bm,0,0,c.width,c.height);bm.close&&bm.close();
    return await new Promise(r=>c.toBlob(b=>r(b||blob),blob.type==="image/jpeg"?"image/jpeg":"image/png",.9))}catch(_){return blob}
}
let pdfjs=null;
function loadPdfJs(){if(pdfjs)return pdfjs;pdfjs=new Promise((res,rej)=>{const s=document.createElement("script");s.src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";s.onload=()=>{const L=window.pdfjsLib;if(!L){rej(new Error("PDF reader didn't load"));return}try{L.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"}catch(_){}res(L)};s.onerror=()=>{pdfjs=null;rej(new Error("The PDF reader couldn't load. Export the plan as PNG instead."))};document.head.appendChild(s)});return pdfjs}
// o: {suggest: a coworker's proposal (sent, not saved) | spec: the version to start from | kicker, banner: what the editor
//     says about it | onSaved: after a normal save (an admin applying a suggestion drops it)}
function openEditor(key,o){
  if(edOpen||EDITOR.isOpen())return; // a double click on Review or Suggest: a second open would close the first behind your back
  o=o||{};const spec=o.spec||DATA.floors[key];if(!spec||!DATA.floors[key])return;
  const xyRows=dbXY[key]||[],xyBy=new Map(xyRows.map(r=>[String(r[0]).toLowerCase(),r]));
  const roster=(DATA.rosters[key]||[]).map(p=>{const r=xyBy.get(String(p.desk||"").toLowerCase());return r?Object.assign({},p,{x:r[1],y:r[2],rot:r[3]}):Object.assign({},p)});
  // desks with coordinates but nobody assigned (open desks) still get placed
  for(const r of xyRows)if(!roster.some(p=>String(p.desk||"").toLowerCase()===String(r[0]).toLowerCase()))roster.push({desk:String(r[0]),name:"",team:"",title:"",x:r[1],y:r[2],rot:r[3],vacant:true});
  $("setup").hidden=true;setInert(false);edOpen=true;stopKeys();
  try{
    // the floor as it would be saved: its key, building and floor, a fresh stamp, and not too big for one document
    const prep=s=>{s=Object.assign({},s,{key,b:CAMPUS.parseKey(key).b,f:CAMPUS.parseKey(key).f,updatedAt:Date.now()});delete s.auto;const size=JSON.stringify(s).length;if(size>240000)throw new Error(`This floor has too much detail to save (${Math.round(size/1024)} KB). Remove some walls or desks.`);return s};
    EDITOR.open({key,title:floorName(key),floors:(bldg(CAMPUS.parseKey(key).b)||{}).floors,spec,mode:o.suggest?"suggest":null,kicker:o.kicker,banner:o.banner,planUrl:spec.plan&&/^[0-9a-f]{32}$/.test(spec.plan.asset||"")?blobUrl(spec.plan.asset):null,teams:teamsMap(),roster,
      build:s=>LAYOUT.build(s,DATA.rosters[key]||[],teamsMap()),
      upload:o.suggest?null:assets?async blob=>{blob=await shrinkPlan(blob);const t=/^image\/(png|jpeg|webp|gif)$/.test(blob.type)?blob.type:"image/png";const r=await assets.upload(blob,{type:t});return{asset:r.id,url:r.url}}
        :!db?async blob=>{blob=await shrinkPlan(blob);const id=[...crypto.getRandomValues(new Uint8Array(16))].map(b=>b.toString(16).padStart(2,"0")).join(""),url=URL.createObjectURL(blob);LOCAL_BLOBS.set(id,url);return{asset:id,url}}:null,
      renderPDF:async f=>IMPORT.renderPDF(f,await loadPdfJs()),parseDXF:t=>IMPORT.parseDXF(t),similarity:(a,b,c,d)=>IMPORT.similarity(a,b,c,d),
      onSave:o.suggest?async(s,x)=>{await sendSuggestion(key,prep(s),x&&x.note);toast(db?"Thanks! Your suggestion went to the page's admins.":"Suggestion saved. Open Set up to review it the way an admin would.")}:async s=>{s=prep(s);
        if(db){try{await db.doc("floors/"+key).set(s)}catch(e){throw new Error(e&&e.code==="invalid_argument"?"Only editors of this page can save floors.":"Couldn't save the floor. Try again.")}}
        else{dbFloors[key]=s;mergeData();refreshWorld()}
        // floor 1 sets the building's footprint on the campus (the front door must line up with the floor's doorway)
        const pk=CAMPUS.parseKey(key),bb=bldg(pk.b);
        if(pk.f===1&&bb&&(Math.abs(bb.w-s.w)>.01||Math.abs(bb.d-s.d)>.01)){try{await saveCampus({buildings:DATA.campus.buildings.map(b=>b.id===bb.id?Object.assign({},b,{w:clamp(s.w,12,300),d:clamp(s.d,12,300)}):b)},true)}catch(_){}}
        toast(floorName(key)+" saved");if(o.onSaved)await o.onSaved()},
      onClose:()=>{edOpen=false;stopKeys();if(canSetup&&!o.suggest&&!(o.fromMap&&mapOpen)){openSetup()}else if(mapOpen){mapInval();const f=$("mEdit");if(f&&!f.hidden)f.focus()}}
    });
  }catch(e){console.error(e);edOpen=false;toast("The floor editor couldn't open.")}
}

/* ---------- suggestions: coworkers propose floor changes, the page's admins review them ---------- */
// The people who sit on a floor know it best. A coworker opens the floor editor in suggest mode and sends their version of
// the floor with a short note. It is kept under their own suggestions/<uid> (rules: each writes their own; only admins read
// them all): the index doc suggestions/<uid> = {v, items: {<floor key>: {note, at, base (the floor's updatedAt then)}}} and
// one doc per floor, suggestions/<uid>/specs/<key> = {v, spec}. One per person per floor: sending again replaces it.
// Admins see them in Set up: Review opens the editor on the suggested floor (Save applies it for everyone and drops the
// suggestion, Cancel keeps it), Dismiss drops it. Without the db (the public page) they stay in this tab, so you can try both sides.
let SUGG=[],suggUnsub=null;const LOCAL_SUGG=new Map(),suggNames=new Map(); // LOCAL_SUGG: "<uid>|<key>" -> {uid,w,note,at,base,spec}
const canSuggest=()=>WKIND==="floor"&&!!DATA&&!!DATA.floors[WKEY]&&(!db||(!!myId&&!canSetup));
const suggWho=u=>u==="you"?"You":(suggNames.get(u)||"A coworker");
const suggAgo=t=>{const m=Math.round((Date.now()-t)/60000);return m<1?"just now":m<60?m+" min ago":m<1440?Math.round(m/60)+" h ago":plural(Math.round(m/1440),"day")+" ago"};
async function openSuggest(key){
  if(!DATA.floors[key]||trans)return;
  let spec=null;
  if(db&&myId){try{const d=await db.doc(`suggestions/${myId}/specs/${key}`).get(),v=d.exists&&d.data();spec=v?validSpec(v.spec,key):null}catch(_){}}
  else if(!db){const l=LOCAL_SUGG.get("you|"+key);spec=l?l.spec:null}
  openEditor(key,{suggest:true,spec,banner:spec?"This is the change you suggested earlier. Edit it and send it again, or Cancel to leave it as it is.":"Fix what's out of date on your floor: walls, rooms, team areas or desks. When you send it, the page's admins see your version and your note, and can apply it."});
}
async function sendSuggestion(key,spec,note){
  const it={note:String(note||"").slice(0,400),at:Date.now(),base:+(DATA.floors[key]&&DATA.floors[key].updatedAt)||0};
  if(!db){LOCAL_SUGG.set("you|"+key,Object.assign({uid:"you",w:key,spec},it));suggLocal();return}
  if(!myId)throw new Error("Sign in to send a suggestion.");
  try{
    await db.doc(`suggestions/${myId}/specs/${key}`).set({v:1,spec});
    const d=await db.doc("suggestions/"+myId).get(),cur=(d.exists&&d.data()&&d.data().items)||{};
    await db.doc("suggestions/"+myId).set({v:1,items:Object.assign({},cur,{[key]:it})});
  }catch(e){const c=e&&e.code;throw new Error(c==="invalid_argument"?"Your access to this page doesn't let you send suggestions. Ask its owner for Contributor access.":c==="quota_exceeded"?"The page's storage is full. Ask its owner to clear old suggestions.":"Couldn't send your suggestion. Try again in a moment.")}
}
// admins: every pending suggestion, live (shared data is untrusted: keep only known floors and plain values)
function watchSuggestions(){
  if(!db||!canSetup||suggUnsub)return;
  try{suggUnsub=db.collection("suggestions").limit(200).onSnapshot(sn=>{
    const out=[];
    for(const d of sn.docs){const v=d.data(),items=v&&v.items&&typeof v.items==="object"?v.items:{};
      for(const w in items){const it=items[w];if(!it||typeof it!=="object"||!DATA.floors[w])continue;out.push({uid:String(d.id),w,note:typeof it.note==="string"?it.note.slice(0,400):"",at:+it.at||0,base:+it.base||0})}}
    out.sort((a,b)=>b.at-a.at);SUGG=out;suggChanged();
  },()=>{})}catch(_){}
}
function suggLocal(){SUGG=[...LOCAL_SUGG.values()].sort((a,b)=>b.at-a.at);suggChanged()}
function suggChanged(){
  const n=SUGG.length,b=$("bSetup");b.textContent=n?`Set up · ${n}`:"Set up";
  if(n)b.setAttribute("aria-label",`Set up the campus: ${plural(n,"suggestion")} to review`);else b.removeAttribute("aria-label");
  $("bSetup2").textContent=n?`Set up the campus (${plural(n,"suggestion")})`:"Set up the campus";
  resolveSuggNames();if(!$("setup").hidden&&canSetup)renderSetup();
}
async function resolveSuggNames(){
  if(!user||typeof user.profiles!=="function")return;const ids=[...new Set(SUGG.map(x=>x.uid))].filter(id=>id!=="you"&&!suggNames.has(id));if(!ids.length)return;
  try{const ps=await user.profiles(ids);for(const id of ids)suggNames.set(id,(ps&&ps[id]&&ps[id].name)||"");if(!$("setup").hidden&&canSetup)renderSetup()}catch(_){}
}
const suggStale=it=>{const f=DATA.floors[it.w];return!!(it.base&&f&&f.updatedAt&&f.updatedAt!==it.base)};
async function reviewSuggestion(it){
  let spec=it.spec||null;
  if(!spec&&db){try{const d=await db.doc(`suggestions/${it.uid}/specs/${it.w}`).get(),v=d.exists&&d.data();spec=v?validSpec(v.spec,it.w):null}catch(_){}}
  if(!spec){toast("That suggestion couldn't be loaded. It may have been withdrawn.");return}
  const who=suggWho(it.uid);
  openEditor(it.w,{spec,kicker:"Suggestion from "+who,
    banner:`${who} suggests this version of ${floorName(it.w)}${it.note?": “"+it.note+"”":"."}${suggStale(it)?" The floor was changed after this was suggested, so check that nothing newer gets lost.":""} Save applies it for everyone; Cancel keeps the suggestion for later.`,
    onSaved:()=>dropSuggestion(it)});
}
async function dropSuggestion(it){
  if(!db){LOCAL_SUGG.delete(it.uid+"|"+it.w);suggLocal();return}
  try{
    await db.doc(`suggestions/${it.uid}/specs/${it.w}`).delete();
    const ix=db.doc("suggestions/"+it.uid),d=await ix.get(),items=Object.assign({},(d.exists&&d.data()&&d.data().items)||{});delete items[it.w];
    if(Object.keys(items).length)await ix.set({v:1,items});else await ix.delete();
  }catch(_){toast("Couldn't remove the suggestion. Try again.")}
}
// Set up: the pending suggestions, newest first
function suggSection(box){
  if(!SUGG.length)return;
  const sec=el("div",{cls:"sec",id:"suggSec"});box.appendChild(sec);
  sec.appendChild(el("h3",{text:`Suggestions from coworkers (${SUGG.length})`}));
  sec.appendChild(el("p",{cls:"note",text:"People who sit on a floor can propose changes to it. Review one to open it in the floor editor: Save applies it for everyone, Cancel keeps it here for later."}));
  const ul=el("ul",{cls:"sugg"});
  for(const it of SUGG){const who=suggWho(it.uid);
    ul.appendChild(el("li",null,[el("div",{cls:"st"},[el("b",{text:floorName(it.w)}),el("span",{cls:"m",text:`${who} · ${suggAgo(it.at)}${suggStale(it)?" · the floor changed since":""}`}),it.note?el("q",{text:it.note}):null]),
      el("div",{cls:"row"},[el("button",{cls:"tb",type:"button",text:"Review","aria-label":`Review ${who}'s suggestion for ${floorName(it.w)}`,onclick:()=>reviewSuggestion(it)}),
        el("button",{cls:"tb",type:"button",text:"Dismiss","aria-label":`Dismiss ${who}'s suggestion for ${floorName(it.w)}`,onclick:()=>confirmDlg(`Dismiss ${who}'s suggestion for ${floorName(it.w)}? It can't be brought back.`,"Dismiss",()=>dropSuggestion(it))})])]))}
  sec.appendChild(ul);
}

/* ---------- my look: claim your desk ("This is me") and choose how your figure looks ---------- */
let meItem=null,meLook=null,meOpener=null,meSaveT=0,meSaving=false,meQueued=null,meShown="",meTucked=false;
const KIND_N=PEOPLE.KIND_NAMES,HAT_N={none:"None",phones:"Headphones",beanie:"Beanie",cap:"Cap"};
const meKey=()=>meItem.w+"|"+meItem.id.slice(5);
const meSay=t=>{$("meNote").textContent=t};
function meDesk(){const m=modelFor(meItem.w);return(m&&m.desks[meItem.di])||null}
function meDefault(){const d=meDesk();return PEOPLE.defaultLook(meKey(),d?d.arr:"")}
function openMyLook(){if(myDesk){openMe(myDesk);return}toast("Find your desk first, then choose This is me.");openFind()}
function openMe(it,claim){
  if(!it||it.kind!=="desk")return;
  if($("mePop").hidden)meOpener=document.activeElement;
  if(meItem&&meSaveT)saveMe();
  meItem=it;meLook=null;meShown="";meSay("");
  // show the desk so changes are visible as you make them
  if(it.w!==WKEY)goFloor(it.w,it);else{setTarget(it);routeVisuals();if(mode==="overview"){ov.tx=it.x*.5;ov.tz=it.z*.5}}
  $("mePop").hidden=false;
  // on a phone the start card would hide the desk you are dressing: tuck it away while this is open
  if(innerWidth<=760&&!$("start").classList.contains("tucked")){$("start").classList.add("tucked");meTucked=true}
  if(claim&&deskClaimState(it)==="open"&&!meSaving)claimMe();else renderMe(); // (while the last desk's look still saves, the Claim button waits here)
  meFocus();
}
function meFocus(){const p=$("mePop");const f=(!$("meOpts").hidden&&p.querySelector('#meKind [aria-checked="true"]'))||(!$("meClaimRow").hidden&&$("meClaim"))||$("meClose");f.focus()}
function closeMe(){
  if($("mePop").hidden)return;
  if(meSaveT)saveMe();
  $("mePop").hidden=true;meItem=null;meLook=null;
  if(meTucked){meTucked=false;if(!$("side").classList.contains("open"))$("start").classList.remove("tucked")}
  if(meOpener&&meOpener.focus&&document.contains(meOpener)&&!meOpener.closest("[hidden]"))meOpener.focus();meOpener=null;
}
$("meClose").onclick=closeMe;
$("myLook").onclick=openMyLook;
$("meClaim").onclick=()=>claimMe();
// radio rows (chips or color swatches) and toggle chips, rebuilt on every change; arrow keys move like the paint swatches
function meRadios(box,items,cur,pick,kind){
  box.innerHTML="";
  for(const [v,name,col] of items){const b=document.createElement("button");b.type="button";b.className=kind==="sw"?"sw"+(v==="team"?" team":""):"chip";b.dataset.v=v;b.setAttribute("role","radio");b.setAttribute("aria-checked",String(v===cur));
    if(kind==="sw"){b.style.backgroundColor=col;b.setAttribute("aria-label",name);b.title=name}else b.textContent=name;b.onclick=()=>pick(v);box.appendChild(b)}
}
function meToggles(box,items,L,flip){box.innerHTML="";for(const [k,name] of items){const b=document.createElement("button");b.type="button";b.className="chip";b.dataset.v=k;b.textContent=name;b.setAttribute("aria-pressed",String(!!L[k]));b.onclick=()=>flip(k,!L[k]);box.appendChild(b)}}
["meKind","meShirt","meTone","meHat","meCoat"].forEach(id=>$(id).addEventListener("keydown",e=>{
  if(!/Arrow(Left|Right|Up|Down)/.test(e.key))return;e.preventDefault();e.stopPropagation();
  const bs=[...$(id).querySelectorAll("[role=radio]")];if(!bs.length)return;const i=Math.max(0,bs.findIndex(b=>b.getAttribute("aria-checked")==="true"));
  const t=bs[(i+(/Right|Down/.test(e.key)?1:-1)+bs.length)%bs.length];t.focus();t.click();
}));
function renderMe(){
  if(!meItem||$("mePop").hidden)return;
  const st=deskClaimState(meItem),mine=st==="mine",shared=lookShared();meShown=st;
  const who=$("meWho");who.textContent="";const b=document.createElement("b");b.textContent=meItem.name;who.append(b,document.createTextNode(" · "+floorShort(meItem.w)+" · Desk "+meItem.id.slice(5)));
  const local=DATA.demo?"These are sample people, so your look is saved in this browser only.":"This view can't save to the page, so your look is saved in this browser only.";
  $("meIntro").textContent=mine?(shared?"Everyone who opens this page sees your look. Changes save as you go.":local)
    :st==="taken"?"Someone else has already claimed this desk. If that's a mistake, an editor of this page can remove their claim in Set up."
    :"Is this you? Claim your desk to choose how you look here."+(shared?" Everyone who opens this page will see it.":" "+local);
  $("meClaimRow").hidden=mine||st==="taken";$("meOpts").hidden=!mine;$("meUnclaim").hidden=!mine;
  if(!mine)return;
  if(!meLook){const c=myClaimNow();meLook=PEOPLE.merge(meDefault(),c&&c.look)}
  const L=meLook,d=meDesk();
  meRadios($("meKind"),PEOPLE.KINDS.map(k=>[k,KIND_N[k]]),L.kind,v=>setMe({kind:v}),"chip");$("meKindN").textContent=KIND_N[L.kind];
  $("mePerson").hidden=L.kind!=="person";$("mePet").hidden=L.kind==="person";
  if(L.kind==="person"){
    const team=meItem.team||"";
    meRadios($("meShirt"),[["team","Team color"+(team?" ("+team+")":""),teamColorOf(team)]].concat(PAINTS.map(([h,n])=>[h,n,h])),L.shirt,v=>setMe({shirt:v}),"sw");
    $("meShirtN").textContent=L.shirt==="team"?"Team color":(PAINTS.find(p=>p[0]===L.shirt)||[0,"Custom"])[1];
    meRadios($("meTone"),PEOPLE.TONES.map(([h,n])=>[h,n,h]),L.tone,v=>setMe({tone:v}),"sw");$("meToneN").textContent=(PEOPLE.TONES.find(t=>t[0]===L.tone)||[0,"Custom"])[1];
    meRadios($("meHat"),PEOPLE.HATS.map(h=>[h,HAT_N[h]]),L.hat,v=>setMe({hat:v}),"chip");$("meHatN").textContent=HAT_N[L.hat];
    meToggles($("meExtra"),[["glasses","Glasses"]].concat(d&&d.arr==="lab"?[]:[["mug","Mug on my desk"]]).concat([["labCoat","Lab coat"]]),L,(k,v)=>setMe({[k]:v}));
  }else{
    const cs=PEOPLE.coatsOf(L.kind),cur=cs.some(c=>c[0]===L.coat)?L.coat:cs[0][0];
    meRadios($("meCoat"),cs.map(([h,n])=>[h,n,h]),cur,v=>setMe({coat:v}),"sw");$("meCoatN").textContent=(cs.find(c=>c[0]===cur)||[0,""])[1];
    meToggles($("mePetExtra"),d&&d.arr==="lab"?[]:[["mug","Mug on my desk"]],L,(k,v)=>setMe({[k]:v}));$("mePetExtraL").hidden=$("mePetExtra").hidden=!!(d&&d.arr==="lab");
  }
}
// focus the same control after the panel is rebuilt (or the first sensible one if it is gone)
function meRefocus(box,v){const n=box&&$(box)&&[...$(box).children].find(x=>x.dataset.v===v);if(n&&!n.closest("[hidden]"))n.focus();else meFocus()}
// preview at once (this browser), save shortly after (one write at a time)
function setMe(p){
  if(!meItem||!meLook)return;
  if(p.kind&&p.kind!==meLook.kind){const dl=meDefault();p=Object.assign({coat:dl.kind===p.kind?dl.coat:(PEOPLE.coatsOf(p.kind)[0]||[null])[0]},p)} // a dog's coat doesn't carry over to a cat
  const a=document.activeElement,box=a&&a.parentElement&&a.parentElement.id,v=a&&a.dataset&&a.dataset.v;
  Object.assign(meLook,p);
  LOOKS.set(meKey(),PEOPLE.chosenOf(meLook));if(meItem.w===WKEY)rebuildFigures();
  clearTimeout(meSaveT);meSaveT=setTimeout(saveMe,450);
  renderMe();
  if(box&&$(box)&&$("mePop").contains($(box)))meRefocus(box,v);
}
function meDoc(){
  const prev=myClaimNow(),desk=meItem.id.slice(5),same=!!(prev&&prev.w===meItem.w&&prev.desk.toLowerCase()===desk.toLowerCase());
  return{w:meItem.w,desk,name:meItem.name.slice(0,80),look:PEOPLE.chosenOf(meLook),at:same&&prev.at?prev.at:Date.now()};
}
async function saveMe(){
  clearTimeout(meSaveT);meSaveT=0;
  if(!meItem||!meLook)return false;
  const doc=meDoc();
  if(!lookShared()){store.set(LOCAL_LOOK,JSON.stringify(doc));recomputeLooks();meSay("Saved in this browser.");return true}
  if(meSaving){meQueued=doc;return true} // the newest look waits for the write in flight (even if the panel closes)
  return writeLook(doc);
}
async function writeLook(doc){
  meSaving=true;meSay("Saving…");let ok=false;
  if(myName)lookNames.set(myId,myName); // my own account name counts at once if this desk is contested
  try{
    await db.doc("looks/"+myId).set(doc);ok=true;
    // until the page's own update arrives, treat the claim as made (skip if a newer look is about to be written)
    if(!meQueued){meSay("Saved.");const c=PEOPLE.validClaim(doc);if(c){lookDocs=lookDocs.filter(x=>x.uid!==myId).concat([Object.assign(c,{uid:myId})]);recomputeLooks()}}
  }catch(e){
    meSay(e&&e.code==="invalid_argument"?"Saving your look needs Contributor access to this page.":e&&e.code==="quota_exceeded"?"The page's storage is full, so your look wasn't saved.":"Couldn't save your look. Try again.");
    if(!meQueued)recomputeLooks(); // drop the preview
  }finally{meSaving=false;if(meQueued){const d=meQueued;meQueued=null;writeLook(d)}}
  return ok;
}
async function claimMe(){
  if(!meItem||meSaving)return;
  const had=myClaimNow(),moved=!!(had&&(had.w!==meItem.w||had.desk.toLowerCase()!==meItem.id.slice(5).toLowerCase()));
  meLook=PEOPLE.merge(meDefault(),had&&had.look); // your look comes with you to a new desk
  renderMe();$("meClaimRow").hidden=true;          // this desk, while the claim is saved
  const ok=await saveMe();
  if(!meItem)return;
  meShown="";renderMe();meFocus();
  if(ok&&moved&&deskClaimState(meItem)==="mine")meSay("Your look moved to this desk.");
}
$("meUnclaim").onclick=()=>confirmDlg("Remove your claim on this desk? The figure there goes back to its standard look.","Remove claim",async()=>{
  clearTimeout(meSaveT);meSaveT=0;meQueued=null;meLook=null; // nothing pending may write the claim back
  if(!lookShared()){store.set(LOCAL_LOOK,"");recomputeLooks();closeMe();toast("Claim removed");return}
  try{await db.doc("looks/"+myId).delete();lookDocs=lookDocs.filter(c=>c.uid!==myId);recomputeLooks();closeMe();toast("Claim removed")}
  catch(e){toast("Couldn't remove your claim. Try again.")}
});
// claims changed (anyone's): refresh my desk, the person card, this panel and the editors' list
function onLooksChanged(){
  const was=myDesk?myDesk.w+myDesk.id:"";findMyDesk();
  if(picked&&!$("pick").hidden&&picked.kind==="desk")pMeUI(picked);
  if(meItem&&!$("mePop").hidden){
    // the seating may have changed under the open panel
    const cur=buildIndex().find(x=>x.w===meItem.w&&x.id===meItem.id);
    if(!cur||PEOPLE.norm(cur.name)!==PEOPLE.norm(meItem.name)){closeMe();toast("The seating changed, so My look closed.")}
    else if(meItem=cur,!meSaveT&&!meSaving){
      const st=deskClaimState(meItem),c=st==="mine"&&myClaimNow();
      const stale=c&&meLook&&JSON.stringify(PEOPLE.chosenOf(PEOPLE.merge(meDefault(),c.look)))!==JSON.stringify(PEOPLE.chosenOf(meLook));
      if(st!==meShown||stale){
        const before=meShown,a=document.activeElement,inside=!!(a&&$("mePop").contains(a)),box=a&&a.parentElement&&a.parentElement.id,v=a&&a.dataset&&a.dataset.v;
        meLook=null;renderMe();
        if(before==="mine"&&meShown!=="mine")meSay(meShown==="taken"?"Someone else's claim now holds this desk, so your look isn't shown here.":"Your claim on this desk was removed.");
        if(inside&&(!document.contains(a)||a.closest("[hidden]")))meRefocus(box,v);
      }
    }
  }
  if((myDesk?myDesk.w+myDesk.id:"")!==was)renderStart();
  // only the claims section of Set up changes (rebuilding the whole dialog would close pickers under an editor's cursor)
  if(!$("setup").hidden&&canSetup){const old=$("claimsSec");if(old&&claimsSigNow()!==claimsSig){const ae=document.activeElement,fk=ae&&old.contains(ae)?ae.getAttribute("aria-label"):null,tmp=document.createElement("div");renderClaimsSec(tmp);const n=tmp.firstChild;old.replaceWith(n);if(fk){const t=[...n.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")===fk);if(t)t.focus()}}}
}
// Set up, for editors: who claimed which desk, and a way to remove a wrong claim
let claimsSig="";
const claimsSigNow=()=>JSON.stringify([!!DATA.demo,lookDocs.map(c=>[c.uid,c.w,c.desk,c.name,lookNames.get(c.uid)||"",(lookStatus.get(c.uid)||{}).state||""])]);
function renderClaimsSec(box){
  const s=el("div",{cls:"sec",id:"claimsSec"});box.appendChild(s);claimsSig=claimsSigNow();
  s.appendChild(el("h3",{text:"5. Desks people claimed"}));
  s.appendChild(el("p",{cls:"note",text:"Coworkers can open their own desk, choose This is me, and pick how their figure looks. If two people claim one desk, the one whose account name matches the seating wins, then the first to claim. Remove a wrong claim here."+(DATA.demo?" While sample people are showing, claims aren't used.":"")}));
  if(!lookDocs.length){s.appendChild(el("p",{cls:"note",text:"Nobody has claimed a desk yet."}));return}
  const tw=el("div",{cls:"tscroll"}),tb=el("table",{cls:"tbl"});tw.appendChild(tb);
  tb.appendChild(el("thead",null,[el("tr",null,[el("th",{text:"Claimed by"}),el("th",{text:"Desk"}),el("th",{text:"Status"}),el("th",{text:""})])]));
  const tbody=el("tbody");tb.appendChild(tbody);
  const ST_N={ok:"In use",moved:"In use (they moved desks)",taken:"Someone else holds this desk",lost:"Doesn't match the seating"};
  for(const c of lookDocs.slice().sort((a,b)=>a.w.localeCompare(b.w)||a.desk.localeCompare(b.desk))){
    const who=lookNames.get(c.uid)||"Someone",st=lookStatus.get(c.uid),where=`${c.name} · ${floorShort(c.w)} · Desk ${c.desk}`;
    tbody.appendChild(el("tr",null,[el("td",{text:who}),el("td",{text:where}),el("td",{text:DATA.demo?"Not used now":ST_N[st&&st.state]||"Doesn't match the seating"}),
      el("td",null,[el("button",{cls:"lnk",type:"button",text:"Remove","aria-label":`Remove ${who}'s claim on ${c.name}'s desk`,onclick:()=>confirmDlg(`Remove ${who}'s claim on ${where}? That figure goes back to its standard look.`,"Remove claim",async()=>{
        try{await db.doc("looks/"+c.uid).delete();toast("Claim removed")}catch(e){toast(e&&e.code==="invalid_argument"?"Only editors of this page can remove a claim.":"Couldn't remove the claim. Try again.")}})})])]));
  }
  s.appendChild(tw);
}

/* ---------- main loop ---------- */
function resize(){
  const w=innerWidth,h=innerHeight;renderer.setPixelRatio(HD.pixelRatio());renderer.setSize(w,h,false);HD.resizeFx(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();
}
addEventListener("resize",resize);
// a window dragged to a screen with another pixel density fires no resize: watch devicePixelRatio itself
(function dprWatch(){try{matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener("change",()=>{resize();dprWatch()},{once:true})}catch(_){}})();
let last=performance.now(),lblAcc=0,lookAcc=0,mapAcc=0,rosterAcc=0,movingCls=false;
function frame(now){
  requestAnimationFrame(frame);
  const dt=Math.min(.05,(now-last)/1000);last=now;if(!(dt>0)||!WM)return;
  if(edOpen||mapOpen||pickOpen){if(presT>1){presT=0;sendPresence()}presT+=dt;return} // the editor or the directions map covers the screen: skip simulation and rendering
  T+=dt;
  const ctl=mode==="drive"&&!fly&&!trans&&!((run&&run.phase==="count")||(race&&race.phase==="count"))&&$("result").hidden?readDrive():IDLE;
  const bctl=BOTPATH.length?botCtl(bot,dt):IDLE,n=Math.max(1,Math.ceil(dt/(1/120)));
  for(let k=0;k<n;k++){carStep(me,ctl,dt/n,true);if(BOTPATH.length)carStep(bot,bctl,dt/n,false)}
  chairsStep(dt);figFrame(dt);figCommit();
  syncCar(me,dt,false);syncCar(bot,dt,false);if(bot.vis)bot.vis.g.visible=BOTPATH.length>0;
  remoteFrame(dt,now);funFrame(dt);
  PHYS.frame(dt);
  runFrame(dt);raceFrame(dt);routeFrame(dt,now);elevFrame();doorFrame();
  chevOff+=dt*1.4;if(route||race)routeVisuals();
  camFrame(dt,now);
  fxFrame(dt);popsFrame(dt);
  if(beacon.visible){const s=1+Math.sin(now/300)*.12;beacon.userData.ring.scale.set(s,s,s);beamM.opacity=.25+Math.sin(now/300)*.1}
  if(S.scan)lineMats.forEach(m=>m.opacity=.82+Math.random()*.16);
  if(mode==="drive"&&camMode==="top")placeTag(meTag,me.x,me.y+.3,me.z-.5);else placeTag(meTag,me.x,me.y+tagH(me.kind),me.z);if(meTag)meTag.visible=!(mode==="drive"&&!fly&&camMode!=="top");
  placeTag(botTag,bot.x,bot.y+.36,bot.z);if(botTag)botTag.visible=BOTPATH.length>0;
  if(joinable&&now>joinable.until)joinable=null;
  lblAcc+=dt;if(lblAcc>.2){lblAcc=0;updateLabels()}
  lookAcc+=dt;if(lookAcc>.1){lookAcc=0;updateLookCard()}
  mapAcc+=dt;if(mapAcc>.05&&mode!=="overview"){mapAcc=0;drawMap()}
  {const mv=mode==="drive"&&!fly&&Math.abs(me.vF)>1.2;if(mv!==movingCls){movingCls=mv;document.body.classList.toggle("moving",mv)}}
  hudFrame();audioFrame();
  presT+=dt;if(presT>1/15){presT=0;sendPresence()}
  rosterAcc+=dt;if(rosterAcc>1){rosterAcc=0;if(mode==="overview")renderRoster()}
  // under the cover, while this world's baked light is on its way: don't draw. A frame here would compile every realtime shader
  // only to throw them away when the bake switches on, and on a slow GPU that compile holds the bake past the cover's wait.
  if(BAKE.loading&&$("fade").dataset.on==="1")return;
  HD.render(dt);
}
// continuous sounds follow the car (motor pitch rises with speed; tyre roll; a soft hiss when sliding); dogs and cats patter
let stepPh=0;
function audioFrame(){
  if(!AC||!motor)return;const t=AC.currentTime,M=motor,drv=mode==="drive"&&!fly&&!trans,car=drv&&me.kind==="car"&&!muted,sp=Math.abs(me.vF);
  const f=115+sp*36+(me.boosting?80:0)+(me.air?55:0);
  M.o1.frequency.setTargetAtTime(f,t,.06);M.o2.frequency.setTargetAtTime(f*.5,t,.06);M.o3.frequency.setTargetAtTime(f*3,t,.06);M.wF.frequency.setTargetAtTime(f*3,t,.06);
  M.mF.frequency.setTargetAtTime(600+sp*240,t,.08);
  const syn=eng?0:1; // the recorded engine replaces the synth tone, whine and slide hiss once it has loaded
  M.mG.gain.setTargetAtTime(car?(.03+Math.abs(me.thr)*.025+Math.min(sp,12)*.003)*syn:0,t,.1);
  M.wG.gain.setTargetAtTime(car?(Math.min(.025,sp*.0022)+(me.boosting?.012:0))*syn:0,t,.1);
  M.rG.gain.setTargetAtTime(car&&!me.air?Math.min(.06,sp*.008):0,t,.08);M.rF.frequency.setTargetAtTime(160+sp*35,t,.1);
  const slide=car&&!me.air&&(me.drift||Math.abs(me.lat)>1.6||(me.thr<0&&me.vF>3));
  M.sG.gain.setTargetAtTime(slide?Math.min(.03,.01+Math.abs(me.lat)*.008)*syn:0,t,.05);
  if(eng){const now=performance.now()/1000,dt=Math.min(.1,Math.max(0,now-(audioFrame.t||now)));audioFrame.t=now;
    // during a countdown the car is held, but the throttle you hold revs the engine
    const count=drv&&((run&&run.phase==="count")||(race&&race.phase==="count")),thr=count?Math.max(0,readDrive().thr):me.thr;
    engineFrame(dt,t,car,sp,thr,me.air,me.boosting||me.turboT>0,slide,me.lat,(me.rubT||0)>0)}
  if(drv&&me.kind!=="car"&&!me.air&&Math.hypot(me.vx,me.vz)>.6){const st=Math.floor((me.phase||0)/Math.PI);if(st!==stepPh){stepPh=st;SFX.step(me.kind)}}
}

/* ---------- the first screen: Drive or Map ---------- */
// It covers the paused 3D world (like the map) until you pick; the button you picked last time has the focus, so
// Enter repeats it. D and M (or G) pick, the arrow keys move between the two.
function openPick(){
  pickOpen=true;document.body.dataset.first="1";$("first").hidden=false;$("firstH").textContent=(DATA&&DATA.campus.name)||"Campus";
  const last=store.get("rc-start")==="map"?"map":store.get("rc-start")?"drive":"";
  $(last==="map"?"pkMap":"pkDrive").focus({preventScroll:true});
}
function pickStart(m){
  if(!pickOpen)return;pickOpen=false;document.body.dataset.first="0";
  if($("first").contains(document.activeElement))document.activeElement.blur();
  $("first").hidden=true;store.set("rc-start",m);stopKeys();
  if(m==="map"){openMap({home:true});return}
  try{if(HD.grace)HD.grace(4000);HD.warm()}catch(_){} // 3D was paused under the first screen
  revealBakeSoon();introDrive();
}
function pickKey(e){
  if(e.ctrlKey||e.metaKey||e.altKey)return;
  const k=e.key.toLowerCase();
  if(k==="d"){e.preventDefault();pickStart("drive");return}
  if(k==="m"||k==="g"){e.preventDefault();pickStart("map");return}
  if(/^Arrow/.test(e.key)){e.preventDefault();$(document.activeElement===$("pkDrive")?"pkMap":"pkDrive").focus()}
}
$("pkDrive").onclick=()=>pickStart("drive");
$("pkMap").onclick=()=>pickStart("map");
// a bake still on its way when 3D first shows (from the map or the first screen): a short cover (up to .9 s) while it lands, so
// 3D opens with its baked light; later than that it stays off for this visit (it never switches the light in front of you)
function revealBakeSoon(){
  if(BAKE.loading&&!trans){const tok=++coverTok,fd=$("fade");$("fadeT").textContent="Loading the campus…";fd.dataset.on="1";
    Promise.race([BAKE.ready(),sleep(900)]).then(()=>{if(tok!==coverTok||trans)return;BAKE.reveal();fd.dataset.on="0"})}
  else BAKE.reveal();
}

/* ---------- boot ---------- */
try{DEMO=CAMPUS.demo(LAYOUT)}catch(e){console.error(e);fatal("The campus couldn't be built. Reload the page to try again.");return}
DATA=null;mergeData(true);
S=ST[0];fxRestyle();styleUI(); // one look: Studio
HD.restyle(); // sizes the canvas for the quality level (and sets up Studio's post-processing)
const bootKey=store.get("rc-world");
{const ks=floorKeys();enterWorld(bootKey&&(bootKey==="campus"||ks.includes(bootKey))?bootKey:(ks[0]||"campus"))}
setAvatar(me.kind);setMuted(muted);setOpts(true);updateRunBtn();
// the page opens on a first screen with two ways in: Drive (3D) or Map (the directions map). A #3d link (the bake tools use it)
// goes straight to the driver's seat, a #map link straight to the map; G or the Map / 3D buttons switch either way after.
if(/(^|[#&,])3d(?![a-z0-9])/i.test(location.hash))introDrive();
else{setMode("overview");poseFor("overview",camPos,camLook);camera.fov=fovFor("overview");camera.updateProjectionMatrix();
  if(/(^|[#&,])map(?![a-z0-9])/i.test(location.hash))openMap({home:true});else openPick()}
// remember the floor, but never the sample floor shown while the page's own data is still loading
const saveWorld=()=>{if(dataSettled&&!bootLate)store.set("rc-world",WKEY)};
addEventListener("pagehide",saveWorld);
setInterval(saveWorld,5000);
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(()=>{signs.forEach(sg=>{const c=textCanvas(sg.lines,{stripe:sg.stripe});sg.s.material.map.dispose();sg.s.material.map=texCS(new THREE.CanvasTexture(c));sg.s.material.map.minFilter=THREE.LinearMipmapLinearFilter;sg.s.material.needsUpdate=true;sg.s.scale.set(sg.h*c.width/c.height,sg.h,1)});labelsClear();rebuildTags();resolveNames()});
requestAnimationFrame(frame);
// the first world opened behind the loading cover: a page without the db lifts it as soon as the light is on; with the db,
// watchData does once the page's campus has arrived. (A page that hears nothing from window.claude lifts it after 3 s.)
let capsIn=false;
setTimeout(()=>{if(!capsIn)hideLoading(introAtLift)},3000);
(async()=>{
  const [u,d,rm,as]=await Promise.all([capUse("user"),capUse("db"),capUse("room"),capUse("assets")]);
  user=u;db=d;room=rm;assets=as;capsIn=true;
  if(db)showLoading();else if($("fade").dataset.on==="1")hideLoading(introAtLift);
  if(user){try{myId=await user.id()}catch(_){}try{canSetup=!!(await user.canEdit())||!!(await user.isOwner())}catch(_){}}
  if(!db&&!window.claude)canSetup=true; // local preview: let the setup tools run in memory
  watchData();startBoard();watchLooks();watchSuggestions();recomputeLooks();renderStart();
  if(room){try{room.onPeers(ch=>syncPeers(ch.peers),()=>{room=null;for(const r of remotes.values())removeRemote(r);remotes.clear();renderRoster()});setTimeout(()=>{roomSettled=true;renderRoster()},2000)}catch(_){room=null}}
  resolveNames();renderStart();
})();
