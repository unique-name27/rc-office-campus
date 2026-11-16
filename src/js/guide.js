/* GUIDE: plain-English, step-by-step directions for a NAV.plan route (SPEC section 6b).
   build(plan, ctx) -> { len, mins, rides, legs: [{ li, w, place, short, len, from, a, steps }], steps, summary }
     plan: NAV.plan(...) = { legs: [{ w, pts, len, end: { kind, to, elev, label } }], len }
     ctx:  { model(key) -> FloorModel | CampusModel ("campus"), place(key) -> "Building 1 · Floor 3", short(key) -> "B1 · 3F",
             to: the Find entry { w, kind, id, di?, name, team?, sub?, x, z, a? }, from: { label, a: yaw | null } }
     Step: { n, li, w, k: start|turn|pass|elev|exit|enter|arrive|here, side, deg, head, at: [x, z], s, dist, distText,
             lm: { kind, id, name } | null, text, short, sub }
       n runs 1..N over the whole trip; s = arc length along the leg (the NAV.track().along metric); dist = on to the next step.
       deg = the turn (+ right), or for a start with no known heading the map bearing; head = map bearing after the step.
     leg.from = where the leg starts ("Elevator A", "the front door", or ctx.from.label); leg.a = the heading there, or null.
   next(guide, li, along)   the step to show while following leg li (a start that asks for a turn first, up to K.hold m in,
                            then the next step; the hand-over or arrival stays up to the end of the leg)
   ribbon(pts, width)       flat triangles under a path (3D overview);  bounds(pts, pad, minSize): a box to fit the 2D map to
   turn / compass / distText / landmarks: the small pieces, for the map screen and the tests.
   Frame (SPEC "Coordinates"): +x east = screen right, +z south = screen down, yaw a faces (-sin a, -cos a).
   Sign rule: turn() > 0 is a RIGHT turn. That is the y-up textbook rule flipped, because +z points down the screen.
   Words come only from the models and the Find entry. Pure and deterministic: no DOM, no globals, no randomness;
   junk in gives an empty guide, never an exception. */
