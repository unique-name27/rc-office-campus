/* ===================== game part 3c: the directions map (the page opens here) ===================== */
// A full-screen floor plan drawn by the floor editor's own painter (EDITOR.painter), with "Where to?", the route drawn on
// the plan and the way there step by step (GUIDE). It draws the same models the 3D world uses (modelFor / extModel) and
// never builds a 3D world itself: switching floors here is instant and fetches nothing. While it is open the 3D frame is
// paused (frame() skips everything but presence). Drive it puts you at the route's start in 3D, See it in 3D opens the route
// view (the steps beside the 3D overview, each shown where it happens), and G (or the Map button, or a click on the minimap)
// brings the map back.
// Load order: this file runs before game-4-ui.js, so at load it only declares state and wires its own DOM; everything that
// touches game-4-ui (whereSearch, buildIndex, myDesk, toast, typing...) is called from inside functions, after boot.
let mapOpen=false,mapPaint=null,mapCtx=null,mapRaf=0,mapTeamsSig="",mapInited=false;
const MAPV={spec:null,model:null,view:{cx:0,cz:0,s:10},W:0,H:0,dpr:1,kind:"floor",w:""};
// opened: how the map was opened ("boot" or the 3D mode it came from); here: where you were in 3D (driving) with your
// heading; li: the route leg on screen; hi: the step picked in the list; pick: a place tapped on the map; hits: tappable pills
// browsed: a floor or place picked by hand, or the route cleared (a data refresh then keeps that floor); dest: the last place picked here (From changes re-plan to it);
// start: the route's own start when the map opens on a route it didn't plan; deskKey: which desk "My desk" was built for
const mapSt={opened:"boot",here:null,li:-1,hi:-1,pick:null,hits:[],atFit:"floor",from:"",fromChosen:false,specs:new WeakMap(),browsed:false,dest:null,start:null,deskKey:""};
const mapPtrs=new Map();let mapDrag=null,mapPinch=null;
const MAP_MAXS=120,MAP_FITMAX=45;
const mapDist=GUIDE.distText;

/* ---------- open / close ---------- */
function openMap(o){
  o=o||{};if(mapOpen||edOpen||!DATA)return false;
  if(!o.home){
    if(fly||trans)return false;
    if(run||race){toast(`Finish or cancel the ${race?"race":"coffee run"} first (Enter), then open the map`);return false}
  }
  mapInit();
  mapSt.opened=o.home?"boot":mode;
  mapSt.here=!o.home&&mode==="drive"?{w:WKEY,x:me.x,z:me.z,a:me.h,label:""}:null;
  stopKeys();
  if($("panel").classList.contains("open"))closeFind();
  if(!$("mePop").hidden)closeMe();
  mapOpen=true;document.body.dataset.map="1";$("mapScr").hidden=false;$("bMap").setAttribute("aria-pressed","true");
  mapSheet("half");
  mapSt.browsed=false;mapSt.hi=-1;mapSt.dest=route&&route.to||null;
  mapSt.start=route&&route.from&&!mapSt.here?Object.assign({},route.from):null;
  mapPopHide();mapRenderChrome();mapFromOptions();
  // opened from the car with a route: plan it again from where you are now, so the steps start here
  if(route&&route.to&&mapSt.here&&mapSt.from==="here")routeTo(route.to,true,mapFromObj("here"));
  mapResize();
  if(route&&route.plan){const L=route.plan.legs,li=L.findIndex(l=>l.w===WKEY);mapShowLeg(li>=0?li:mapFirstLeg(),true)}
  else mapShow(WKEY,true);
  mapRenderRoute();
  // focus lands on the map (screen readers start here); the search waits for a click or "/" (so G still goes back)
  if(!o.home)$("mapH").focus({preventScroll:true});
  return true;
}
// how: "3d" (the 3D button: the swoop onto your car if the map was the first screen, else back to what you were doing),
// "go" (Drive it / See it in 3D handle the 3D side themselves)
function closeMap(how){
  if(!mapOpen)return;
  mapOpen=false;document.body.dataset.map="0";$("mapScr").hidden=true;$("bMap").setAttribute("aria-pressed","false");
  mapPopHide();renderMres([]);mapPtrs.clear();mapDrag=mapPinch=null;
  if(mapRaf){cancelAnimationFrame(mapRaf);mapRaf=0}
  if($("mapScr").contains(document.activeElement))document.activeElement.blur();
  // 3D was paused: give the auto quality a moment before it judges the frame rate, and compile what the first frames need
  try{if(HD.grace)HD.grace(4000);HD.warm()}catch(_){}
  // a bake still on its way: a short cover (up to .9 s) while it lands, so 3D opens with its baked light; later than that it stays
  // off for this visit (it never switches the light in front of you). hideLoading left this to us when the map was the first screen
  if(BAKE.loading&&!trans){const tok=++coverTok,fd=$("fade");$("fadeT").textContent="Loading the campus…";fd.dataset.on="1";
    Promise.race([BAKE.ready(),sleep(900)]).then(()=>{if(tok!==coverTok||trans)return;BAKE.reveal();fd.dataset.on="0"})}
  else BAKE.reveal();
  stopKeys();
  if(how==="3d"&&mode==="overview"&&!fly&&!trans&&mapSt.opened==="boot")introDrive();
  // the 3D route view under the map: a new route there is shown from its start (rvRender); none left closes the view
  if(rv&&how!=="go"){if(route&&route.plan){rvRender();if(rv)$("rvTo").focus({preventScroll:true})}else rvClose(true)}
  routeVisuals();
}
function mapInit(){
  if(mapInited)return;mapInited=true;
  mapCtx=$("mapCv").getContext("2d");
  if(typeof ResizeObserver!=="undefined")new ResizeObserver(()=>{if(mapOpen)mapResize()}).observe($("mapStage"));
  addEventListener("resize",()=>{if(mapOpen)mapResize()});
  try{matchMedia("(prefers-color-scheme: dark)").addEventListener("change",()=>mapInval())}catch(_){}
  $("m3dNext").checked=store.get("rc-start")==="3d";
}
function mapRenderChrome(){
  $("mapBrand").textContent=DATA.campus.name||"Campus";
  const ban=$("mBanner");ban.hidden=!DATA.demo;ban.textContent=canSetup?"These are sample people. Load your real seating in Set up.":"These are sample people until the page owner loads real seating.";
  $("mPlay").textContent=mapSt.opened==="drive"?"Back to driving":mapSt.opened==="overview"?"Back to the 3D view":"Drive around in 3D";
}

