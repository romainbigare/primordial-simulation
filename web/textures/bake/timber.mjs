// Dead timber and young conifers, metres with Y up and the lowest point on the ground.
import { CatmullRomCurve3, Color, Vector3 } from 'three';
import { wood } from './twigs.mjs';

const { PI, sin, cos } = Math;
const V = (x, y, z) => new Vector3(x, y, z);
const colour = hex => new Color(hex);
const PALETTE = {
  bark: colour(0x604c3e), heart: colour(0x9b795b), pale: colour(0xa99a80),
  bleached: colour(0xc1b6a0), char: colour(0x302a26), ash: colour(0x5a5148),
  roots: colour(0x897966), green: colour(0x315942), newGreen: colour(0x71865b),
};
const point = (a, b, t) => a.clone().lerp(b, t);
const radial = a => V(cos(a), 0, sin(a));

// One buffer per material; all positions are already in the model's coordinate system.
function builder(seed) {
  const shared = wood(seed, { indexed: false, ground: true });
  const random = shared.random, range = (a, b) => a + (b - a) * random();
  const tri = (a, b, c, shade, leaf = false) => shared.triangle(a, b, c, shade, leaf);
  // Curved rings and continuous bark streaks keep a weathered limb from reading as a faceted pole.
  function tube(points, radii, base, sides = 9) {
    const curve = new CatmullRomCurve3(points, false, 'centripetal');
    const length = curve.getLength(), steps = Math.max(points.length - 1, Math.ceil(length / (radii[0] > .1 ? .18 : .35)));
    const grain = Array.from({ length: sides }, () => range(.69, 1.18));
    const phase = range(0, 2 * PI); let prev = null, axis = null;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, segment = Math.min(Math.floor(t * (radii.length - 1)), radii.length - 2);
      const f = t * (radii.length - 1) - segment, radius = radii[segment] * (1 - f) + radii[segment + 1] * f;
      const p = curve.getPoint(t), tangent = curve.getTangent(t).normalize();
      if (!axis || Math.abs(axis.dot(tangent)) > .95) axis = (Math.abs(tangent.y) > .9 ? V(1, 0, 0) : V(0, 1, 0));
      axis.addScaledVector(tangent, -axis.dot(tangent)).normalize();
      const cross = new Vector3().crossVectors(tangent, axis).normalize();
      const ring = Array.from({ length: sides }, (_, j) => {
        const a = 2 * PI * j / sides;
        const ridges = 1 + .075 * sin(5 * a + phase) + .035 * sin(9 * a - 2.4 * t + phase);
        return p.clone().addScaledVector(axis, cos(a) * radius * ridges).addScaledVector(cross, sin(a) * radius * ridges);
      });
      if (prev) for (let j = 0; j < sides; j++) {
        const next = (j + 1) % sides, c = base.clone().multiplyScalar(grain[j] * range(.92, 1.08));
        tri(prev[j], ring[j], ring[next], c); tri(prev[j], ring[next], prev[next], c);
      }
      prev = ring;
    }
  }
  return { random, range, tri, tube, finish: shared.meshes };
}

// A broken end is a jagged ring of pale exposed splinters, not a flat cut.
function splinters(b, origin, direction, radius, length, tint) {
  const along = direction.clone().normalize(), ref = Math.abs(along.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0);
  const u = new Vector3().crossVectors(along, ref).normalize(), v = new Vector3().crossVectors(along, u).normalize();
  for (let i = 0; i < 11; i++) {
    const a = 2 * PI * i / 11, da = PI / 11, r = radius * b.range(0.55, 1.03);
    const rim = (angle, rr) => origin.clone().addScaledVector(u, cos(angle) * rr).addScaledVector(v, sin(angle) * rr);
    const p = rim(a - da, r), q = rim(a + da, r * b.range(.8, 1)), tip = rim(a, r * b.range(.35, .8)).addScaledVector(along, length * b.range(.35, 1));
    b.tri(p, q, tip, tint.clone().multiplyScalar(b.range(.75, 1.3)));
  }
}

function brokenBranch(b, from, dir, length, radius, tint, split = true) {
  const end = from.clone().addScaledVector(dir, length);
  const mid = point(from, end, .58).add(V(b.range(-.08, .08), b.range(-.08, .08), b.range(-.08, .08)));
  b.tube([from, mid, end], [radius, radius * .68, radius * .22], tint);
  if (split) splinters(b, end, dir, radius * .21, radius * 1.5, PALETTE.heart);
}

