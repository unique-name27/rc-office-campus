/* ===================== game part 1b: avatars (RC car, dog, cat) ===================== */
// Modeled in Blender from code (src/blender/avatars.py) and inlined as AVMESH. Each avatar is a few parts on pivots the
// game animates: wheels (spin, front pair steers) and the antenna; the head, four legs and the tail. Every Blender
// material maps onto one of Studio's roles (avRoles), and the AO baked in Blender shades them.
// makeAvatar returns {g, tilt, cup, under, ...}: wheels/ap/flame for the car, head/legs/tail for the animals.
const AVATARS=[["car","RC car"],["dog","Dog"],["cat","Cat"]];
// coat colors for the animals (the car keeps its paint swatches)
const COATS={
  dog:[["#C8924E","Golden"],["#6B4226","Chocolate"],["#2B2622","Black"],["#EFE8DC","Cream"],["#8C8F94","Gray"],["#B5541E","Red"],["#D9C29A","Biscuit"]],
  cat:[["#E08A3C","Orange tabby"],["#2A2724","Black"],["#F2EEE6","White"],["#9AA0A6","Gray"],["#C9B79A","Siamese"],["#7A5A3A","Brown"],["#5E6670","Blue"]]
};
const AV_KINDS=new Set(["car","dog","cat"]);
// the RC car is drawn at CAR_S of its Blender size (about .26 m wide, .46 m long), so the office reads bigger around it.
// Its body radius in AVP (game-3-play.js) and its wheel, skid and spark offsets in syncCar scale with it.
const CAR_S=.85;
const TABBY=new Set(["#E08A3C","#9AA0A6","#7A5A3A"]),SIAMESE="#C9B79A"; // coats that show stripes / dark points
const LEGI={legFL:0,legFR:1,legBL:2,legBR:3};                           // the order animateAnimal expects