/* ---------- the canvas: size, view, drawing ---------- */
function mapResize(){
  const st=$("mapStage"),W=Math.max(1,st.clientWidth),H=Math.max(1,st.clientHeight),dpr=Math.min(3,window.devicePixelRatio||1),c=$("mapCv");
  if(W===MAPV.W&&H===MAPV.H&&dpr===MAPV.dpr)return;
  MAPV.W=W;MAPV.H=H;MAPV.dpr=dpr;c.width=Math.round(W*dpr);c.height=Math.round(H*dpr);
  if(mapSt.atFit==="leg")mapFitLeg();else if(mapSt.atFit)mapFit();mapInval();
}
function mapInval(){if(mapOpen&&!mapRaf&&mapCtx)mapRaf=requestAnimationFrame(mapDraw)}
const mapToW=(px,py)=>[(px-MAPV.W/2)/MAPV.view.s+MAPV.view.cx,(py-MAPV.H/2)/MAPV.view.s+MAPV.view.cz];
const mapToS=(x,z)=>[(x-MAPV.view.cx)*MAPV.view.s+MAPV.W/2,(z-MAPV.view.cz)*MAPV.view.s+MAPV.H/2];
// the part of the canvas not covered by the floor tabs (top) and the zoom buttons (bottom)
function mapFree(){const top=$("mapTabs").childElementCount?58:12;return{x0:14,y0:top,x1:MAPV.W-14,y1:MAPV.H-58}}
function mapFitS(){const m=MAPV.model;if(!m)return 10;const f=mapFree();return Math.max(.5,Math.min((f.x1-f.x0)/(m.w||10),(f.y1-f.y0)/(m.d||10)))}
const mapClampS=s=>clamp(s,Math.min(mapFitS()/2,2),MAP_MAXS);
// fit a box of the world into the free part of the canvas (default: the whole floor or campus)
function mapFit(box){
  const m=MAPV.model;if(!m)return;const f=mapFree();
  const b=box||{x0:-m.w/2,z0:-m.d/2,x1:m.w/2,z1:m.d/2},bw=Math.max(1,b.x1-b.x0),bd=Math.max(1,b.z1-b.z0);
  let s=Math.min((f.x1-f.x0)/bw,(f.y1-f.y0)/bd);if(box)s=Math.min(s,MAP_FITMAX);s=mapClampS(s);
  const cx=(b.x0+b.x1)/2,cz=(b.z0+b.z1)/2,sx=(f.x0+f.x1)/2,sy=(f.y0+f.y1)/2;
  MAPV.view={cx:cx-(sx-MAPV.W/2)/s,cz:cz-(sy-MAPV.H/2)/s,s};mapSt.atFit=box?false:"floor";mapInval();
}
// the leg on screen, its start, its end and the place you're going to (when it's on this floor)
function mapFitLeg(){
  const leg=mapLeg();if(!leg){mapFit();return}
  const pts=leg.pts.slice();if(route.to&&route.to.w===leg.w)pts.push([route.to.x,route.to.z]);
  mapFit(GUIDE.bounds(pts,3,14));mapSt.atFit="leg";
}
// the 0 key, the fit button and Map: the leg on screen, else the whole floor
const mapFitView=()=>{if(mapLeg())mapFitLeg();else mapFit()};
function mapZoomAt(px,py,f){
  const w=mapToW(px,py),s=mapClampS(MAPV.view.s*f);
  MAPV.view={cx:w[0]-(px-MAPV.W/2)/s,cz:w[1]-(py-MAPV.H/2)/s,s};mapSt.atFit=false;mapInval();
}
const mapZoomBy=f=>mapZoomAt(MAPV.W/2,MAPV.H/2,f);
function mapCenterOn(x,z,s){s=mapClampS(s||MAPV.view.s);const f=mapFree(),sy=(f.y0+f.y1)/2;MAPV.view={cx:x,cz:z-(sy-MAPV.H/2)/s,s};mapSt.atFit=false;mapInval()}
function mapEnsurePainter(){
  const sig=JSON.stringify(teamsMap());
  if(!mapPaint||sig!==mapTeamsSig){mapTeamsSig=sig;mapPaint=EDITOR.painter(mapCtx,MAPV,{root:$("mapScr"),win:window,teams:teamsMap(),images:new Map()})}
}
// the floor's spec as the editor draws it (normalized once per spec object)
function mapSpec(w){const raw=DATA.floors[w];if(!raw)return null;let s=mapSt.specs.get(raw);if(!s){try{s=EDITOR._t.normalize(raw,{key:w}).spec}catch(e){console.error(e);s=null}if(s)mapSt.specs.set(raw,s)}return s}
function mapDraw(){
  mapRaf=0;if(!mapOpen||MAPV.W<2||MAPV.H<2||!mapCtx)return;
  mapEnsurePainter();
  const g=mapCtx;g.setTransform(MAPV.dpr,0,0,MAPV.dpr,0,0);g.globalAlpha=1;g.setLineDash([]);
  const C=mapPaint.colors();C.onAcc=getComputedStyle($("mapScr")).getPropertyValue("--on-accent").trim()||"#fff";
  try{
    if(MAPV.kind==="campus")paintCampus(C);
    else if(MAPV.spec)mapPaint.paint(C,{grid:false,plan:false,zoneSub:false,emptyZone:false});
    else{g.fillStyle=C.ground;g.fillRect(0,0,MAPV.W,MAPV.H)}
    g.setTransform(MAPV.dpr,0,0,MAPV.dpr,0,0);g.globalAlpha=1;g.setLineDash([]);
    mapOverlay(C);
  }catch(e){console.error(e)}
}
// outside: the campus plate, roads and lots, the buildings (with their names) and their front doors
function paintCampus(C){
  const g=mapCtx,m=MAPV.model,s=MAPV.view.s;g.fillStyle=C.ground;g.fillRect(0,0,MAPV.W,MAPV.H);if(!m)return;
  const r=(x,z,w,d)=>{const p=mapToS(x-w/2,z-d/2);g.fillRect(p[0],p[1],w*s,d*s)};
  g.fillStyle=C.plate;r(0,0,m.w,m.d);
  const A={road:.17,parking:.1,plaza:.05,walk:.07};
  for(const a of m.areas||[]){if(!a||!isFinite(a.x)||!isFinite(a.z)||!(a.w>0)||!(a.d>0))continue;
    if(a.kind==="grass"){g.fillStyle=C.plant||"#5A9E3A";g.globalAlpha=.16}else{g.fillStyle=C.ink;g.globalAlpha=A[a.kind]!=null?A[a.kind]:.05}r(a.x,a.z,a.w,a.d)}
  g.globalAlpha=1;const labels=[];
  for(const b of m.buildings||[]){if(!b||!isFinite(b.x)||!isFinite(b.z))continue;
    g.fillStyle=C.ink;g.globalAlpha=.1;r(b.x,b.z,b.w,b.d);g.globalAlpha=1;const p=mapToS(b.x-b.w/2,b.z-b.d/2);g.strokeStyle=C.ink;g.lineWidth=Math.max(2,.25*s);g.strokeRect(p[0],p[1],b.w*s,b.d*s);
    const c=mapToS(b.x,b.z);labels.push({text:b.name||b.short||b.id,x:c[0],y:c[1]-8,font:`800 14px ${C.display}`,color:C.ink,maxW:b.w*s-8});
    labels.push({text:plural(b.floors||1,"floor"),x:c[0],y:c[1]+10,font:`500 11px ${C.mono}`,color:C.muted,maxW:b.w*s-8});
    if(b.door&&isFinite(b.door.x)){const d=mapToS(b.door.x,b.door.z);g.fillStyle=C.exit;g.beginPath();g.arc(d[0],d[1],Math.max(4,(b.door.r||1.2)*s),0,2*Math.PI);g.fill()}}
  for(const d of m.dests||[]){if(!d||/^bldg:/.test(d.id)||!isFinite(d.x))continue;const p=mapToS(d.x,d.z);g.fillStyle=C.muted;g.beginPath();g.arc(p[0],p[1],3,0,2*Math.PI);g.fill();
    if(s>=3)labels.push({text:d.name,x:p[0],y:p[1]-10,font:`600 11px ${C.display}`,color:C.muted,maxW:160})}
  mapPaint.drawLabels(C,labels);
}