// A torn root plate has an irregular core, broken buttresses and branching fine roots.
function rootPlate(b, base) {
  const n = 19, outer = [];
  for (let i = 0; i < n; i++) {
    const a = 2 * PI * i / n, r = b.range(.48, 1.03);
    outer.push(base.clone().add(V(b.range(-.25,-.08), Math.cos(a) * r, Math.sin(a) * r * .78)));
  }
  for (let i = 0; i < n; i++) {
    const a = outer[i], c = outer[(i + 1) % n], middle = point(base, a, b.range(.33,.52));
    b.tri(base, middle, c, PALETTE.roots.clone().multiplyScalar(b.range(.65,1.03)));
    b.tri(middle, a, c, PALETTE.heart.clone().multiplyScalar(b.range(.72,1.1)));
    const end = a.clone().add(V(b.range(-.75,-.25), b.range(-.28,.24), b.range(-.55,.55)));
    const mid = point(a, end, .55).add(V(-.1,b.range(-.08,.08),b.range(-.08,.08)));
    b.tube([base,middle,a,mid,end],[.14,.12,.07,.035,.009],PALETTE.roots);
    for (let j=0;j<2;j++) {
      const p=point(a,end,b.range(.25,.75)), q=p.clone().add(V(b.range(-.28,-.06),b.range(-.22,.22),b.range(-.30,.30)));
      b.tube([p,point(p,q,.55),q],[.018,.010,.003],PALETTE.roots,7);
    }
  }
}

// A heavy, roughly broken bole retains short limbs and the exposed root plate.
function uprooted() {
  const b = builder(1541), bark = PALETTE.bark, base = V(0, .56, 0), tip = V(4.8, .42, .35);
  b.tube([base, V(1.1,.54,.04), V(2.5,.48,.18), V(3.8,.44,.26), tip], [.54,.48,.41,.34,.27], bark, 14);
  splinters(b, tip, V(1,.04,.05), .27, .62, PALETTE.heart);
  rootPlate(b, base);
  for (let i=0;i<13;i++) {
    const t=b.range(.14,.92), p=point(base,tip,t), a=b.range(0,2*PI);
    p.y+=.26; brokenBranch(b,p,V(b.range(-.2,.45),b.range(.18,.55),sin(a)*.7).normalize(),b.range(.20,.7),b.range(.04,.11),bark);
  }
  return b.finish();
}

// Twisted beach wood: grey exposed sapwood, knots, and broken smaller forks.
function drift(name) {
  const roots = name === 'salt_roots', b = builder(roots ? 2209 : 907), tint = roots ? PALETTE.pale : PALETTE.bleached;
  if (!roots) {
    const a=V(0,.21,0), c=V(3.1,.23,.38);
    const spine=[a,V(.65,.29,-.10),V(1.45,.58,-.23),V(2.3,.55,.03),c];
    b.tube(spine,[.22,.20,.15,.12,.085],tint,11);
    const curve=new CatmullRomCurve3(spine,false,'centripetal');
    for (let i=0;i<7;i++) { const t=.15+.11*i,p=curve.getPoint(t);brokenBranch(b,p,V(b.range(.1,.55),b.range(.1,.45),i%2?-.7:.7).normalize(),b.range(.45,1.1),b.range(.035,.07),tint); }
    splinters(b,c,V(1,-.3,.4),.09,.28,PALETTE.heart);
  } else {
    const crown=V(0,.46,0), end=V(2.2,.24,.35);
    b.tube([crown,V(.65,.56,-.1),V(1.35,.45,.02),end],[.31,.25,.19,.13],tint,11);
    splinters(b,end,V(1,-.05,0),.09,.3,PALETTE.heart);
    for (let i=0;i<10;i++) {
      const a=2*PI*i/10+b.range(-.2,.2), len=b.range(.65,1.65), end=V(-.3+cos(a)*len,Math.max(.025,.25+.26*sin(a)),sin(a)*len*.65);
      const mid=point(crown,end,.55).add(V(b.range(-.2,.1),b.range(.05,.24),b.range(-.08,.08)));
      b.tube([crown,mid,end],[.105,.065,.012],tint);
      if(i%2===0) brokenBranch(b,mid,V(-.4,.1,b.range(-.8,.8)).normalize(),b.range(.25,.6),.035,tint,false);
    }
  }
  return b.finish();
}