// decoded once per kind; the geometry is shared by every avatar of that kind (marked keep: never disposed)
const AVD={};
function avData(kind){
  if(AVD[kind])return AVD[kind];
  const src=AVMESH[kind],q=AVMESH.q,u8=s=>{const b=atob(s),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u};
  const parts=src.parts.map(P=>{
    const m=P.m.map(M=>{
      const Pq=new Int16Array(u8(M.p).buffer),Nq=new Int8Array(u8(M.n).buffer),A=u8(M.a),I=new Uint16Array(u8(M.i).buffer);
      const pos=new Float32Array(Pq.length),nor=new Float32Array(Nq.length),col=new Float32Array(A.length*3);
      for(let i=0;i<Pq.length;i++)pos[i]=Pq[i]/q;
      for(let i=0;i<Nq.length;i+=3){const l=Math.hypot(Nq[i],Nq[i+1],Nq[i+2]);if(l>0){nor[i]=Nq[i]/l;nor[i+1]=Nq[i+1]/l;nor[i+2]=Nq[i+2]/l}else nor[i+1]=1} // never a zero normal (NaN shading)
      for(let i=0;i<A.length;i++)col[i*3]=col[i*3+1]=col[i*3+2]=A[i]/255;
      const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.BufferAttribute(pos,3));g.setAttribute("normal",new THREE.BufferAttribute(nor,3));
      g.setAttribute("color",new THREE.BufferAttribute(col,3));g.setIndex(new THREE.BufferAttribute(I,1));g.computeBoundingSphere();g.userData.keep=true;
      return{k:M.k,geo:g};
    });
    return{n:P.n,o:new V3(P.o[0],P.o[1],P.o[2]),m};
  });
  return AVD[kind]={parts,at:src.at||{}};
}
// Blender material name -> [style role, color]. Coat shades follow the coat.
function avRoles(kind,paint){
  const shade=(t,to)=>mix(paint,to,t).getStyle();
  if(kind==="car")return{paint:["car",paint],trim:["tire"],glass:["glass"],tire:["tire"],rim:["rim"],light:["light"],tail:["tail"],white:["cup"]};
  const tab=TABBY.has(paint)&&kind==="cat",sia=paint===SIAMESE&&kind==="cat";
  return{fur:["fur",paint],furLight:["fur",shade(.5,"#FFFFFF")],furDark:["fur",shade(.45,"#1A1410")],furStripe:["fur",tab?shade(.4,"#2A1608"):paint],furPoint:["fur",sia?"#4A3426":paint],
    eye:["tire"],iris:["screen","#9BD84A"],shine:["light"],nose:["tire"],pink:["fur","#E58C9A"],collar:["ramp",S.acc],tag:["rim","#E8C25A"],whisker:["cup"]};
}
function makeAvatar(kind,paint){
  if(!AV_KINDS.has(kind))kind="car";
  const D=avData(kind),car=kind==="car",g=new THREE.Group(),tilt=new THREE.Group();g.add(tilt);root.add(g);
  const v={g,tilt,kind,wheels:[],legs:car?null:[],head:null,tail:null,ap:null,cup:null,under:null,flame:null};
  const R=avRoles(kind,paint);
  if(car)tilt.scale.setScalar(CAR_S);
  for(const P of D.parts){
    const pv=new THREE.Group();pv.position.copy(P.o);tilt.add(pv);let host=pv;
    if(P.n.startsWith("wheel")){const sp=new THREE.Group();pv.add(sp);host=sp;v.wheels.push({pv,sp,f:P.n[5]==="F"})}
    else if(P.n in LEGI)v.legs[LEGI[P.n]]=pv;else if(P.n==="head")v.head=pv;else if(P.n==="tail")v.tail=pv;else if(P.n==="antenna")v.ap=pv;
    for(const M of P.m){
      if(M.k==="furStripe"&&!TABBY.has(paint))continue; // the raised tabby bands: only tabby coats show them
      const r=R[M.k]||["car",paint],m=part(M.geo,r[0],0,0,0,host,{car:true,paint,color:r[1]||undefined,noEdge:true,noOutline:true});
      if(P.n==="tail")m.userData.wag=1; // HD's shadow gate: the idle wag alone doesn't redraw the sun's shadow map
      if(S.hd&&m.material.isMeshStandardMaterial){m.material.vertexColors=true;m.material.needsUpdate=true} // the AO baked in Blender
    }
  }
  // a coffee cup that rides on the roof (or the back) during a coffee run
  const cp=D.at.cup||[0,.2,0],cup=new THREE.Group();cup.position.set(cp[0],cp[1],cp[2]);tilt.add(cup);cup.visible=false;v.cup=cup;
  part(cyl(.03,.026,.075,12),"cup",0,.0375,0,cup,{car:true,paint});part(cyl(.032,.032,.012,12),"lid",0,.08,0,cup,{car:true,paint});
  if(car){
    // boost flames out of the exhausts
    const flame=new THREE.Group();tilt.add(flame);flame.visible=false;v.flame=flame;
    const fmO=new THREE.MeshBasicMaterial({color:"#FF9A3C",transparent:true,opacity:.85,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false}),fmI=new THREE.MeshBasicMaterial({color:"#FFF4C2",transparent:true,opacity:.95,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false});
    for(const [x,y,z] of D.at.flame||[[-.05,.05,.28],[.05,.05,.28]]){const o=new THREE.ConeGeometry(.022,.13,10);o.rotateX(Math.PI/2);const mo=new THREE.Mesh(o,fmO);mo.position.set(x,y,z+.065);flame.add(mo);const i=new THREE.ConeGeometry(.011,.07,8);i.rotateX(Math.PI/2);const mi=new THREE.Mesh(i,fmI);mi.position.set(x,y,z+.035);flame.add(mi)}
  }
  // a soft contact shadow (underFx in game-3-play.js keeps it on the ground under a jump)
  const big=car?[.38*CAR_S,.62*CAR_S]:kind==="dog"?[.36,.56]:[.28,.44];
  if(S.ao){const pg=new THREE.PlaneGeometry(big[0],big[1]);pg.rotateX(-Math.PI/2);v.under=new THREE.Mesh(pg,new THREE.MeshBasicMaterial({map:RADIAL,color:0x000000,transparent:true,opacity:.3,depthWrite:false,toneMapped:false}));v.under.position.y=.028;g.add(v.under)}
  return v;
}
// The 2.5D camera's x-ray: where something stands between the camera and your avatar (a desk over the RC car, a wall, a rack),
// the hidden part shows as a fine hatch in its paint and a dark (on dark paint: a light) ink. Each opaque part gets a child mesh
// with the same geometry and this material, drawn only where it is BEHIND what is already on screen (GreaterDepth), nudged
// .06 m toward the camera so the floor under the wheels never counts. Draw order: the world (renderOrder under XR_ORDER), then
// the hatch, then your avatar's own parts (XR_ORDER+1), so the hatch never covers the avatar itself. Your avatar only, shown only
// in 2.5D (xrayShow in camFrame); dyn and noAO keep it out of the bake and the HD ambient occlusion.
const XR_ORDER=900;
function xrayAdd(v,paint){
  if(!v||!v.tilt)return v;
  // the paint's luminance straight from its sRGB hex (lum() reads a THREE.Color, already linear while Studio's color
  // management is on, and would convert it twice): above .18 the dark ink has the better contrast
  const n=parseInt(String(paint).replace("#",""),16)||0,lin=x=>(x/=255)<=.04045?x/12.92:Math.pow((x+.055)/1.055,2.4);
  const Y=.2126*lin(n>>16&255)+.7152*lin(n>>8&255)+.0722*lin(n&255);
  const m=new THREE.ShaderMaterial({
    uniforms:{cA:{value:new THREE.Color(paint)},cB:{value:new THREE.Color(Y>.18?"#14161F":"#F4F1EA")},px:{value:3*Math.min(2,renderer.getPixelRatio())},bias:{value:.06}},
    vertexShader:"uniform float bias;\nvoid main(){vec4 mv=modelViewMatrix*vec4(position,1.0);mv.xyz*=max(0.0,1.0-bias/max(length(mv.xyz),1e-3));gl_Position=projectionMatrix*mv;}",
    fragmentShader:"uniform vec3 cA;uniform vec3 cB;uniform float px;\nvoid main(){gl_FragColor=vec4(mod(floor((gl_FragCoord.x+gl_FragCoord.y)/px),2.0)<.5?cA:cB,1.0);\n#include <colorspace_fragment>\n}",
    depthFunc:THREE.GreaterDepth,depthWrite:false,toneMapped:false,fog:false});
  const list=[];v.tilt.traverse(o=>{if(o.isMesh&&o.material&&o.material.visible!==false&&!o.material.transparent)list.push(o)});
  v.xray=list.map(o=>{o.renderOrder=XR_ORDER+1;const s=new THREE.Mesh(o.geometry,m);s.renderOrder=XR_ORDER;s.visible=false;s.castShadow=s.receiveShadow=false;s.frustumCulled=o.frustumCulled;s.userData.dyn=s.userData.noAO=true;s.userData.xray=true;o.add(s);return s});
  v.xrayMat=m;v.xrayOn=false;return v;
}
function xrayShow(v,on){if(!v||!v.xray||v.xrayOn===on)return;v.xrayOn=on;for(const s of v.xray)s.visible=on}
// trot cycle, tail wag, head bob; legs tuck while airborne
function animateAnimal(c,v,dt){
  const sp=Math.hypot(c.vx,c.vz),dog=v.kind==="dog";
  c.phase=(c.phase||0)+dt*(3+sp*(dog?3.4:4));
  const amp=Math.min(.8,sp*.16);
  v.legs.forEach((L,i)=>{const ph=(i===0||i===3)?0:Math.PI;L.rotation.x=c.air?(i<2?-.75:.65):Math.sin(c.phase+ph)*amp});
  v.tail.rotation.y=Math.sin(T*(dog?13:3.5)+(dog?0:c.x))*(dog?.55:.3);
  if(!dog)v.tail.rotation.z=Math.sin(T*2.1)*.12;
  v.head.rotation.x=c.air?-.2:Math.sin(c.phase*2)*.04*Math.min(1,sp/2);
  v.tilt.position.y=-c.squash*.03+(c.air?0:Math.abs(Math.sin(c.phase))*.014*Math.min(1,sp/3));
}