/* ---------- the route on the map ---------- */
const mapFirstLeg=()=>{const L=route&&route.plan?route.plan.legs:[];const i=L.findIndex(l=>l.len>=.5);return i<0?0:i};
function mapLeg(){if(!route||!route.plan)return null;const l=route.plan.legs[mapSt.li];return l&&l.w===MAPV.w&&Array.isArray(l.pts)&&l.pts.length?l:null}
function mapGuideLeg(li){const G=route&&route.guide;return G&&G.legs?G.legs.find(x=>x.li===li)||null:null}
// a part of the way by name: its place, else Outside or the floor
const legName=li=>{const gl=mapGuideLeg(li),L=route&&route.plan&&route.plan.legs[li],w=gl?gl.w:L&&L.w;return gl&&gl.place||(w==="campus"?"Outside":w?floorName(w):"")};
function mapRR(g,x,y,w,h,r){g.beginPath();if(g.roundRect)g.roundRect(x,y,w,h,r);else g.rect(x,y,w,h)}
// a label pill whose bottom-center sits at (x,y); returns its box for tapping
function mapPill(C,x,y,text,o){
  o=o||{};const g=mapCtx;g.font=`700 12px ${C.display}`;const t=mapPaint.fitText(String(text),o.max||230)||"…";
  const w=g.measureText(t).width+(o.stripe?24:18),h=24,f=mapFree(),x0=clamp(x-w/2,4,MAPV.W-w-4),y0=clamp(y-h,f.y0,MAPV.H-h-4); // (never under the floor tabs)
  g.save();g.shadowColor="rgba(0,0,0,.18)";g.shadowBlur=6;g.shadowOffsetY=1;g.fillStyle=o.bg||C.ink;mapRR(g,x0,y0,w,h,7);g.fill();g.restore();
  if(o.stripe){g.fillStyle=o.stripe;mapRR(g,x0,y0,6,h,[7,0,0,7]);g.fill()}
  g.fillStyle=o.fg||C.ground;g.textAlign="left";g.textBaseline="middle";g.fillText(t,x0+(o.stripe?15:9),y0+h/2+.5);
  return{x0,y0,x1:x0+w,y1:y0+h};
}
function mapBadge(C,x,y,n,big){
  const g=mapCtx,r=big?13:10;g.beginPath();g.arc(x,y,r+2,0,2*Math.PI);g.fillStyle=C.ground;g.fill();
  g.beginPath();g.arc(x,y,r,0,2*Math.PI);g.fillStyle=C.accent;g.fill();if(big){g.lineWidth=2;g.strokeStyle=C.ink;g.stroke()}
  g.fillStyle=C.onAcc;g.font=`800 ${big?12:11}px ${C.display}`;g.textAlign="center";g.textBaseline="middle";g.fillText(String(n),x,y+.5);
}
function mapPin(C,x,y){
  const g=mapCtx;g.beginPath();g.moveTo(x,y);g.bezierCurveTo(x-4,y-8,x-11,y-12,x-11,y-20);g.arc(x,y-20,11,Math.PI,0);g.bezierCurveTo(x+11,y-12,x+4,y-8,x,y);g.closePath();
  g.fillStyle=C.accent;g.fill();g.lineWidth=2;g.strokeStyle=C.ground;g.stroke();g.beginPath();g.arc(x,y-20,4,0,2*Math.PI);g.fillStyle=C.ground;g.fill();
}
function mapArrowAt(C,x,z,a){
  const g=mapCtx,p=mapToS(x,z);g.save();g.translate(p[0],p[1]);
  g.beginPath();g.arc(0,0,16,0,2*Math.PI);g.fillStyle=C.accent;g.globalAlpha=.18;g.fill();g.globalAlpha=1;
  if(a!=null&&isFinite(a)){g.rotate(-a);g.beginPath();g.moveTo(0,-11);g.lineTo(8,8);g.lineTo(0,4);g.lineTo(-8,8);g.closePath()}else{g.beginPath();g.arc(0,0,7,0,2*Math.PI)}
  g.fillStyle=C.accent;g.fill();g.lineWidth=2.5;g.strokeStyle=C.ground;g.stroke();g.restore();
}
// the desk or room a place is: outlined in the accent color
function mapOutline(C,it){
  const g=mapCtx,m=MAPV.model;if(!it||it.w!==MAPV.w||!m)return;g.lineWidth=3;g.strokeStyle=C.accent;g.setLineDash([]);
  if(it.kind==="desk"&&it.di>=0&&m.desks&&m.desks[it.di]){const d=m.desks[it.di];g.beginPath();mapPaint.rotRect(d.x,d.z,(d.w||1.6)+.3,(d.dd||.8)+.3,d.a||0);g.stroke();return}
  const rid=/^room:(.+)$/.exec(it.id||"");const room=rid&&MAPV.spec&&(MAPV.spec.rooms||[]).find(r=>String(r.id)===rid[1]);
  if(room){const p=mapToS(room.x-room.w/2,room.z-room.d/2);g.strokeRect(p[0]-1.5,p[1]-1.5,room.w*MAPV.view.s+3,room.d*MAPV.view.s+3)}
}
function mapOverlay(C){
  const g=mapCtx,s=MAPV.view.s;mapSt.hits=[];
  const to=route&&route.to&&route.to.w===MAPV.w?route.to:null,pk=mapSt.pick&&mapSt.pick.w===MAPV.w?mapSt.pick:null;
  mapOutline(C,to);if(pk&&(!to||pk.id!==to.id))mapOutline(C,pk);
  const leg=mapLeg(),gl=leg&&mapGuideLeg(mapSt.li);
  if(leg&&leg.pts.length>1){
    const lw=clamp(.45*s,4,12);g.lineJoin="round";g.lineCap="round";
    const path=()=>{g.beginPath();leg.pts.forEach((p,i)=>{const q=mapToS(p[0],p[1]);if(i)g.lineTo(q[0],q[1]);else g.moveTo(q[0],q[1])})};
    path();g.strokeStyle=C.ground;g.lineWidth=lw+5;g.stroke();path();g.strokeStyle=C.accent;g.lineWidth=lw;g.stroke();
    // little chevrons inside the line show the way to go
    if(lw>=6){let sm=[];try{sm=NAV.sample(leg.pts,Math.max(52,7*s)/s,Math.max(30,4*s)/s)}catch(_){}
      g.strokeStyle=C.onAcc;g.lineWidth=2;g.globalAlpha=.85;
      for(const c of sm.slice(0,400)){const p=mapToS(c.x,c.z),dx=-Math.sin(c.a),dy=-Math.cos(c.a),k=lw*.32;g.beginPath();g.moveTo(p[0]-dx*k-dy*k,p[1]-dy*k+dx*k);g.lineTo(p[0]+dx*k,p[1]+dy*k);g.lineTo(p[0]-dx*k+dy*k,p[1]-dy*k-dx*k);g.stroke()}
      g.globalAlpha=1}
    g.lineCap="butt";
    const p0=mapToS(leg.pts[0][0],leg.pts[0][1]),e=leg.pts[leg.pts.length-1],pe=mapToS(e[0],e[1]);
    // where this leg starts: your car, else a ring
    if(mapSt.li===0&&mapSt.from==="here"&&mapSt.here&&mapSt.here.w===MAPV.w)mapArrowAt(C,mapSt.here.x,mapSt.here.z,mapSt.here.a);
    else{g.beginPath();g.arc(p0[0],p0[1],8,0,2*Math.PI);g.fillStyle=C.ground;g.fill();g.lineWidth=4;g.strokeStyle=C.accent;g.stroke()}
    // the numbered steps; the leg's end: the destination pin, or the elevator / door you take next (tap it for the next floor)
    const steps=gl?gl.steps:[];
    for(const st of steps){if(st.k==="arrive"||st.k==="elev"||st.k==="exit"||st.k==="enter"||!st.at)continue;const q=mapToS(st.at[0],st.at[1]),o=st.k==="start"?15:0; // (a start badge sits beside the start marker)
      mapBadge(C,q[0]+o,q[1]-o,st.n,st.n===mapSt.hi)}
    const endSt=steps.length?steps[steps.length-1]:null;
    if(leg.end.kind==="dest"){mapPin(C,pe[0],pe[1]);const nm=route.to?route.to.name:"";if(nm){mapSt.hits.push(Object.assign(mapPill(C,pe[0],pe[1]-36,(endSt&&endSt.k==="arrive"?endSt.n+" · ":"")+nm,{stripe:C.accent}),{act:"dest"}))}}
    else{
      g.beginPath();g.arc(pe[0],pe[1],9,0,2*Math.PI);g.fillStyle=C.accent;g.fill();g.lineWidth=3;g.strokeStyle=C.ground;g.stroke();
      const nx=route.plan.legs[mapSt.li+1],txt=(endSt&&endSt.short)||leg.end.label||"Next";
      mapSt.hits.push(Object.assign(mapPill(C,pe[0],pe[1]-14,(endSt?endSt.n+" · ":"")+txt+(nx?"  ›":""),{bg:C.accent,fg:C.onAcc}),{act:"next"}));
    }
  }else if(to&&route&&route.plan){ // this floor isn't on the route (browsing): still show where they are
    const q=mapToS(to.x,to.z);mapPin(C,q[0],q[1]);mapSt.hits.push(Object.assign(mapPill(C,q[0],q[1]-36,to.name,{stripe:C.accent}),{act:"dest"}));
  }
  if(mapSt.here&&mapSt.here.w===MAPV.w&&!(leg&&mapSt.li===0&&mapSt.from==="here"))mapArrowAt(C,mapSt.here.x,mapSt.here.z,mapSt.here.a);
  if(pk&&(!to||pk.id!==to.id)){const q=mapToS(pk.x,pk.z);mapPin(C,q[0],q[1])}
}