const GUIDE=(()=>{
  const PI=Math.PI,DEG=180/PI,DOT=" · ",ELL="…";
  const K=Object.freeze({
    dedupe:.05,       // m: path points closer than this merge
    minLeg:.5,        // m: a shorter leg has no walking steps, only its hand-over (or 'here')
    chord:3,          // m: start and arrival directions are chords this long (they ignore the .4 m pad jogs)
    early:2,          // m: bends this close to the start fold into the start step
    group:2.5,        // m: bends closer than this along the path add up to one maneuver (doorway jogs cancel out)
    minTurn:25,       // deg: smaller bends are not worth a step
    tail:3,           // m: bends in the last 3 m fold into the arrival
    straight:30,      // deg: 'Go straight' / 'straight ahead' cone
    behind:150,       // deg: 'Turn around and go' / 'just behind you'
    bear:55,turn:125,sharp:170,   // deg: Bear < 55 <= Turn < 125 <= Make a sharp < 170 <= Turn around
    lmR:3,            // m: landmarks this close to a turn can name it
    headR:15,headDeg:25,          // a landmark to head toward when the start heading is unknown
    passRun:15,passR:2,           // 'Continue past X': runs over 15 m, a landmark within 2 m, 20-80 % along
    cluster:3,clusterMin:3,       // same-team desks within 3 m, 3 or more of them: 'the <team> desks'
    lobbyR:1.5,       // m: a lobby this close to the exit pad names the way out
    flagR:6,          // m: the Flagpoles this close to an outdoor walk: 'past the Flagpoles'
    recent:2,         // places named in a row that the next step will not name again (a lab and its team area are one place)
    elevR:3,          // m: on a leg that ends in an elevator ride, nothing this close to that elevator is named on the way
    walk:1.3,ride:30, // m/s on foot; s per elevator ride
    next:1,           // m: next() skips steps within this of 'along'
    hold:2.5,         // m: a start that asks for a turn stays up this far in (coming in a door puts you 1.9 m past the pad)
    maxV:65000,       // ribbon vertex limit (Uint16 indices)
    short:32          // chars: status line / 3D tag
  });
  const KINDS=new Set(["dest","elev","exit","enter"]),CLOSE=new Set(["elev","exit","enter","arrive","here"]);
  const COMPASS=["north","north-east","east","south-east","south","south-west","west","north-west"];
  const ON_MAP={north:"up the map","north-east":"up and right on the map",east:"right on the map","south-east":"down and right on the map",
    south:"down the map","south-west":"down and left on the map",west:"left on the map","north-west":"up and left on the map"};
  // how much a room or area helps to name a turn, and the names of rooms that have none
  // (null prototype: a room type of "constructor" or "__proto__" from bad data must not find an inherited member)
  const WEIGHT=Object.assign(Object.create(null),{kitchen:1,elevator:.9,lobby:.9,conf:.8,lab:.8,restroom:.6,mail:.6,stairs:.5,wellness:.5,open:.5,
    phone:.3,office:.2,server:.2,storage:.2});
  const ROOM_NAME=Object.assign(Object.create(null),{kitchen:"Kitchen",elevator:"Elevator",lobby:"Lobby",conf:"Conference room",lab:"Lab",
    restroom:"Restrooms",mail:"Mail & print",stairs:"Stairs",wellness:"Wellness room",open:"Open area",phone:"Phone room",office:"Office",
    server:"Server room",storage:"Storage"});
  // names that are just the room type ("the Kitchen is on your right", not "Kitchen is"); names that take "are"
  const GENERIC=new Set(["kitchen","restroom","restrooms","stairs","lobby","storage","server room","wellness room","phone room","open area","elevator","lab","office","conference room"]);
  const PLURAL=/^(the\s+)?(restrooms|stairs|flagpoles|toilets|bathrooms|lockers)$/i;
  const SIDE={right:"on your right",left:"on your left",ahead:"straight ahead",behind:"just behind you"};

  const fin=v=>typeof v==="number"&&Number.isFinite(v);
  const isObj=v=>v!==null&&typeof v==="object";
  const str=v=>typeof v==="string"?v.replace(/\s+/g," ").trim():fin(v)?String(v):"";
  const cap=s=>s?s[0].toUpperCase()+s.slice(1):"";
  const tidy=s=>cap(String(s).replace(/\s+/g," ").trim());
  const fit=(s,n)=>s.length<=n?s:s.slice(0,n-1).trimEnd()+ELL;
  // the first candidate that fits a status line, else the last one cut short
  const pick=(...c)=>{const l=c.filter(Boolean).map(tidy);for(const s of l)if(s.length<=K.short)return s;return l.length?fit(l[l.length-1],K.short):""};
  const theOf=n=>/^the\s/i.test(n)?"the "+n.slice(4):"the "+n;
  const poss=n=>/s$/i.test(n)?n+"'":n+"'s";
  const KEY=/^(.*)-(\d+)$/;
  const parseKey=k=>{const m=typeof k==="string"?KEY.exec(k):null;return m?{b:m[1],f:+m[2]}:null};
  const xz=p=>Array.isArray(p)?[p[0],p[1]]:isObj(p)?[p.x,p.z]:[NaN,NaN];
  const dirOf=a=>[-Math.sin(a),-Math.cos(a)];
  const na=a=>Math.atan2(Math.sin(a),Math.cos(a));
  // map bearing in whole degrees clockwise from north (up the map)
  const bearing=(dx,dz)=>{if(!fin(dx)||!fin(dz)||(!dx&&!dz))return 0;const b=Math.round(Math.atan2(dx,-dz)*DEG);return(b<0?b+360:b%360)||0};
  const boxDist=(l,x,z)=>Math.hypot(Math.max(l.x0-x,0,x-l.x1),Math.max(l.z0-z,0,z-l.z1));
  const boxGap=(a,b)=>Math.hypot(Math.max(a.x0-b.x1,0,b.x0-a.x1),Math.max(a.z0-b.z1,0,b.z0-a.z1));
  // a centred {x, z, w, d} box (a room, an area) holds p, give or take pad
  const holds=(b,p,pad)=>isObj(b)&&[b.x,b.z,b.w,b.d].every(fin)&&!!p&&fin(p[0])&&fin(p[1])&&Math.abs(p[0]-b.x)<=b.w/2+pad&&Math.abs(p[1]-b.z)<=b.d/2+pad;
  // one place however it is said: 'the Characterization Lab' and 'the Characterization area' are both 'characterization'
  const placeKey=n=>{let s=str(n).toLowerCase().replace(/^the\s+/,"");for(let i=0;i<2;i++){const t=s.replace(/\s+(lab|labs|laboratory|area|room|desks|team)$/,"");if(t)s=t}return s};
  const segDist=(x,z,a,b)=>{const vx=b[0]-a[0],vz=b[1]-a[1],l2=vx*vx+vz*vz;let t=l2>0?((x-a[0])*vx+(z-a[1])*vz)/l2:0;t=t<0?0:t>1?1:t;return Math.hypot(x-a[0]-vx*t,z-a[1]-vz*t)};

  /* ---------------- small pieces ---------------- */
  // signed turn from direction d1 to d2 in degrees, + = RIGHT (see the sign rule above). [x,z] or {x,z}.
  function turn(d1,d2){
    const a=xz(d1),b=xz(d2);
    if(!fin(a[0])||!fin(a[1])||!fin(b[0])||!fin(b[1]))return 0;
    const cr=a[0]*b[1]-a[1]*b[0],dt=a[0]*b[0]+a[1]*b[1],r=cr||dt?Math.atan2(cr,dt)*DEG:0;
    return fin(r)?r||0:0;
  }
  // 8-way compass word for a direction; north = -z = up the map
  function compass(dx,dz){
    if(!fin(dx)||!fin(dz)||(!dx&&!dz))return"";
    return COMPASS[((Math.round(Math.atan2(dx,-dz)/(PI/4))%8)+8)%8];
  }
  // under 2 m nothing; under 10 m to the metre; then about 5 / 10 / 50 m
  function distText(m){
    if(!fin(m)||m<2)return"";
    if(m<10)return Math.round(m)+" m";
    const q=m<50?5:m<200?10:50;
    return"about "+Math.max(q,Math.round(m/q)*q)+" m";
  }

  /* ---------------- paths ---------------- */
  // finite points ([x,z] or {x,z}) with s = arc length over every finite point (exactly NAV.track's 'along');
  // points within K.dedupe of the last kept one merge into it, and the leg's very last point always stays the end
  function clean(pts){
    const P=[],S=[];let s=0,px=NaN,pz=NaN;
    if(Array.isArray(pts))for(const p of pts){
      const [x,z]=xz(p);if(!fin(x)||!fin(z))continue;
      if(fin(px))s+=Math.hypot(x-px,z-pz);
      px=x;pz=z;
      const q=P[P.length-1];
      if(q&&Math.hypot(x-q[0],z-q[1])<K.dedupe)continue;
      P.push([x,z]);S.push(s);
    }
    if(!fin(s))return{P:[],S:[],L:0};
    const n=P.length;
    if(n>1&&(P[n-1][0]!==px||P[n-1][1]!==pz)){P[n-1]=[px,pz];S[n-1]=s}
    return{P,S,L:n>1?s:0};
  }
  function pointAt(C,s){
    const{P,S}=C,n=P.length;
    if(!n)return[0,0];
    if(!(s>S[0]))return P[0].slice();
    if(s>=S[n-1])return P[n-1].slice();
    let lo=0,hi=n-1;
    while(hi-lo>1){const m=(lo+hi)>>1;if(S[m]<=s)lo=m;else hi=m}
    const t=S[hi]>S[lo]?(s-S[lo])/(S[hi]-S[lo]):0;
    return[P[lo][0]+(P[hi][0]-P[lo][0])*t,P[lo][1]+(P[hi][1]-P[lo][1])*t];
  }
  // bends at the interior vertices; bends closer than K.group along the path add up (doorway jogs cancel out),
  // each group anchored at its biggest bend. -> [{ k (anchor vertex), s, s0, s1, deg (sum, clamped to +-180) }]
  function groups(C){
    const{P,S}=C,out=[];let g=null;
    for(let k=1;k+1<P.length;k++){
      const deg=turn([P[k][0]-P[k-1][0],P[k][1]-P[k-1][1]],[P[k+1][0]-P[k][0],P[k+1][1]-P[k][1]]),s=S[k];
      if(g&&s-g.s1<K.group){g.sum+=deg;g.s1=s;if(Math.abs(deg)>Math.abs(g.big)){g.big=deg;g.k=k;g.s=s}}
      else{g={k,s,s0:s,s1:s,sum:deg,big:deg};out.push(g)}
    }
    return out.map(g=>({k:g.k,s:g.s,s0:g.s0,s1:g.s1,deg:Math.max(-180,Math.min(180,g.sum))}));
  }

  /* ---------------- landmarks ---------------- */
  const LMS=new WeakMap();   // model -> landmarks (a rebuilt model is a new object, so the cache refreshes by itself)
  // a model's landmarks: [{ kind, id, name, the (as said in a sentence), w (weight), x0, z0, x1, z1, cx, cz, zone ('in' allowed),
  //   pk (the place: placeKey of the name), within (a team zone or desk cluster inside a room: that room's pk, else "") }]
  // floors: named rooms, team areas, same-team desk clusters (zone-less floors have only these), the front door.
  // the campus: buildings and the named places (Flagpoles, parking lots, campus sign).
  function landmarks(m){
    if(!isObj(m))return[];
    let out=LMS.get(m);if(out)return out;
    out=[];
    try{if(Array.isArray(m.buildings))campusMarks(m,out);else floorMarks(m,out)}catch(e){/* keep what we have */}
    LMS.set(m,out);return out;
  }
  function add(out,o,x0,z0,x1,z1){
    if(!o.name||!o.the||![x0,z0,x1,z1].every(fin))return;
    const l=Object.assign({},o,{x0:Math.min(x0,x1),z0:Math.min(z0,z1),x1:Math.max(x0,x1),z1:Math.max(z0,z1)});
    l.cx=(l.x0+l.x1)/2;l.cz=(l.z0+l.z1)/2;l.zone=!!l.zone;l.pk=placeKey(l.name);l.within="";out.push(l);
  }
  // 'the Silicon room', 'the Tapeout War Room', 'the Mail & print area', 'Phone 2A', 'the Kitchen'
  function roomThe(type,n){
    if(/^the\s/i.test(n))return theOf(n.slice(4));
    if(type==="phone"&&!GENERIC.has(n.toLowerCase()))return n;
    if((type==="conf"||type==="wellness"||type==="server"||type==="storage")&&!/room|lab|hall|closet|suite|studio/i.test(n))return"the "+n+" room";
    if(type==="lab"&&!/lab|room/i.test(n))return"the "+n+" lab";
    if(type==="open"&&!/area|commons|atrium|hall|lounge|plaza|court/i.test(n)||type==="mail"&&!/room|area|cent(er|re)|desk/i.test(n))return"the "+n+" area";
    return"the "+n;
  }
  // an elevator as said in a sentence: its name when it means something ('Elevator A'), else 'the elevator' (never a raw id)
  function elevPhrase(n,id){
    n=str(n);
    if(!n||n===str(id)||/^(the\s+)?(elevators?|lifts?)$/i.test(n)||/^[a-z]{0,3}\d+[a-z]?$/i.test(n))return"the elevator";
    if(/^the\s/i.test(n))return theOf(n.slice(4));
    return/elevator|lift/i.test(n)?n:"the "+n+" elevator";
  }
  function elevOf(m,id){
    const rooms=isObj(m)&&Array.isArray(m.rooms)?m.rooms:[];
    const r=id==null?null:rooms.find(x=>isObj(x)&&x.type==="elevator"&&x.id===id)||null;
    const the=elevPhrase(r&&r.name,id);
    return{the,name:the==="the elevator"?"Elevator":the.replace(/^the /,"")};
  }
  function floorMarks(m,out){
    const rooms=Array.isArray(m.rooms)?m.rooms:[],areas=Array.isArray(m.areas)?m.areas:[],desks=Array.isArray(m.desks)?m.desks:[];
    for(const r of rooms){
      if(!isObj(r)||!WEIGHT[r.type]||![r.x,r.z,r.w,r.d].every(fin))continue;
      const n=str(r.name)||ROOM_NAME[r.type],el=r.type==="elevator"?elevOf(m,r.id):null;
      add(out,{kind:r.type,id:"room:"+str(r.id),name:el?el.name:n,the:el?el.the:roomThe(r.type,n),w:WEIGHT[r.type],zone:r.type==="lobby"||r.type==="open"},
        r.x-r.w/2,r.z-r.d/2,r.x+r.w/2,r.z+r.d/2);
    }
    areas.forEach((a,i)=>{
      const t=isObj(a)?str(a.team):"";
      if(t)add(out,{kind:"team",id:"area:"+i,name:t,the:theOf(t)+(/\barea$/i.test(t)?"":" area"),w:.7,zone:true},a.x-a.w/2,a.z-a.d/2,a.x+a.w/2,a.z+a.d/2);
    });
    // same-team desks within K.cluster of each other (union-find), K.clusterMin or more, outside that team's own area
    const byTeam=new Map();
    desks.forEach((d,i)=>{const t=isObj(d)&&fin(d.x)&&fin(d.z)?str(d.team):"";if(!t)return;const k=t.toLowerCase();if(!byTeam.has(k))byTeam.set(k,[]);byTeam.get(k).push(i)});
    for(const [k,ix] of byTeam){
      if(ix.length<K.clusterMin)continue;
      const par=ix.map((_,j)=>j),root=j=>{while(par[j]!==j)j=par[j]=par[par[j]];return j};
      for(let a=0;a<ix.length;a++)for(let b=a+1;b<ix.length;b++){
        const p=desks[ix[a]],q=desks[ix[b]];
        if(Math.hypot(p.x-q.x,p.z-q.z)<=K.cluster){const ra=root(a),rb=root(b);if(ra!==rb)par[Math.max(ra,rb)]=Math.min(ra,rb)}
      }
      const grp=new Map();
      ix.forEach((i,j)=>{const r=root(j);if(!grp.has(r))grp.set(r,[]);grp.get(r).push(i)});
      for(const g of grp.values()){
        if(g.length<K.clusterMin)continue;
        let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
        for(const i of g){const d=desks[i];x0=Math.min(x0,d.x);x1=Math.max(x1,d.x);z0=Math.min(z0,d.z);z1=Math.max(z1,d.z)}
        const cx=(x0+x1)/2,cz=(z0+z1)/2,t=str(desks[g[0]].team);
        if(out.some(l=>l.kind==="team"&&l.name.toLowerCase()===k&&cx>=l.x0&&cx<=l.x1&&cz>=l.z0&&cz<=l.z1))continue;
        add(out,{kind:"desks",id:"desks:"+g[0],name:t,the:theOf(t)+" desks",w:.7},x0-.6,z0-.6,x1+.6,z1+.6);
      }
    }
    const e=m.exit;
    if(isObj(e)&&fin(e.x)&&fin(e.z))add(out,{kind:"exit",id:"exit",name:"Front door",the:"the front door",w:.6},e.x-.8,e.z-.8,e.x+.8,e.z+.8);
    // a team zone (or a team's desks) inside a room is in that room: the Characterization area in the Characterization Lab
    for(const l of out){
      if(l.kind!=="team"&&l.kind!=="desks")continue;
      let best=null;
      for(const r of out)if(r.kind!=="team"&&r.kind!=="desks"&&r.kind!=="exit"&&r.x0<=l.x0+.5&&r.z0<=l.z0+.5&&r.x1>=l.x1-.5&&r.z1>=l.z1-.5&&
        (!best||(r.x1-r.x0)*(r.z1-r.z0)<(best.x1-best.x0)*(best.z1-best.z0)))best=r;
      if(best)l.within=best.pk;
    }
  }
  function campusMarks(m,out){
    for(const b of m.buildings){
      if(!isObj(b)||![b.x,b.z,b.w,b.d].every(fin))continue;
      const n=str(b.name)||str(b.short)||str(b.id);
      add(out,{kind:"building",id:"bldg:"+str(b.id),name:n,the:n,w:.9},b.x-b.w/2,b.z-b.d/2,b.x+b.w/2,b.z+b.d/2);
    }
    for(const d of Array.isArray(m.dests)?m.dests:[]){
      if(!isObj(d)||!fin(d.x)||!fin(d.z))continue;
      const id=str(d.id),n=str(d.name);
      if(!n||/^bldg:/.test(id))continue;   // the building itself says it better
      add(out,{kind:"place",id,name:n,the:theOf(n),w:id==="plaza"?.8:/^lot:/.test(id)?.6:id==="sign"?.4:.5},d.x-1,d.z-1,d.x+1,d.z+1);
    }
  }
  const lmRec=l=>({kind:l.kind,id:l.id,name:l.name});
  // best landmark within K.lmR of (x,z): weight / (1 + distance), halved when it is behind you (din = direction you came from)
  function lmNear(LM,x,z,din,skip){
    let best=null,bs=0;
    for(const l of LM){
      if(skip(l))continue;
      const d=boxDist(l,x,z);if(d>K.lmR)continue;
      let sc=l.w/(1+d);
      if(d>0){const cx=Math.max(l.x0,Math.min(x,l.x1)),cz=Math.max(l.z0,Math.min(z,l.z1));if((cx-x)*din[0]+(cz-z)*din[1]<0)sc*=.5}
      if(sc>bs){bs=sc;best={l,d}}
    }
    return best;
  }
  // a landmark to head toward: within K.headDeg of the way you go and K.headR away (and not around you already)
  function headTo(LM,p,d0,skip){
    let best=null,bs=0;
    for(const l of LM){
      if(skip(l))continue;
      const d=boxDist(l,p[0],p[1]);if(!(d>0)||d>K.headR)continue;
      if(Math.abs(turn(d0,[l.cx-p[0],l.cz-p[1]]))>K.headDeg)continue;
      const sc=l.w/(1+d);if(sc>bs){bs=sc;best=l}
    }
    return best;
  }
  // 'Continue past X': the best landmark within K.passR of the run [sa, sb] between 20 % and 80 % of it
  function passBy(C,LM,sa,sb,skip){
    const a=sa+.2*(sb-sa),b=sa+.8*(sb-sa),n=Math.max(2,Math.ceil(b-a)+1),pts=[];
    for(let j=0;j<n;j++){const s=a+(b-a)*j/(n-1);pts.push([s,pointAt(C,s)])}
    let best=null,bs=0;
    for(const l of LM){
      if(skip(l))continue;
      let bd=Infinity,bp=null;
      for(const q of pts){const d=boxDist(l,q[1][0],q[1][1]);if(d<bd){bd=d;bp=q}}
      if(!(bd<=K.passR))continue;
      const sc=l.w/(1+bd);if(sc>bs){bs=sc;best={l,d:bd,s:bp[0],p:bp[1]}}
    }
    return best;
  }

  /* ---------------- the destination ---------------- */
  // what we are walking to: { subj ("Sam Rivera's desk", "Silicon", "the Kitchen"), plural, name, tgt: [x,z] | null, sub }
  // a desk also has alt: shorter ways to say it for a status line ("Sam's desk", "desk 3-114", "the desk"), never just its person
  // tgt = the desk's centre, a room's doorway (an open room's centre), else a step along to.a (a Find entry faces the thing);
  // null for a place you stand in rather than face (standIn): the arrival then has no side
  // a place you stand in: a parking lot (by its lot: id or its name), or the end inside an outdoor area the place is named for
  // and sits in ('the East parking lot' in its 'parking' area). A thing in an area (the Flagpoles in the plaza) keeps its facing.
  function standIn(M,to,id,name,E){
    if(/^lot:/.test(id)||/\b(parking|lot)\b/i.test(name))return true;
    if(!E||!Array.isArray(M.areas))return false;
    const d=(Array.isArray(M.dests)?M.dests:[]).find(x=>isObj(x)&&x.id===id),dp=fin(to.x)&&fin(to.z)?[to.x,to.z]:d&&fin(d.x)&&fin(d.z)?[d.x,d.z]:null;
    const words=name.toLowerCase().split(/[^a-z]+/);
    return M.areas.some(a=>isObj(a)&&!a.team&&typeof a.kind==="string"&&!!a.kind&&words.includes(a.kind.toLowerCase())&&holds(a,dp,0)&&holds(a,E,.5));
  }
  function destInfo(m,to,E){
    const M=isObj(m)?m:{},id=str(to.id),name=str(to.name);
    const rooms=Array.isArray(M.rooms)?M.rooms:[],desks=Array.isArray(M.desks)?M.desks:[],dests=Array.isArray(M.dests)?M.dests:[];
    const ahead=fin(to.a)&&E?[E[0]-Math.sin(to.a),E[1]-Math.cos(to.a)]:null;
    const msub=()=>{const d=dests.find(x=>isObj(x)&&x.id===id);return str(d&&d.sub)||str(to.sub)};
    if(to.kind==="desk"||/^desk:/.test(id)){
      const did=id.replace(/^desk:/,"");
      let d=Number.isInteger(to.di)&&isObj(desks[to.di])&&(!did||str(desks[to.di].id)===did)?desks[to.di]:null;
      if(!d&&did)d=desks.find(x=>isObj(x)&&str(x.id)===did)||null;
      const dn=d?str(d.id):did,team=str(d&&d.team)||str(to.team),who=/^open desk$/i.test(name)?"":name,first=who.split(" ")[0];
      return{subj:who?poss(who)+" desk":dn?"desk "+dn:"the desk",plural:false,name:who||(dn?"Desk "+dn:"the desk"),
        alt:[first!==who?poss(first)+" desk":"",who&&dn?"desk "+dn:"","the desk"],
        tgt:d&&fin(d.x)&&fin(d.z)?[d.x,d.z]:ahead,sub:[dn?"Desk "+dn:"",team].filter(Boolean).join(DOT)};
    }
    let r=null;
    if(/^room:/.test(id))r=rooms.find(x=>isObj(x)&&"room:"+str(x.id)===id)||null;
    else if(id==="kitchen"){const k=isObj(M.kitchen)?M.kitchen:null;r=rooms.find(x=>isObj(x)&&x.type==="kitchen"&&(!k||Math.abs(x.x-k.x)<.01&&Math.abs(x.z-k.z)<.01))||null}
    if(r){
      const n=str(r.name)||name||ROOM_NAME[r.type]||"the room";
      // the doorway; an open room's (and the lobby's) middle; the kitchen's counter and a doorless block's face come from to.a
      let tgt=ahead;
      if(id!=="kitchen"&&[r.x,r.z,r.w,r.d].every(fin)){
        const s=r.type==="lobby"?null:r.door,open=/^(open|lobby|kitchen)$/.test(r.type);
        tgt=s==="n"?[r.x,r.z-r.d/2]:s==="s"?[r.x,r.z+r.d/2]:s==="e"?[r.x+r.w/2,r.z]:s==="w"?[r.x-r.w/2,r.z]:open||!ahead?[r.x,r.z]:ahead;
        if((r.type==="open"||r.type==="lobby")&&holds(r,E,0))tgt=null;   // standing in it, wherever in it the route ends
      }
      // meeting rooms, booths, offices and a named kitchen go by their name ("Silicon"); the rest as in a sentence ("the IDF room")
      const bare=!GENERIC.has(n.toLowerCase())&&!/^the\s/i.test(n)&&/^(conf|phone|office|kitchen)$/.test(r.type);
      return{subj:bare?n:roomThe(r.type,n),plural:PLURAL.test(n),name:n,tgt,sub:msub()};
    }
    if(!name)return{subj:"",plural:false,name:"",tgt:ahead,sub:str(to.sub)};
    const the=/^the\s/i.test(name)||to.w==="campus"||/^(bldg|lot|plaza|sign)\b/.test(id)||GENERIC.has(name.toLowerCase());
    return{subj:the?theOf(name.replace(/^the\s+/i,"")):name,plural:PLURAL.test(name),name,tgt:standIn(M,to,id,name,E)?null:ahead,sub:msub()};
  }
  // where v is, seen while facing d (null when you are at it: the middle of an open room)
  function sideOf(d,v){
    if(!v||!(Math.hypot(v[0],v[1])>.3)||!(Math.hypot(d[0],d[1])>1e-9))return null;
    const t=turn(d,v),a=Math.abs(t);
    return a<K.straight?"ahead":a>K.behind?"behind":t>0?"right":"left";
  }

  /* ---------------- build ---------------- */
  const empty=()=>({len:0,mins:0,rides:0,legs:[],steps:[],summary:""});
  function build(plan,ctx){try{return make(plan,ctx)}catch(e){return empty()}}   // last-resort guard: never throw into the map or the game loop

  function make(plan,ctx){
    if(!isObj(plan)||!Array.isArray(plan.legs)||!plan.legs.length)return empty();
    const X=isObj(ctx)?ctx:{};
    const call=(f,k)=>{if(typeof f!=="function")return null;try{return f(k)}catch(e){return null}};
    const model=k=>{const m=call(X.model,k);return isObj(m)?m:null};
    const camp=model("campus");
    const bld=b=>{const l=camp&&Array.isArray(camp.buildings)?camp.buildings:[];return l.find(x=>isObj(x)&&x.id===b)||null};
    const bName=b=>{const B=bld(b);return B&&(str(B.name)||str(B.short)||str(B.id))||str(b)};
    // "Building 1 · Floor 3" / "B1 · 3F" from the ctx, else made up from the key
    const place=k=>{const s=str(call(X.place,k));if(s)return s;if(k==="campus")return"Outside";
      const p=parseKey(k);return p?[bName(p.b),"Floor "+p.f].filter(Boolean).join(DOT):str(k)};
    const short=k=>{const s=str(call(X.short,k));if(s)return s;if(k==="campus")return"Outside";
      const p=parseKey(k),B=p&&bld(p.b);return p?[B&&str(B.short)||p.b,p.f+"F"].filter(Boolean).join(DOT):str(k)};
    const to=isObj(X.to)?X.to:{},from=isObj(X.from)?X.from:{};
    const fromLabel=str(from.label),fromA=fin(from.a)?from.a:null;
    const toId=str(to.id),toName=str(to.name).toLowerCase(),toW=typeof to.w==="string"?to.w:"";
    let curW="";   // room ids repeat from floor to floor: only the destination's own world can hold it
    const isDest=l=>(!toW||curW===toW)&&(!!toId&&l.id===toId||!!toName&&to.kind!=="desk"&&l.name.toLowerCase()===toName);
    const raw=plan.legs,nL=raw.length,legs=[],all=[],via=[];
    const CL=raw.map(l=>clean(isObj(l)?l.pts:null));
    if(!CL.some(c=>c.P.length))return empty();   // not one usable point: junk, not "You're already here"
    // the places named lately, oldest first: the next step names none of them. One place however it is said: the same
    // name (the Characterization Lab, the Characterization area), or a team zone and the room it is in.
    let rec=[],len=0,rides=0;
    const sameAs=(l,r)=>l.pk===r.pk||!!l.within&&l.within===r.pk||!!r.within&&r.within===l.pk;
    const seen=l=>rec.some(r=>sameAs(l,r));
    const remember=l=>{if(l&&l.pk){rec.push({pk:l.pk,within:l.within||""});if(rec.length>K.recent)rec.shift()}};
    for(let li=0;li<nL;li++){
      const leg=isObj(raw[li])?raw[li]:{},w=typeof leg.w==="string"?leg.w:"",m=model(w),last=li===nL-1;
      const end=isObj(leg.end)?leg.end:{},nextLeg=isObj(raw[li+1])?raw[li+1]:{},nextW=typeof nextLeg.w==="string"?nextLeg.w:"";
      const kind=KINDS.has(end.kind)&&(end.kind!=="dest"||last)?end.kind:last?"dest":"";   // "" = a hand-over we can't read
      const C=CL[li],L=C.L,LM=landmarks(m);
      curW=w;
      len+=L;
      // where this leg starts and which way you face there
      const prev=li>0&&isObj(raw[li-1])?raw[li-1]:{},pend=isObj(prev.end)?prev.end:{};
      let a0=null,fromPh="",stepOut=false;
      if(li===0){a0=fromA;fromPh=fromLabel}
      else if(pend.kind==="elev"){
        const e=m&&Array.isArray(m.elevators)?m.elevators.find(x=>isObj(x)&&x.id===pend.elev):null;
        a0=e&&fin(e.a)?e.a:null;fromPh=elevOf(m,pend.elev).the;stepOut=true;
      }else if(pend.kind==="exit"){
        const p=parseKey(prev.w),B=p&&bld(p.b);
        a0=B&&isObj(B.door)&&fin(B.door.a)?B.door.a:null;fromPh=p?bName(p.b)+" front door":"the front door";
      }else if(pend.kind==="enter"){const ex=m&&isObj(m.exit)?m.exit:null;a0=ex&&fin(ex.a)?ex.a+PI:null;fromPh="the front door"}
      // the leg's hand-over to the next world (the arrival is worked out with the geometry below)
      let cl=null;
      if(kind==="elev"){
        rides++;
        const E=elevOf(m,end.elev),fa=parseKey(w),fb=parseKey(end.to),fl=fb?" to Floor "+fb.f:"";
        const ud=fa&&fb&&fb.f!==fa.f?(fb.f>fa.f?" up":" down"):"";
        via.push(E.the+fl);
        cl={k:"elev",text:"Take "+E.the+ud+fl,short:pick(E.the==="the elevator"?"Elevator"+ud+fl:E.name+ud+fl,"Elevator"+ud+fl,"Take the elevator"),
          sub:typeof end.to==="string"?place(end.to):"",lm:{kind:"elevator",id:str(end.elev),name:E.name},the:E.the};
      }else if(kind==="exit"){
        const e=m&&isObj(m.exit)?m.exit:null,lob=e&&fin(e.x)&&fin(e.z)?LM.find(l=>l.kind==="lobby"&&boxDist(l,e.x,e.z)<=K.lobbyR):null;
        cl={k:"exit",text:"Go out the front door"+(lob?" through "+lob.the:""),short:"Out the front door",sub:place("campus"),
          lm:lob?lmRec(lob):{kind:"exit",id:"exit",name:"Front door"},the:lob?lob.the:"the front door"};
      }else if(kind==="enter"){
        const p=parseKey(end.to),bn=p?bName(p.b):"";
        if(bn)via.push(bn);
        cl={k:"enter",text:bn?"Go into "+bn:"Go inside",short:pick(bn?"Go into "+bn:"","Go inside"),sub:typeof end.to==="string"?place(end.to):"",
          lm:p&&bn?{kind:"building",id:"bldg:"+p.b,name:bn}:null,the:bn||null};
      }else if(kind===""){
        cl={k:"enter",text:str(end.label)||(nextW?"Continue to "+place(nextW):"Keep going"),short:"",sub:nextW?place(nextW):"",lm:null,the:null};
        cl.short=pick(cl.text,"Keep going");
      }
      const closeThe=cl?cl.the:null;
      // the elevator this leg ends at (its room, else its spot)
      let lift=null;
      if(kind==="elev"){
        const e=m&&Array.isArray(m.elevators)?m.elevators.find(x=>isObj(x)&&x.id===end.elev):null;
        lift=LM.find(l=>l.kind==="elevator"&&l.id==="room:"+str(end.elev))||(e&&fin(e.x)&&fin(e.z)?{x0:e.x,z0:e.z,x1:e.x,z1:e.z}:null);
      }
      // never named on this leg: the destination, what the hand-over names, on the way out the front door (the hand-over says
      // it), and on the way to an elevator ride any elevator or anything within K.elevR of the one you take ('Take Elevator A' says it)
      const taken=l=>isDest(l)||l.the===closeThe||kind==="exit"&&l.kind==="exit"||
        kind==="elev"&&(l.kind==="elevator"||!!lift&&boxGap(l,lift)<=K.elevR);
      const pre=[];   // this leg's steps before numbering; text may wait for the distance to the next step
      const toInfo=()=>destInfo(m,to,C.P.length?C.P[C.P.length-1]:null);
      if(C.P.length>1&&L>=K.minLeg){
        const P=C.P,P0=P[0],E=P[P.length-1],G=groups(C),walkTo=w==="campus"&&kind==="enter";
        // 1. the start: bend groups that begin in the first K.early metres fold into it, so its chord reaches past them.
        //    By the group's first bend, not its anchor (the biggest bend): a jog across the 2 m mark folds in too. A real
        //    turn there (K.minTurn or more, anchored past K.early) stays a turn of its own.
        const fold=g=>g.s0<K.early&&(g.s<K.early||Math.abs(g.deg)<K.minTurn);
        let s0=0;for(const g of G)if(fold(g))s0=Math.max(s0,g.s1);
        const pe=pointAt(C,Math.min(L,Math.max(K.chord,s0+K.chord)));
        let d0=[pe[0]-P0[0],pe[1]-P0[1]];
        if(!(Math.hypot(d0[0],d0[1])>1e-9))d0=[P[1][0]-P0[0],P[1][1]-P0[1]];
        const c=compass(d0[0],d0[1])||"north";
        const st={k:"start",s:0,at:P0,head:bearing(d0[0],d0[1]),side:null,deg:0,lm:null,the:null,
          sub:li===0?(fromLabel?"Start"+DOT+fromLabel:""):fromPh?"From "+fromPh:""};
        if(walkTo){   // outside, between buildings: one step to the next door (the turns around the lots are noise)
          const p=parseKey(end.to),bn=p&&bName(p.b)||"the next building";
          const fl=LM.find(l=>l.id==="plaza"&&!taken(l)&&!seen(l)&&P.some((q,i)=>i>0&&segDist(l.cx,l.cz,P[i-1],q)<=K.flagR));
          if(fl){st.lm=lmRec(fl);st.the=fl.the;st.mark=fl}
          st.text=dt=>"Walk"+(fl?" past "+fl.the:"")+" to "+bn+(dt?", "+dt:"");
          st.short=pick("Walk to "+bn,"Walk to the building");
          st.deg=a0!==null?Math.round(turn(dirOf(a0),d0)):st.head;
        }else if(a0!==null){
          const th=turn(dirOf(a0),d0),ab=Math.abs(th),sd=ab<K.straight?"ahead":ab>=K.behind?"behind":th>0?"right":"left";
          const tw=sd==="ahead"?"":sd==="behind"?"turn around":"turn "+sd;
          st.side=sd;st.deg=Math.round(th);
          st.text=dt=>stepOut?(tw?(dt?"Step out, "+tw+" and go "+dt:"Step out and "+tw):(dt?"Step out and go straight "+dt:"Step out"))
            :tw?(dt?tw+" and go "+dt:tw):"Go straight"+(dt?" "+dt:"");
          st.short=pick(stepOut?(tw?"Step out, "+tw:"Step out"):tw||"Go straight");
        }else{
          const h=headTo(LM,P0,d0,l=>taken(l)||seen(l));
          if(h){st.lm=lmRec(h);st.the=h.the;st.mark=h;st.text=dt=>"Head toward "+h.the+(dt?" for "+dt:"");st.short=pick("Head toward "+h.the,"Head "+c)}
          else{st.text=dt=>"Head "+c+" ("+ON_MAP[c]+")"+(dt?" for "+dt:"");st.short=pick("Head "+c)}
          st.deg=st.head;
        }
        remember(st.mark);pre.push(st);
        // 2. 'Continue past X', at most one per long straight run [sa, sb]: nothing named lately, nor what the turn at its end
        //    names (nx), nor anything you are already in, nor what sits right at the arrival (it says enough)
        const passOn=(sa,sb,nx)=>{
          if(walkTo||!LM.length||sb-sa<=K.passRun)return null;
          const ps=pointAt(C,sa);
          const hit=passBy(C,LM,sa,sb,l=>taken(l)||seen(l)||!!nx&&sameAs(l,nx)||!(boxDist(l,ps[0],ps[1])>0)||
            kind==="dest"&&sb===L&&boxDist(l,E[0],E[1])<=K.passR);
          if(!hit)return null;
          const q0=pointAt(C,hit.s-.5),q1=pointAt(C,hit.s+.5),dir=[q1[0]-q0[0],q1[1]-q0[1]],p=hit.p,l=hit.l;
          const v=[Math.max(l.x0,Math.min(p[0],l.x1))-p[0],Math.max(l.z0,Math.min(p[1],l.z1))-p[1]];
          const inside=!(Math.hypot(v[0],v[1])>1e-6),sd=inside?null:turn(dir,v)>0?"right":"left";
          const text=inside?(l.zone?"Continue through ":"Continue past ")+l.the:"Continue past "+l.the+" on your "+sd;
          return{k:"pass",s:hit.s,at:p,head:bearing(dir[0],dir[1]),side:sd,deg:0,lm:lmRec(l),the:l.the,mark:l,text,
            short:pick(inside?(l.zone?"Through ":"Past ")+l.the:"Past "+l.the+" on your "+sd,"Past "+l.the,"Past "+l.name,"Keep going"),sub:""};
        };
        // 3. turns: grouped bends of K.minTurn or more, not folded into the start nor in the last K.tail metres. Worked out in
        //    the order they are said (the run's pass, then the turn), so what one step names the next K.recent steps do not:
        //    a turn whose best landmark was just named takes the next best, or none ('Turn left').
        const TG=walkTo?[]:G.filter(g=>!fold(g)&&g.s>=K.early&&g.s<=L-K.tail&&Math.abs(g.deg)>=K.minTurn);
        let sa=0;
        for(let i=0;i<=TG.length;i++){
          const g=TG[i],sb=g?g.s:L;   // past the last turn: the run to the leg's end
          let t=null,hit=null;
          if(g){
            const at=P[g.k],pb=pointAt(C,g.s-K.chord),pa=pointAt(C,g.s+K.chord);
            hit=lmNear(LM,at[0],at[1],[at[0]-pb[0],at[1]-pb[1]],l=>taken(l)||seen(l));
            const ab=Math.abs(g.deg),sd=g.deg>0?"right":"left";
            const verb=ab>=K.sharp?"Turn around":ab>=K.turn?"Make a sharp "+sd:ab>=K.bear?"Turn "+sd:"Bear "+sd;
            const ph=hit?" "+(hit.d<=0&&hit.l.zone?"in":"at")+" "+hit.l.the:"";
            t={k:"turn",s:g.s,at,head:bearing(pa[0]-at[0],pa[1]-at[1]),side:ab>=K.sharp?"behind":sd,deg:Math.round(g.deg),
              lm:hit?lmRec(hit.l):null,the:hit?hit.l.the:null,text:verb+ph,short:pick(verb+ph,verb),sub:""};
          }
          const ps=passOn(sa,sb,hit?hit.l:null);
          if(ps){pre.push(ps);remember(ps.mark)}
          if(t){pre.push(t);remember(hit&&hit.l)}
          sa=sb;
        }
        pre.sort((a,b)=>a.s-b.s);
        // 4. the leg's end: the arrival (side from the approach chord), or the hand-over
        if(kind==="dest"){
          const pb=pointAt(C,L-K.chord),d=[E[0]-pb[0],E[1]-pb[1]],I=toInfo(),v=I.tgt?[I.tgt[0]-E[0],I.tgt[1]-E[1]]:null,sd=sideOf(d,v);
          const text=I.subj?(sd?cap(I.subj)+" "+(I.plural?"are ":"is ")+SIDE[sd]:"You've arrived at "+I.subj):str(end.label)||"You've arrived";
          const nm=I.alt?[I.subj,...I.alt]:[I.subj,I.name];   // a desk is never cut down to just its person's name
          pre.push({k:"arrive",s:L,at:E,head:bearing(d[0],d[1]),side:sd,deg:sd?Math.round(turn(d,v)):0,lm:null,the:null,text,
            short:pick(...(sd?nm:[]).map(x=>x&&x+" "+SIDE[sd]),...(I.alt?nm:[I.name]).map(x=>x&&"Arrive at "+x),"Arrive"),sub:I.sub});
        }else pre.push(Object.assign({s:L,at:E,head:null,side:null,deg:0},cl));
      }else{
        // a leg with no walking (the elevator-pad start, or already there): its hand-over, or 'here'
        const at=C.P.length?C.P[C.P.length-1]:fin(to.x)&&fin(to.z)&&last?[to.x,to.z]:[0,0];
        if(kind==="dest"){
          const I=destInfo(m,to,at),v=I.tgt?[I.tgt[0]-at[0],I.tgt[1]-at[1]]:null,sd=a0!==null?sideOf(dirOf(a0),v):null;
          const is=I.plural?" are":" is";
          pre.push({k:"here",s:L,at,head:null,side:sd,deg:sd?Math.round(turn(dirOf(a0),v)):0,lm:null,the:null,
            text:I.subj?cap(I.subj)+is+" right here"+(sd&&sd!=="ahead"?", "+SIDE[sd]:""):"You're already here",
            short:pick(...[I.subj,...I.alt||[]].map(x=>x&&x+is+" right here"),"Right here"),sub:I.sub});
        }else pre.push(Object.assign({s:L,at,head:null,side:null,deg:0},cl));
      }
      if(cl&&cl.lm){rec=[];remember({pk:placeKey(cl.lm.name)})}   // a new world: what the hand-over names is the last place said
      const steps=pre.map((p,i)=>{
        const nx=pre[i+1],dist=nx?Math.max(0,nx.s-p.s):0,dt=distText(dist),text=tidy(typeof p.text==="function"?p.text(dt):p.text)||"Keep going";
        return{n:0,li,w,k:p.k,side:p.side||null,deg:p.deg||0,head:fin(p.head)?p.head:null,at:[p.at[0],p.at[1]],s:p.s,dist,distText:dt,
          lm:p.lm||null,text,short:p.short||fit(text,K.short),sub:str(p.sub)};
      });
      legs.push({li,w,place:place(w),short:short(w),len:L,from:fromPh,a:a0===null?null:na(a0),steps});
      all.push(...steps);
    }
    all.forEach((s,i)=>{s.n=i+1});
    const N=all.length,mins=Math.max(1,Math.ceil((len/K.walk+K.ride*rides)/60));
    const vt=via.length?", via "+(via.length>1?via.slice(0,-1).join(", ")+" and "+via[via.length-1]:via[0]):"";
    return{len,mins,rides,legs,steps:all,summary:tidy(Math.round(len)+" m, about "+mins+" minute"+(mins===1?"":"s")+", "+N+" step"+(N===1?"":"s")+vt)};
  }

  /* ---------------- following, drawing, fitting ---------------- */
  // the step to show while on leg li, 'along' metres in (NAV.track's along, 0..L):
  //   the leg's start when it asks for something first (a turn or turning around, a compass heading or a landmark to head
  //   toward, the walk to the next building) in the first K.next metres, and on up to K.hold when the step after it lies more
  //   than K.next past that (coming in the front door puts you 1.9 m in, going out 1.7 m); a plain 'Go straight' says less
  //   than what follows; else the first step more than K.next ahead; the leg's own hand-over or arrival (at s = L) stays up
  //   to the end of the leg. The step number never goes back as 'along' grows.
  // The game moves on to the next leg by changing li, so the rest only matters for an along past L + K.next (NAV.track never
  // gives one): the next leg's first step, or null after the last leg.
  function next(g,li,along){
    if(!isObj(g)||!Array.isArray(g.legs))return null;
    const a=fin(along)?along:0,i=fin(li)?Math.max(0,Math.floor(li)):0,leg=g.legs[i];
    if(isObj(leg)&&Array.isArray(leg.steps)&&leg.steps.length){
      const f=leg.steps[0],nx=leg.steps[1],hold=Math.max(K.next,K.hold);
      // the hold never hides the step after the start: only when that step lies beyond the hold (and K.next past it)
      if(isObj(f)&&f.k==="start"&&f.side!=="ahead"&&(a<=K.next||a<=hold&&!(isObj(nx)&&fin(nx.s)&&nx.s<=hold+K.next)))return f;
      for(const s of leg.steps)if(isObj(s)&&s.s>a+K.next)return s;
      const c=leg.steps[leg.steps.length-1];
      if(isObj(c)&&CLOSE.has(c.k)&&c.s+K.next>=a)return c;
    }
    for(let j=i+1;j<g.legs.length;j++){const l=g.legs[j];if(isObj(l)&&Array.isArray(l.steps)&&l.steps.length)return l.steps[0]}
    return null;
  }
  // a flat ribbon under a path: a left and a right edge vertex per path vertex, mitred up to 2x the width across;
  // a sharper join (a turn over 120 degrees) squares off both sides there and fills the outside of the bend with a bevel,
  // so the ribbon keeps its width round the corner. -> { pos: Float32Array [x,z, x,z, ...], idx: Uint16Array } | null
  function ribbon(pts,width){
    const P=[];
    if(Array.isArray(pts))for(const p of pts){
      const [x,z]=xz(p);if(!fin(x)||!fin(z))continue;
      const q=P[P.length-1];if(q&&Math.hypot(x-q[0],z-q[1])<1e-4)continue;
      P.push([x,z]);
    }
    const n=P.length;
    if(n<2||2*n>K.maxV)return null;
    const h=(fin(width)&&width>0?width:1)/2,V=[],I=[];
    const unit=(a,b)=>{const dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz);return[dx/l,dz/l]};
    let j=-1;   // the last edge pair (its left vertex): the next pair joins it with a quad
    const pair=(p,nx,nz,o)=>{const a=V.length/2;V.push(p[0]-nx*o,p[1]-nz*o,p[0]+nx*o,p[1]+nz*o);if(j>=0)I.push(j,j+1,a,j+1,a+1,a);j=a;return a};
    for(let i=0;i<n;i++){
      const din=i>0?unit(P[i-1],P[i]):unit(P[0],P[1]),dout=i<n-1?unit(P[i],P[i+1]):din;
      const r1=[-din[1],din[0]],r2=[-dout[1],dout[0]];   // right-hand normals: facing (dx,dz), right is (-dz,dx)
      const mx=r1[0]+r2[0],mz=r1[1]+r2[1],ml=Math.hypot(mx,mz),c=ml>1e-6?(mx*r1[0]+mz*r1[1])/ml:0;   // c = cos(half the turn)
      if(c>=.5){pair(P[i],mx/ml,mz/ml,h/c);continue}
      const a=pair(P[i],r1[0],r1[1],h);j=-1;
      const b=pair(P[i],r2[0],r2[1],h),m=V.length/2;
      if(ml>1e-6){V.push(P[i][0],P[i][1]);I.push(m,...(turn(din,dout)>0?[b,a]:[a+1,b+1]))}   // a right turn's outside is its left edge
    }
    if(V.length/2>K.maxV)return null;
    const pos=new Float32Array(V),idx=new Uint16Array(I);   // every triangle faces up (+y) once x,z go to 3D
    for(let i=0;i<pos.length;i++)if(!Number.isFinite(pos[i]))return null;
    return{pos,idx};
  }
  // a box around the points: padded by pad, then grown about its centre to at least minSize each way; null when empty
  function bounds(pts,pad,minSize){
    let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
    if(Array.isArray(pts))for(const p of pts){const [x,z]=xz(p);if(!fin(x)||!fin(z))continue;if(x<x0)x0=x;if(x>x1)x1=x;if(z<z0)z0=z;if(z>z1)z1=z}
    if(!(x0<=x1&&z0<=z1))return null;
    const pd=fin(pad)&&pad>0?pad:0,ms=fin(minSize)&&minSize>0?minSize:0;
    x0-=pd;z0-=pd;x1+=pd;z1+=pd;
    if(x1-x0<ms){const c=(x0+x1)/2;x0=c-ms/2;x1=c+ms/2}
    if(z1-z0<ms){const c=(z0+z1)/2;z0=c-ms/2;z1=c+ms/2}
    return{x0,z0,x1,z1};
  }

  return{build,next,turn,compass,distText,landmarks,ribbon,bounds,K,
    _t:{clean,pointAt,groups,parseKey,roomThe,elevPhrase,elevOf,destInfo,standIn,placeKey,sideOf,poss,pick,bearing,lmNear,headTo,passBy}};
})();