// Broken charred stems retain staggered splinters, twisted side limbs and shorter dead twigs.
function snag(name) {
  const fork=name==='fork_snag', b=builder(fork?6701:1749), char=PALETTE.char;
  const height=fork?5.0:5.7, p0=V(0,.02,0), p1=V(.12,height*.35,.04), p2=V(fork?-.12:.16,height*.68,.1), p3=V(fork?-.30:.12,height,.13);
  b.tube([p0,p1,p2,p3],[.44,.38,.29,.20],char,13);
  // Long torn staves stop at different heights, exposing pale charred heartwood.
  for(let i=0;i<14;i++) {
    const a=2*PI*i/14, r=b.range(.06,.19), start=p3.clone().add(V(r*cos(a),b.range(-.15,.08),r*sin(a)));
    const end=start.clone().add(V(b.range(-.16,.16),b.range(.12,.85),b.range(-.16,.16)));
    const width=b.range(.018,.055), side=V(-sin(a)*width,0,cos(a)*width);
    b.tri(start.clone().sub(side),start.clone().add(side),end,PALETTE.ash.clone().multiplyScalar(b.range(.60,1.1)));
  }
  for(let i=0;i<6;i++) {
    const a=2*PI*i/6, d=radial(a), foot=p0.clone().addScaledVector(d,b.range(.55,.85)); foot.y=.04;
    b.tube([V(0,.55,0),V(d.x*.23,.24,d.z*.23),foot],[.15,.11,.025],char);
  }
  if(fork) {
    const split=point(p1,p2,.54), top=V(1.4,4.45,-.25);
    b.tube([split,V(.45,3.2,-.04),V(1.0,3.9,-.12),top],[.24,.20,.14,.10],char,11);
    splinters(b,top,V(.25,1,-.1),.10,.36,PALETTE.ash);
  } else {
    const split=point(p1,p2,.7);brokenBranch(b,split,V(.75,.42,.2).normalize(),1.35,.19,char);
    const slice=V(.15,4.8,.12);splinters(b,slice,V(.35,.9,.05),.19,.55,PALETTE.ash);
  }
  for(let i=0;i<16;i++) {
    const t=b.range(.20,.90), p=t<.35?point(p0,p1,t/.35):t<.68?point(p1,p2,(t-.35)/.33):point(p2,p3,(t-.68)/.32);
    const a=i*2.4+b.range(-.35,.35), dir=V(cos(a),b.range(.05,.45),sin(a)).normalize(), len=b.range(.35,1.25);
    brokenBranch(b,p,dir,len,b.range(.04,.12),char,i%2===0);
    if(i%3===0) {
      const branch=point(p,p.clone().addScaledVector(dir,len),.58), twig=dir.clone().add(V(b.range(-.5,.5),b.range(.1,.45),b.range(-.5,.5))).normalize();
      brokenBranch(b,branch,twig,b.range(.20,.55),.025,char,false);
    }
  }
  return b.finish();
}

// Needles stay attached to their woody spray rather than forming broad floating sheets.
function spray(b, start, end, width, tint) {
  const d=end.clone().sub(start), along=d.clone().normalize(), side=new Vector3(-d.z,0,d.x).normalize();
  const count=10;
  for(let j=0;j<count;j++) {
    const t=(j+.25)/count, p=point(start,end,t), reach=width*sin(PI*(.1+.82*t));
    for(const sign of [-1,1]) for(let k=0;k<3;k++) {
      const q=p.clone().addScaledVector(along,k*.008), direction=side.clone().multiplyScalar(sign).addScaledVector(along,b.range(.2,.55)).add(V(0,b.range(-.28,.2),0)).normalize();
      const length=reach*b.range(.42,.95), tip=q.clone().addScaledVector(direction,length), half=b.range(.006,.014);
      const edge=new Vector3().crossVectors(direction,along).normalize().multiplyScalar(half);
      b.tri(q.clone().sub(edge),q.clone().add(edge),tip,tint.clone().multiplyScalar(b.range(.75,1.2)),true);
    }
  }
}

function young(name) {
  const torn=name==='torn_sapling', b=builder(torn?1291:2927), height=torn?2.7:3.5, top=V(torn?.18:.08,height,0);
  b.tube([V(0,0,0),V(.03,height*.42,0),top],[.095,.065,.012],PALETTE.bark,8);
  const levels=torn?9:13;
  for(let j=0;j<levels;j++) {
    const t=.12+.82*j/levels, y=height*t, centre=V(top.x*t,y,0), radius=(torn?1.0:1.2)*(1-t)*b.range(.8,1.18), count=torn?4:5;
    for(let i=0;i<count;i++) {
      const a=2*PI*i/count+j*2.4+b.range(-.18,.18), len=radius*b.range(.65,1.05), dir=radial(a);
      const end=centre.clone().addScaledVector(dir,len).add(V(0,b.range(-.22,.02)*len,0));
      b.tube([centre,point(centre,end,.6),end],[.027*(1-t),.016*(1-t),.004],PALETTE.bark,5);
      if(torn && ((j+2*i)%5===0 || (cos(a)>.45 && j>3 && j<7))) { splinters(b,end,dir,.012,.09,PALETTE.heart);continue; }
      const tint=PALETTE.green.clone().lerp(PALETTE.newGreen,b.range(.05,.4));
      spray(b,point(centre,end,.22),end,Math.max(.025,len*.18),tint);
      if(len>.25) for(const sign of [-1,1]) {
        const at=point(centre,end,.54), sid=V(-dir.z,0,dir.x).multiplyScalar(sign);
        const q=at.clone().addScaledVector(dir,len*.28).addScaledVector(sid,len*.3).add(V(0,-.04,0));
        b.tube([at,point(at,q,.6),q],[.009,.006,.002],PALETTE.bark,5);
        spray(b,at,q,len*.12,tint);
      }
    }
  }
  return b.finish();
}

/** Build one named timber or sapling model as meshes in metres. */
export function grow(name) {
  if (name === 'uprooted_stem') return uprooted();
  if (name === 'tide_branch' || name === 'salt_roots') return drift(name);
  if (name === 'split_spire' || name === 'fork_snag') return snag(name);
  if (name === 'new_spruce' || name === 'torn_sapling') return young(name);
  throw new Error(`Unknown timber model: ${name}`);
}