/* ---------- which floor is on screen ---------- */
function mapShow(w,fit){
  if(!DATA)return;if(w!=="campus"&&!DATA.floors[w])w=WKEY;
  const camp=w==="campus",m=camp?extModel():modelFor(w);
  MAPV.w=w;MAPV.kind=camp?"campus":"floor";MAPV.model=m||null;MAPV.spec=camp?null:mapSpec(w);
  mapEnsurePainter();if(!camp&&m)mapPaint.seed(m);
  mapRenderTabs();mapEditLink();
  $("mapCv").setAttribute("aria-label",(camp?"Map of the campus outside":"Floor map of "+floorName(w))+(route&&route.guide&&route.guide.summary?". "+route.guide.summary:""));
  if(fit)mapFit();else mapInval();
}
function mapShowLeg(li,fit){
  if(!route||!route.plan)return;const L=route.plan.legs;li=clamp(li|0,0,L.length-1);mapSt.li=li;
  mapShow(L[li].w,false);if(fit)mapFitLeg();else mapInval();mapMarkSteps();
}
// a floor (or the outside) without changing the route: from the floor tabs, search results for a floor, a building outside
function mapBrowse(w,fit){
  const L=route&&route.plan?route.plan.legs:[],li=L.findIndex(l=>l.w===w);
  if(li>=0){mapShowLeg(li,fit);return}
  mapSt.li=-1;mapShow(w,fit!==false);
}
// the tabs over the map: the route's floors in order, or (no route) this building's floors and the outside
function mapRenderTabs(){
  const box=$("mapTabs"),fk=box.contains(document.activeElement)?document.activeElement.dataset.k:null;box.innerHTML="";
  const tb=(k,text,small,on,fn,title)=>{const b=document.createElement("button");b.type="button";b.className="tb";b.dataset.k=k;b.append(text);if(small){const s=document.createElement("small");s.textContent=small;b.appendChild(s)}
    if(title)b.title=title;b.setAttribute("aria-current",on?"true":"false");b.onclick=()=>{fn();mapSt.browsed=true};box.appendChild(b);return b};
  if(route&&route.plan){
    box.setAttribute("aria-label","The route, floor by floor");
    const L=route.plan.legs;let k=0;
    L.forEach((l,i)=>{if(l.len<.5&&!(l.end.kind==="dest"))return;k++;const nm=l.w==="campus"?"Outside":floorShort(l.w);
      tb("leg"+i,`${k} · ${nm} `,mapDist(l.len),i===mapSt.li,()=>{mapShowLeg(i,true);mapSay(mapLegSay(i))},l.w==="campus"?"Outside":floorName(l.w))});
  }else{
    box.setAttribute("aria-label","Floors");
    const bs=DATA.campus.buildings,cur=MAPV.w==="campus"?null:CAMPUS.parseKey(MAPV.w),b=cur?bldg(cur.b):null,ks=new Set(floorKeys());
    if(bs.length>1)for(const x of bs){const same=!!b&&x.id===b.id,k=CAMPUS.key(x.id,cur?Math.min(cur.f,x.floors):1);tb("b"+x.id,x.short||x.name,"",same,()=>mapBrowse(ks.has(k)?k:CAMPUS.key(x.id,1),true),x.name)}
    if(bs.length>1&&b){const sp=document.createElement("span");sp.className="sep";sp.setAttribute("aria-hidden","true");box.appendChild(sp)}
    if(b)for(let f=1;f<=b.floors;f++){const k=CAMPUS.key(b.id,f);if(!ks.has(k))continue;tb("f"+k,f+"F","",k===MAPV.w,()=>mapBrowse(k,true),`${b.name} · Floor ${f}`)}
    tb("out","Outside","",MAPV.w==="campus",()=>mapBrowse("campus",true));
  }
  if(fk){const b=box.querySelector(`button[data-k="${CSS.escape(fk)}"]`)||box.querySelector('button[aria-current="true"]');if(b)b.focus({preventScroll:true})} // (rebuilt: focus stays on the tab you pressed)
}

/* ---------- from where ---------- */
function mapFromOptions(){
  const sel=$("mFrom"),opts=[];
  if(mapSt.here)opts.push(["here",`Where you are (${floorShort(mapSt.here.w)})`]);
  if(myDesk)opts.push(["desk","My desk ("+floorShort(myDesk.w)+")"]);
  for(const b of DATA.campus.buildings)if(modelFor(CAMPUS.key(b.id,1)))opts.push(["door:"+b.id,b.name+" entrance"]);
  // the route on screen started somewhere else (planned in 3D): that start is a choice too, and the one shown, so the steps match
  const same=(a,b)=>!!a&&!!b&&a.w===b.w&&Math.hypot(a.x-b.x,a.z-b.z)<.5;let startV="";
  if(mapSt.start){const hit=opts.find(o=>same(mapFromObj(o[0]),mapSt.start));if(hit)startV=hit[0];else{opts.unshift(["start",`Where the route starts (${floorShort(mapSt.start.w)})`]);startV="start"}}
  sel.innerHTML="";for(const[v,t]of opts){const o=document.createElement("option");o.value=v;o.textContent=t;sel.appendChild(o)}
  const has=v=>opts.some(o=>o[0]===v),saved=store.get("rc-from"),wb=bldgOfKey(WKEY!=="campus"?WKEY:(store.get("rc-world")||""));
  mapSt.from=mapSt.here?"here":startV||(has(saved)?saved:myDesk?"desk":wb&&has("door:"+wb.id)?"door:"+wb.id:(opts[0]?opts[0][0]:""));
  sel.value=mapSt.from;mapSt.deskKey=myDesk?myDesk.w+"|"+myDesk.id:"";
}
// your desk became known (or changed) while the map is open: offer it, and use it if nothing else was chosen
function mapDeskChanged(){
  if(!mapOpen||!DATA||(myDesk?myDesk.w+"|"+myDesk.id:"")===mapSt.deskKey)return;
  const fv=mapSt.from;mapFromOptions();if(mapSt.fromChosen&&[...$("mFrom").options].some(o=>o.value===fv)){mapSt.from=fv;$("mFrom").value=fv}
  if(mapSt.from!==fv&&mapSt.dest&&route)mapPick(mapSt.dest,true);
}
// a "from" choice as a route start {w, x, z, a (your heading, or null), label (for the first step)}
function mapFromObj(v){
  if(v==="here"&&mapSt.here)return Object.assign({},mapSt.here);
  if(v==="start"&&mapSt.start)return Object.assign({},mapSt.start);
  if(v==="desk"&&myDesk)return{w:myDesk.w,x:myDesk.x,z:myDesk.z,a:null,label:"your desk"};
  const d=/^door:(.+)$/.exec(v||"");
  if(d){const b=bldg(d[1]),k=b&&CAMPUS.key(b.id,1),m=k&&modelFor(k);
    if(m){const ex=m.exit;if(ex&&isFinite(ex.x)){const a=(ex.a||0)+Math.PI;return{w:k,x:ex.x-Math.sin(a)*1.9,z:ex.z-Math.cos(a)*1.9,a,label:`the ${b.name} entrance`}} // where you stand coming in (goInside)
      const sp=m.spawn||{x:0,z:0,a:0};return{w:k,x:sp.x,z:sp.z,a:sp.a||0,label:`the ${b.name} lobby`}}}
  return null;
}
$("mFrom").addEventListener("change",e=>{mapSt.from=e.target.value;mapSt.fromChosen=true;if(!/^(here|start)$/.test(mapSt.from))store.set("rc-from",mapSt.from);const d=mapSt.dest||(route&&route.to);if(d)mapPick(d,true)});

/* ---------- where to: search, surprise, tap a place ---------- */
const mq=$("mq"),mres=$("mres");let mList=[],mSel=-1;
function renderMres(list,msg){
  mres.innerHTML="";mList=list;mSel=-1;mq.removeAttribute("aria-activedescendant");
  list.forEach((it,i)=>{const li=document.createElement("li"),b=document.createElement("button");li.setAttribute("role","presentation");b.type="button";b.setAttribute("role","option");b.id="mr"+i;b.setAttribute("aria-selected","false");b.tabIndex=-1;
    const n=document.createElement("span");n.className="rn";n.textContent=it.name;const kl=it.kind==="floor"?"Floor":it.kind==="outside"?"":KIND_LABEL(it);if(kl){const k=document.createElement("span");k.className="kd";k.textContent=kl;n.appendChild(k)}
    const m=document.createElement("span");m.className="rm";m.textContent=it.sub||"";b.append(n,m);b.onclick=()=>mapPick(it);li.appendChild(b);mres.appendChild(li)});
  const mm=$("mresMsg");mm.textContent=msg||"";mm.hidden=!msg;if(msg)mapSay(msg);
  mq.setAttribute("aria-expanded",String(!!list.length));
}
mq.addEventListener("input",()=>{const v=mq.value.trim();if(!v){renderMres([]);return}const h=whereSearch(v);renderMres(h,h.length?"":`Nothing matches “${v}”. Try a first name, a team, “kitchen” or “floor 2”.`)});
// phones: typing gets the whole sheet; leaving the panel without picking anything gives the map its room back
let mapPicked=0;
mq.addEventListener("focus",()=>{if(innerWidth<=760&&!(innerHeight<=520))mapSheet("full")});
$("mapSide").addEventListener("focusout",()=>{const t=mapPicked;setTimeout(()=>{if(mapOpen&&t===mapPicked&&$("mapSide").dataset.sheet==="full"&&!$("mapSide").contains(document.activeElement))mapSheet("half")},250)});
mq.addEventListener("keydown",e=>{
  if(e.isComposing||e.keyCode===229)return; // (an IME's Enter commits the typing, it doesn't pick)
  if(e.key==="ArrowDown"||e.key==="ArrowUp"){if(!mList.length)return;e.preventDefault();mSel=(mSel+(e.key==="ArrowDown"?1:-1)+mList.length)%mList.length;mres.querySelectorAll("button[role=option]").forEach((b,i)=>b.setAttribute("aria-selected",String(i===mSel)));mq.setAttribute("aria-activedescendant","mr"+mSel);const b=$("mr"+mSel);b&&b.scrollIntoView({block:"nearest"})}
  else if(e.key==="Enter"){e.preventDefault();const it=mList[mSel>=0?mSel:0];if(it)mapPick(it)}
});
function mapSay(t){const r=$("mapSr");r.textContent="";setTimeout(()=>{r.textContent=t},30)}
// plan the route to a place from the chosen start, show its first floor and the steps
function mapPick(it,keepView){
  if(!it)return false;mapSt.browsed=true;mapPicked++;mapPopHide();mq.value="";renderMres([]);
  if(document.body.classList.contains("touch")&&document.activeElement===mq)mq.blur(); // (phones: the keyboard would cover the steps)
  if(it.kind==="floor"||it.kind==="outside"){mapSt.pick=null;mapBrowse(it.w,true);mapSay(it.w==="campus"?"Showing the campus outside":"Showing "+floorName(it.w));return true}
  const from=mapFromObj(mapSt.from);
  if(!from){toast("Choose where you're starting from first.");return false}
  mapSt.pick=null;mapSt.hi=-1;mapSt.dest=it;const was=MAPV.w;
  const ok=routeTo(it,true,from);
  if(!ok){mapRenderRoute();mapShow(it.w,true);mapSt.pick=it;mapInval();const t=`Couldn't find a way to ${it.name} from ${from.label||"here"}.`;toast(t);mapSay(t);return false}
  const li=mapFirstLeg();mapRenderRoute();mapShowLeg(li,!keepView||route.plan.legs[li].w!==was);
  if(innerWidth<=760&&!(innerHeight<=520))mapSheet("half");
  const G=route.guide;mapSay(`Route to ${it.name}. ${G&&G.summary?G.summary+".":plural(G&&G.steps?G.steps.length:0,"step")+"."}`);
  return true;
}
function mapSurprise(){
  const idx=buildIndex().filter(x=>x.w!=="campus");if(!idx.length){toast("Nothing to pick yet: no people or rooms on any floor.");return}
  const f=mapFromObj(mapSt.from)||{w:"",x:0,z:0},far=x=>x.w!==f.w||Math.hypot(x.x-f.x,x.z-f.z)>8;
  const ppl=idx.filter(x=>x.kind==="desk"&&far(x)),rooms=idx.filter(x=>x.kind!=="desk"&&far(x));
  const pool=Math.random()<.7&&ppl.length?ppl:rooms.length?rooms:ppl.length?ppl:idx,it=pool[Math.floor(Math.random()*pool.length)];
  if(mapPick(it))toast(it.kind==="desk"?`Surprise! Go say hi to ${it.name}${it.team?" ("+it.team+")":""}`:`Surprise! Head to ${it.name}`);
}
$("mSurp").onclick=mapSurprise;
// what's under a tap: a person's desk, a room or another place on this floor; a building outside
function mapHitTest(px,py){
  const w=mapToW(px,py),m=MAPV.model;if(!m)return null;
  if(MAPV.kind==="campus"){
    for(const b of m.buildings||[])if(Math.abs(w[0]-b.x)<=b.w/2&&Math.abs(w[1]-b.z)<=b.d/2)return{building:b};
    let best=null,bd=Math.max(3,14/MAPV.view.s);for(const it of buildIndex())if(it.w==="campus"){const d=Math.hypot(it.x-w[0],it.z-w[1]);if(d<bd){bd=d;best=it}}
    return best;
  }
  const idx=buildIndex().filter(x=>x.w===MAPV.w),tol=Math.max(.15,6/MAPV.view.s);
  // desks first (they sit inside rooms and team areas)
  let best=null,bd=Infinity;
  (m.desks||[]).forEach((d,i)=>{if(d.person<0)return;const dx=w[0]-d.x,dz=w[1]-d.z,c=Math.cos(d.a||0),s=Math.sin(d.a||0),lx=dx*c-dz*s,lz=dx*s+dz*c,hw=(d.w||1.6)/2+tol,hd=(d.dd||.8)/2+tol;
    if(Math.abs(lx)<=hw&&Math.abs(lz)<=hd){const e=Math.hypot(dx,dz);if(e<bd){bd=e;best=i}}});
  if(best!=null){const it=idx.find(x=>x.kind==="desk"&&x.di===best);if(it)return it}
  // places with a point (kitchen, restrooms...) close by
  let near=null,nd=Math.max(1.2,10/MAPV.view.s);for(const it of idx){if(it.kind==="desk")continue;const d=Math.hypot(it.x-w[0],it.z-w[1]);if(d<nd){nd=d;near=it}}
  if(near)return near;
  // a room you tapped inside
  for(const r of (MAPV.spec&&MAPV.spec.rooms)||[]){if(r.type==="open")continue;if(Math.abs(w[0]-r.x)<=r.w/2&&Math.abs(w[1]-r.z)<=r.d/2){const it=idx.find(x=>x.id==="room:"+r.id);if(it)return it}}
  return null;
}
function mapTap(px,py){
  for(const h of mapSt.hits)if(px>=h.x0&&px<=h.x1&&py>=h.y0&&py<=h.y1){if(h.act==="next"){mapShowLeg(mapSt.li+1,true);mapSay(mapLegSay(mapSt.li));return}if(h.act==="dest"&&route&&route.to){mapPopShow(route.to);return}}
  const hit=mapHitTest(px,py);
  if(hit&&hit.building){const k=CAMPUS.key(hit.building.id,1);if(DATA.floors[k]){mapSt.browsed=true;mapBrowse(k,true);mapSay("Showing "+floorName(k))}return}
  if(hit)mapPopShow(hit);else{mapPopHide();mapInval()}
}
function mapPopShow(it){
  mapSt.pick=it;$("mPopN").textContent=it.name;$("mPopM").textContent=it.sub||floorName(it.w);
  const same=route&&route.to&&route.to.id===it.id&&route.to.w===it.w;$("mPopGo").textContent=same?"Show the steps":"Directions";
  $("mPop").hidden=false;
  // the card sits low on the map: if it would cover the place, slide the map up a little
  if(it.w===MAPV.w){const q=mapToS(it.x,it.z),cr=$("mPop").getBoundingClientRect(),sr=$("mapStage").getBoundingClientRect(),top=cr.top-sr.top-34;
    if(q[1]>top){MAPV.view={cx:MAPV.view.cx,cz:MAPV.view.cz+(q[1]-top)/MAPV.view.s,s:MAPV.view.s};mapSt.atFit=false}}
  mapInval();
}
function mapPopHide(){if(!$("mPop").hidden)$("mPop").hidden=true;mapSt.pick=null}
$("mPopGo").onclick=()=>{const it=mapSt.pick;if(!it)return;if(route&&route.to&&route.to.id===it.id&&route.to.w===it.w){mapPopHide();mapSheet("half");const s=$("mSteps").querySelector("button");if(s)s.focus();return}mapPick(it,false)};
$("mPopX").onclick=()=>{mapPopHide();mapInval();$("mapCv").focus({preventScroll:true})};

/* ---------- the steps ---------- */
const MAP_GLYPH={
  turn:'<svg viewBox="0 0 20 22" aria-hidden="true"><path d="M10 19V5M4.5 10.5L10 5l5.5 5.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  elev:'<svg viewBox="0 0 20 22" aria-hidden="true"><rect x="3" y="2.5" width="14" height="17" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M7 9.5l3-3 3 3M7 13l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  door:'<svg viewBox="0 0 20 22" aria-hidden="true"><path d="M4 20V3h9v17M13 3l3 2v15M10 12h.01" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  arrive:'<svg viewBox="0 0 20 22" aria-hidden="true"><path d="M10 20.5s-6.5-6.6-6.5-11a6.5 6.5 0 0113 0c0 4.4-6.5 11-6.5 11z" fill="currentColor"/><circle cx="10" cy="9.5" r="2.4" fill="var(--ground)"/></svg>'};
function mapStepGlyph(st){
  if(st.k==="elev")return MAP_GLYPH.elev;if(st.k==="exit"||st.k==="enter")return MAP_GLYPH.door;if(st.k==="arrive"||st.k==="here")return MAP_GLYPH.arrive;
  const d=isFinite(st.deg)?st.deg:0;return MAP_GLYPH.turn.replace("<svg ",`<svg style="transform:rotate(${Math.round(d)}deg)" `);
}
function mapRenderRoute(){
  const box=$("mRoute"),has=!!(route&&route.plan&&route.to);box.hidden=!has;$("mHint").hidden=has;
  const steps=$("mSteps");steps.innerHTML="";if(!has){mapRenderTabs();return}
  const G=route.guide;$("mTo").textContent=route.to.name;
  $("mSum").textContent=G&&G.summary?G.summary:`${mapDist(route.plan.len)}${route.to.w!==(route.from&&route.from.w)?" · on "+floorName(route.to.w):""}`;
  const onFoot=route.to.w===(route.from&&route.from.w)&&route.plan.len<4;$("mDrive").hidden=onFoot;
  if(!G||!G.legs){mapRenderTabs();return}
  stepsInto(steps,mapStepFocus);
  mapRenderTabs();mapMarkSteps();
}
// the steps, a section per part of the way (its place and length over its steps); onStep(st) when one is picked. onLeg(li)
// (the 3D route view) makes each part's name a button too: it shows that whole part.
function stepsInto(box,onStep,onLeg){
  box.innerHTML="";const G=route&&route.guide;if(!G||!G.legs)return;
  for(const gl of G.legs){if(!gl.steps||!gl.steps.length)continue;
    const sec=document.createElement("section"),h=document.createElement("h3"),a=document.createElement(onLeg?"button":"span"),b=document.createElement("span");
    a.textContent=legName(gl.li);b.textContent=gl.len>=.5?mapDist(gl.len):"";h.append(a,b);sec.appendChild(h);
    if(onLeg){a.type="button";a.title="All of this part of the way";a.onclick=()=>onLeg(gl.li)}
    const ol=document.createElement("ol");
    for(const st of gl.steps){const li=document.createElement("li"),bt=document.createElement("button");bt.type="button";bt.dataset.n=st.n;
      const sn=document.createElement("span");sn.className="sn";sn.textContent=st.n;sn.setAttribute("aria-hidden","true");
      const sa=document.createElement("span");sa.className="sa";sa.innerHTML=mapStepGlyph(st);
      const tx=document.createElement("span");tx.className="st";tx.textContent=st.text;if(st.sub){const sm=document.createElement("small");sm.textContent=st.sub;tx.appendChild(sm)}
      bt.setAttribute("aria-label",`Step ${st.n}: ${st.text}${st.sub?". "+st.sub:""}`);
      bt.append(sn,sa,tx);bt.onclick=()=>onStep(st);li.appendChild(bt);ol.appendChild(li)}
    sec.appendChild(ol);box.appendChild(sec)}
}
function mapMarkSteps(){$("mSteps").querySelectorAll("button[data-n]").forEach(b=>{if(+b.dataset.n===mapSt.hi)b.setAttribute("aria-current","step");else b.removeAttribute("aria-current")})}
// a step in the list: show its floor and center on it
function mapStepFocus(st){
  if(innerWidth<=760&&innerHeight>520&&$("mapSide").dataset.sheet==="full"){mapSheet("half");mapResize()} // (phones: the full sheet hides the map)
  mapSt.hi=st.n;if(st.li!==mapSt.li)mapShowLeg(st.li,false);
  const L=route&&route.plan&&route.plan.legs[st.li],at=st.at||(L&&L.pts.length?L.pts[L.pts.length-1]:null);
  if(at)mapCenterOn(at[0],at[1],Math.max(MAPV.view.s,Math.min(30,mapFitS()*3)));
  mapMarkSteps();mapInval();
}
const mapLegSay=li=>{const gl=mapGuideLeg(li);return gl?`${legName(li)}: ${(gl.steps||[]).map(s=>s.text).join(". ")}`:""};
function mapStepLeg(d){const i=rvLegBy(mapSt.li,d);if(i<0)return;mapShowLeg(i,true);mapSay(mapLegSay(i))}
// × or X: focus that was on the route goes to the search (phones: the map's heading, so no keyboard pops up)
function mapClear(){const f=$("mRoute").contains(document.activeElement);clearRoute();mapSt.li=-1;mapSt.hi=-1;mapSt.dest=null;mapSt.browsed=true;mapRenderRoute();mapShow(MAPV.w,false);mapSay("Route cleared");
  if(f){if(document.body.classList.contains("touch"))$("mapH").focus({preventScroll:true});else mq.focus({preventScroll:true})}}
$("mClr").onclick=mapClear;
// the floor on screen in the floor editor: editors of the page edit it; a coworker sends a suggestion (it stays on the map)
function mapEditLink(){const b=$("mEdit"),ok=MAPV.kind==="floor"&&!!DATA.floors[MAPV.w]&&(canSetup||(!!db&&!!myId));b.hidden=!ok;if(ok)b.textContent=canSetup?"Edit this floor":"Suggest a change to this floor";$("mSetup").hidden=!canSetup}
$("mSetup").onclick=()=>openSetup(); // Set up opens over the map (and comes back to it)
$("mEdit").onclick=()=>{const k=MAPV.w;if(!DATA.floors[k])return;if(canSetup)openEditor(k,{fromMap:true});else openSuggest(k)};

/* ---------- into 3D ---------- */
// the heading along the first few meters of a leg (the way the car should face at the start)
function legYaw(l,fb){const p=l&&l.pts;if(!p||!p.length)return fb||0;for(let i=1;i<p.length;i++){const dx=p[i][0]-p[0][0],dz=p[i][1]-p[0][1];if(Math.hypot(dx,dz)>1.2)return Math.atan2(-dx,-dz)}return fb||0}
// Drive it: start the route in 3D, at its start (on its first floor), with the arrows on the floor
function mapGo(){
  const m="drive";if(fly||trans)return;
  if(!route||!route.plan||!route.plan.legs.length){closeMap("3d");return}
  if(run||race){toast(`Finish or cancel the ${race?"race":"coffee run"} first (Enter)`);return}
  const L=route.plan.legs,l0=L[0],p0=l0.pts&&l0.pts[0];if(!p0){closeMap("3d");return}
  // face the way the first step assumes (the heading the route was planned with: "Turn around" means you face in); with none
  // known (from your desk), along the route
  const a0=route.from&&Number.isFinite(route.from.a)?route.from.a:legYaw(l0,0),stay=mapSt.from==="here"&&mapSt.opened===m&&mode===m&&l0.w===WKEY;
  closeMap("go");
  const first=route.guide&&route.guide.steps&&route.guide.steps[0];
  const hint=()=>{if(first){toast(first.text);route.said=first.n}}; // (the status line then doesn't say it again)
  route.hint=0;route.tr=null;route.offT=0;route.last=performance.now();route.arrived=false;
  if(stay){routeVisuals();hint();return} // you're already at the start, as you were
  if(l0.w!==WKEY){goWorld(l0.w,{mode:m,at:{x:p0[0],z:p0[1],a:a0}}).then(ok=>{if(ok){syncLeg();routeVisuals();hint()}});return}
  spawnNear(p0[0],p0[1],a0);
  // already driving (the map covered the 3D): cut straight to the car at the start, rather than gliding across the floor through walls
  if(mode===m){me.camH=me.h;camYawOff=0;fly=null;document.body.dataset.fly="0";poseFor(m,camPos,camLook);camera.fov=fovFor(m);stopKeys()}else flyTo(m,1.6);
  syncLeg();routeVisuals();hint();
}
// See it in 3D: the route view, on the part of the way on screen here
function mapSee3D(){
  const leg=mapLeg()||(route&&route.plan?route.plan.legs[mapFirstLeg()]:null);
  if(!leg){closeMap("3d");return}
  if(run||race){toast(`Finish or cancel the ${race?"race":"coffee run"} first (Enter)`);return}
  closeMap("go");rvOpen(route.plan.legs.indexOf(leg));
}
$("mDrive").onclick=()=>mapGo();
$("mSee").onclick=mapSee3D;
$("m3dB").onclick=()=>closeMap("3d");
$("mPlay").onclick=()=>closeMap("3d");
$("mMapB").onclick=mapFitView;
$("m3dNext").addEventListener("change",e=>{store.set("rc-start",e.target.checked?"3d":"map");toast(e.target.checked?"Next time the page opens in 3D. G brings the map back.":"Next time the page opens on this map.")});
/* ---------- See it in 3D: the route view ---------- */
// The 3D overview with the route's steps beside it (#rv; the start card steps aside). Back / Next (or the arrow keys, or a step
// in the list) show each step where it happens: the camera behind you the way you'd be going, the step's words on a label
// there. The label on the door or elevator at the end of a part (or simply the next step) goes on through to the next floor.
// Drive it starts the route; Back to map, × and Esc leave. rv: {n: the step on screen (0: the whole part), li: the part on screen}
let rv=null;
const rvSteps=()=>(route&&route.guide&&route.guide.steps)||[];
// the next (d 1) or previous (d -1) part of the way worth showing (an elevator ride or a door has no length of its own), or -1
function rvLegBy(li,d){if(!route||!route.plan)return-1;const L=route.plan.legs;for(let i=li+d;i>=0&&i<L.length;i+=d)if(L[i].len>=.5||L[i].end.kind==="dest")return i;return-1}
// the part to open on: this floor's part when it has a length or ends at the place, else the route's first one worth showing
function rvStartLeg(){const L=route.plan.legs,i=L.findIndex(l=>l.w===WKEY&&(l.len>=.5||l.end.kind==="dest"));return i>=0?i:mapFirstLeg()}
function rvOpen(li){
  if(!route||!route.plan||!route.plan.legs.length)return;
  const L=route.plan.legs;if(!(li>=0&&li<L.length))li=rvStartLeg();
  rv={n:0,li,r:route,redo:false};document.body.dataset.rview="1";$("rv").hidden=false;closeTimes();
  $("rvKeys").textContent=document.body.classList.contains("touch")?"Drag to turn the view, two fingers to move and zoom. Tap the label on a door or elevator to go through.":"← → step through, Esc closes. Drag to turn the view; right-drag or Shift-drag moves it, the wheel zooms. Click the label on a door or elevator to go through.";
  if($("panel").classList.contains("open"))closeFind();
  rvRender();rvShowLeg(li);
  $("rvTo").focus({preventScroll:true}); // keyboard and screen reader users land on the card
}
// quiet: closed by something else (driving off, another world, the route gone). A step's close-up never stays on as the overview.
function rvClose(quiet){
  if(!rv)return;const wasStep=rv.n>0,had=$("rv").contains(document.activeElement);
  rv=null;document.body.dataset.rview="0";
  if(had)document.activeElement.blur();
  $("rv").hidden=true;stepMark(null);
  if(wasStep){if(!quiet&&mode==="overview"&&curLeg())ovFrameRoute();else{ov.zoom=1;ov.e=.95}}
  if(!quiet&&mode==="overview"){if(had)$("go").focus({preventScroll:true});if(route&&route.plan)toast("The route stays on. Let's go drives it, G shows the map.")}
}
// on to part li's floor (through the fade when it's another one), then do(): the overview, with that part's ribbon
function rvWorld(li,dn){
  const l=route&&route.plan&&route.plan.legs[li];if(!l||trans)return;
  const go=()=>{const l2=rv&&route&&route.plan&&route.plan.legs[li];if(!l2||l2.w!==WKEY)return;route.li=li;if(mode!=="overview")flyTo("overview");dn()}; // (the route may have changed during the fade)
  if(l.w===WKEY){go();return}
  goWorld(l.w,{mode:"overview"}).then(ok=>{if(ok)go()});
}
function rvShowLeg(li){
  if(!rv||li<0||trans)return;rv.li=li;rv.n=0;stepMark(null);rvMark();
  rvWorld(li,()=>{ovFrameRoute();rvSay(`${legName(li)}, all of it`)});
}
function rvStep(n){
  const st=rvSteps()[n-1];if(!rv||!st||trans)return;
  rv.n=n;rv.li=st.li;rvMark();
  rvWorld(st.li,()=>{rvFrameStep(st);rvSay(`Step ${st.n}: ${st.text}`)});
}
// a step seen from behind the way you're going there (into a turn: the way you come in, so its left and right are yours)
function rvFrameStep(st){
  const L=route.plan.legs[st.li],at=st.at||(L&&L.pts.length?L.pts[L.pts.length-1]:null);if(!at)return;
  let a=null;
  if(Number.isFinite(st.head)){let b=st.head;if(st.k==="turn"&&Number.isFinite(st.deg))b-=st.deg;a=-b*Math.PI/180}
  else{
    const p=(L&&L.pts)||[],e=p[p.length-1];for(let i=p.length-2;i>=0&&a===null;i--){const dx=e[0]-p[i][0],dz=e[1]-p[i][1];if(Math.hypot(dx,dz)>.3)a=Math.atan2(-dx,-dz)}
    const q=a===null&&route.plan.legs[st.li+1]&&route.plan.legs[st.li+1].pts;
    if(q&&q.length>1)for(let i=1;i<q.length&&a===null;i++){const dx=q[i][0]-q[0][0],dz=q[i][1]-q[0][1];if(Math.hypot(dx,dz)>.3)a=Math.atan2(-dx,-dz)}
  }
  if(a!==null)ov.a+=angDiff(ov.a,a); // (none at all: the view keeps its turn)
  ov.e=.95;ov.tx=at[0];ov.tz=at[1];
  ov.zoom=clamp((WKIND==="campus"?30:14)/ovBaseD(),.1,1);ov.lastUser=performance.now();
  routeVisuals();stepMark(st);
}
// Back / Next: from the whole part, Next is its first step and Back the step before it; at step 1, Back shows the whole part
function rvStepBy(d){
  if(!rv)return;const S_=rvSteps();if(!S_.length)return;
  if(rv.n===0){let i=-1;if(d>0)i=S_.findIndex(s=>s.li>=rv.li);else for(let k=S_.length-1;k>=0;k--)if(S_[k].li<rv.li){i=k;break}if(i>=0)rvStep(i+1);return}
  const n=rv.n+d;if(n<1){rvShowLeg(S_[0].li);return}if(n<=S_.length)rvStep(n);
}
// a door or elevator label on the ribbon (the part route.li): on to the next part of the way, or back to the one before
// (going step by step: the next part's first step, or the part before's last step; else that whole part)
function rvTag(act){
  if(!route||!route.plan)return;const li=rvLegBy(route.li,act==="next"?1:-1);if(li<0)return;
  if(!rv){rvOpen(li);return}
  if(rv.n>0){const S_=rvSteps(),i=act==="next"?S_.findIndex(s=>s.li===li):(()=>{for(let k=S_.length-1;k>=0;k--)if(S_[k].li===li)return k;return-1})();if(i>=0){rvStep(i+1);return}}
  rvShowLeg(li);
}
function rvTagTip(act){if(!route||!route.plan)return"";const li=rvLegBy(route.li,act==="next"?1:-1);return li<0?"":act==="next"?`On to ${legName(li)} ›`:`‹ Back to ${legName(li)}`}
function rvRender(){
  if(!rv||!route||!route.plan)return;const G=route.guide;
  if(rv.r!==route){ // a new route under the view (planned on the map or in Find, or again after the floors changed)
    const o=rv.r,same=!!(o&&o.to&&route.to)&&o.to.id===route.to.id&&o.to.w===route.to.w&&rv.n>0&&rv.n<=rvSteps().length;
    rv.r=route;stepMark(null);if(!same){rv.n=0;rv.li=rvStartLeg()}rv.redo=true; // (the same place again: the same step)
  }
  $("rvTo").textContent=route.to.name;
  $("rvSum").textContent=G&&G.summary?G.summary:mapDist(route.plan.len);
  stepsInto($("rvSteps"),st=>rvStep(st.n),li=>rvShowLeg(li));
  if(rv.n>rvSteps().length)rv.n=0;
  $("rvDrive").hidden=route.to.w===(route.from&&route.from.w)&&route.plan.len<4;
  rvMark();
  if(rv.redo&&!mapOpen&&!trans){rv.redo=false;if(rv.n>0)rvStep(rv.n);else rvShowLeg(rv.li)}
}
function rvMark(){
  if(!rv)return;const S_=rvSteps(),st=S_[rv.n-1];
  $("rvSteps").querySelectorAll("button[data-n]").forEach(b=>{if(+b.dataset.n===rv.n)b.setAttribute("aria-current","step");else b.removeAttribute("aria-current")});
  const cur=$("rvSteps").querySelector('[aria-current="step"]');if(cur)cur.scrollIntoView({block:"nearest"});
  $("rvPos").textContent=st?`Step ${st.n} of ${S_.length}`:`${legName(rv.li)} · all of it`;
  const pd=!(st||S_.some(s=>s.li<rv.li)),nd=st?st.n>=S_.length:!S_.some(s=>s.li>=rv.li),ae=document.activeElement;
  // a button about to switch off while it has the focus hands it on (to the other one, else the card's heading)
  if(pd&&ae===$("rvPrev"))(nd?$("rvTo"):$("rvNext")).focus({preventScroll:true});
  if(nd&&ae===$("rvNext"))(pd?$("rvTo"):$("rvPrev")).focus({preventScroll:true});
  $("rvPrev").disabled=pd;$("rvNext").disabled=nd;
}
function rvSay(t){const r=$("rvSr");r.textContent="";setTimeout(()=>{r.textContent=t},30)}
$("rvPrev").onclick=()=>rvStepBy(-1);
$("rvNext").onclick=()=>rvStepBy(1);
$("rvDrive").onclick=()=>mapGo();
$("rvMap").onclick=()=>openMap({});
$("rvX").onclick=()=>rvClose();
function mapSheet(s){$("mapSide").dataset.sheet=s;$("mGripT").textContent=s==="full"?"Show less of the directions":"Show more of the directions"}
$("mGrip").onclick=()=>{const s=$("mapSide").dataset.sheet;mapSheet(s==="half"?"full":s==="full"?"peek":"half")};
$("mZi").onclick=()=>mapZoomBy(1.4);
$("mZo").onclick=()=>mapZoomBy(1/1.4);
$("mFit").onclick=mapFitView;
$("bMap").onclick=()=>{if(mapOpen)closeMap("3d");else openMap({})};
$("mapwrap").addEventListener("click",()=>{if(!openMap({}))$("mapwrap").blur()}); // (refused mid-race: don't keep focus, Enter and Space steer)
$("mapwrap").addEventListener("keydown",e=>{if((e.key==="Enter"||e.key===" ")&&!mapOpen&&!run&&!race&&!fly&&!trans){e.preventDefault();e.stopPropagation();openMap({})}});

/* ---------- pointer: tap a place, drag to pan, wheel / pinch to zoom ---------- */
{const c=$("mapCv");
  const pos=e=>{const r=c.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]};
  c.addEventListener("pointerdown",e=>{
    if(e.button>1)return;try{c.setPointerCapture(e.pointerId)}catch(_){}
    const p=pos(e);mapPtrs.set(e.pointerId,p);
    if(mapPtrs.size===2){const[a,b]=[...mapPtrs.values()];const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];mapPinch={d:Math.hypot(a[0]-b[0],a[1]-b[1])||1,s:MAPV.view.s,w:mapToW(mid[0],mid[1])};mapDrag=null;return}
    mapDrag={x:p[0],y:p[1],cx:MAPV.view.cx,cz:MAPV.view.cz,moved:false,touch:e.pointerType==="touch",t0:performance.now()};
  });
  c.addEventListener("pointermove",e=>{
    if(!mapPtrs.has(e.pointerId))return;const p=pos(e);mapPtrs.set(e.pointerId,p);
    if(mapPinch&&mapPtrs.size>=2){const[a,b]=[...mapPtrs.values()],d=Math.hypot(a[0]-b[0],a[1]-b[1])||1,mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],s=mapClampS(mapPinch.s*d/mapPinch.d);
      MAPV.view={cx:mapPinch.w[0]-(mid[0]-MAPV.W/2)/s,cz:mapPinch.w[1]-(mid[1]-MAPV.H/2)/s,s};mapSt.atFit=false;mapInval();return}
    if(!mapDrag)return;const dx=p[0]-mapDrag.x,dy=p[1]-mapDrag.y;
    if(!mapDrag.moved&&Math.hypot(dx,dy)>(mapDrag.touch?8:4))mapDrag.moved=true;
    if(mapDrag.moved){MAPV.view={cx:mapDrag.cx-dx/MAPV.view.s,cz:mapDrag.cz-dy/MAPV.view.s,s:MAPV.view.s};mapSt.atFit=false;mapInval()}
  });
  const end=e=>{
    const had=mapPtrs.delete(e.pointerId);if(!had)return;
    if(mapPinch){if(mapPtrs.size<2)mapPinch=null;mapDrag=null;return}
    const d=mapDrag;mapDrag=null;if(e.type==="pointerup"&&d&&!d.moved&&performance.now()-d.t0<700){const p=pos(e);mapTap(p[0],p[1])}
  };
  c.addEventListener("pointerup",end);c.addEventListener("pointercancel",end);
  c.addEventListener("wheel",e=>{e.preventDefault();const p=pos(e);if(e.ctrlKey||Math.abs(e.deltaY)>=Math.abs(e.deltaX))mapZoomAt(p[0],p[1],Math.exp(-e.deltaY*(e.ctrlKey?.01:.0015)));else{MAPV.view={cx:MAPV.view.cx+e.deltaX/MAPV.view.s,cz:MAPV.view.cz,s:MAPV.view.s};mapSt.atFit=false;mapInval()}},{passive:false});
  c.addEventListener("dblclick",e=>{e.preventDefault();const p=pos(e);mapZoomAt(p[0],p[1],1.8)});
}

/* ---------- keys (game-4-ui's keydown hands every key here while the map is open) ---------- */
// typing: a text field (or the From list, whose letters pick an option); a checkbox or a button is not
const mapTyping=()=>{const a=document.activeElement;if(!a)return false;if(a.tagName==="INPUT")return!/^(checkbox|radio|button|submit|reset|range|color)$/i.test(a.type);return a.tagName==="TEXTAREA"||a.tagName==="SELECT"||a.isContentEditable};
function mapKey(e){
  const tp=mapTyping();
  if(e.key==="Escape"){
    if(mList.length){renderMres([]);return}
    if(tp&&document.activeElement===mq&&mq.value){mq.value="";renderMres([]);return}
    if(tp){document.activeElement.blur();return}
    if(!$("mPop").hidden){mapPopHide();mapInval();return}
    if(mapSt.opened!=="boot"){closeMap("3d");return}
    return;
  }
  if(e.key==="/"&&!tp){e.preventDefault();mq.focus();return}
  if(tp||e.ctrlKey||e.metaKey||e.altKey)return;
  const onCv=document.activeElement===$("mapCv");
  switch(e.key){
    case"g":case"G":e.preventDefault();if(!e.repeat)closeMap("3d");return;
    case"[":mapStepLeg(-1);return;
    case"]":mapStepLeg(1);return;
    case"+":case"=":mapZoomBy(1.4);return;
    case"-":case"_":mapZoomBy(1/1.4);return;
    case"0":mapFitView();return;
    case"x":case"X":if(route)mapClear();return;
    case"m":case"M":setMuted(!muted);toast(muted?"Sound off":"Sound on");return;
  }
  if(onCv&&/^Arrow/.test(e.key)){e.preventDefault();const k=60/MAPV.view.s,d={ArrowLeft:[-k,0],ArrowRight:[k,0],ArrowUp:[0,-k],ArrowDown:[0,k]}[e.key];MAPV.view={cx:MAPV.view.cx+d[0],cz:MAPV.view.cz+d[1],s:MAPV.view.s};mapSt.atFit=false;mapInval()}
}

/* ---------- the page's data changed (a floor saved, seating loaded): draw it again, plan the route again ---------- */
function mapRefresh(){
  if(!mapOpen)return;
  const prevW=MAPV.w,prevM=MAPV.model,fit=mapSt.atFit,off=!!(route&&route.plan)&&mapSt.li<0; // off: browsing away from the route
  mapRenderChrome();const fv=mapSt.from;mapFromOptions();if(mapSt.fromChosen&&[...$("mFrom").options].some(o=>o.value===fv)){mapSt.from=fv;$("mFrom").value=fv}
  if(mq.value.trim())mq.dispatchEvent(new Event("input"));
  // the place as it is now (moved, renamed, the real seating instead of the sample), or gone
  const d0=route&&route.to||mapSt.dest,d=freshDest(d0);mapSt.dest=d;mapSt.hi=-1;
  if(d0&&route){const t=!d?d0.name+" isn't on the map any more.":routeTo(d,true,mapFromObj(mapSt.from))?"":"The route no longer works: the floor changed.";if(t){clearRoute();toast(t);mapSay(t)}} // (said on screen too: the route just vanished)
  mapRenderRoute();
  // the floor on screen: the one you browsed to, the same floor of the route, or (not touched yet) the one 3D opened on;
  // fitted again when it's another floor, a new size, or it was fitted before
  const re=m=>!!m&&!!prevM&&(m.w!==prevM.w||m.d!==prevM.d);
  if(route&&route.plan&&!off){const L=route.plan.legs;let li=L.findIndex(l=>l.w===prevW);if(li<0)li=mapFirstLeg();mapShowLeg(li,L[li].w!==prevW||!!fit||re(modelFor(L[li].w)))}
  else{const w=mapSt.browsed||off?prevW:WKEY;mapSt.li=-1;mapShow(w,w!==prevW||!!fit||re(w==="campus"?extModel():modelFor(w)))}
}
