// appended to render.html module via separate file
import * as THREE from 'three';
const T=THREE;
const K=0.82;                // height -> screen up (cos 35deg)
const L=30, SC=L/0.3297;     // boot metres, mesh -> metres
const bb=window.bbox;
const toeX=bb.max.x, heelX=bb.min.x;
function build(){
  const G=new T.Group();           // pitch group
  const boot=new T.Mesh(window.geo,window.bootMat);
  // mesh (x len, y wid, z up) -> world (X east, Y up, Z south), toe north (-Z)
  const m=new T.Matrix4().set( 0,-1,0,0,  0,0,1,0,  -1,0,0,0,  0,0,0,1);
  boot.matrixAutoUpdate=false; boot.matrix.copy(m).scale(new T.Vector3(SC,SC,SC)); boot.matrix.multiply(new T.Matrix4().makeTranslation(-(heelX+toeX)/2,0,0)); // sole centre at origin (before pitch)
  boot.castShadow=true; boot.receiveShadow=true;
  G.add(boot);
  // leg: vertical tube over the collar
  const cx=-0.062, top=bb.max.z;      // collar centre (mesh x), mesh units
  const r0=0.056*SC, legH=150;
  const geo=new T.CylinderGeometry(r0,r0*1.0,legH,128,400,false);
  const pos=geo.attributes.position;
  for(let i=0;i<pos.count;i++){const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);const th=Math.atan2(z,x);const h=y+legH/2; // 0 at cuff
    const bunch=Math.exp(-h/1.6);
    const w=1+0.018*Math.sin(4*th+h*0.22)+0.012*Math.sin(9*th-h*0.31+2)+0.05*bunch*(0.5+0.5*Math.sin(3*th+1.3))+0.025*Math.sin(2*th+h*0.04)+0.02*Math.sin(7*th+h*0.09+1);
    pos.setX(i,x*w);pos.setZ(i,z*w);}
  geo.computeVertexNormals();
  const uv=geo.attributes.uv;for(let i=0;i<uv.count;i++){uv.setXY(i,uv.getX(i)*8,uv.getY(i)*legH/5);}
  const legMat=new T.MeshStandardMaterial({map:window.dd,normalMap:window.dn,normalScale:new T.Vector2(1.2,1.2),roughness:0.92,color:0x7e889f});
  const leg=new T.Mesh(geo,legMat);leg.castShadow=true;leg.receiveShadow=true;
  // leg centre: collar centre in world coords (relative sole centre) , cuff 0.01 (mesh) below collar top
  const cuffY=(top-0.035)*SC, cuffZ=-( (cx-(heelX+toeX)/2)*SC )*1; // toe north: world Z = -x_mesh
  leg.position.set(0,cuffY+legH/2,cuffZ);
  G.add(leg);
  G.userData={cuffY,cuffZ,heelZ:+(L/2)};
  return {G,boot,leg,legMat};
}
const O=build();O.boot.material.color.setRGB(2.7,2.45,2.3);
const Y=new T.Group();Y.add(O.G);
const sun=new T.Vector3(-0.7071,Math.tan(38*Math.PI/180),-0.7071).normalize();
function setup(scene,{shadowOnly=false}={}){
  scene.add(Y);
  const d=new T.DirectionalLight(0xfff0dc,2.9);d.position.copy(sun).multiplyScalar(300);d.castShadow=true;
  d.shadow.mapSize.set(4096,4096);const sc=d.shadow.camera;sc.left=-150;sc.right=150;sc.top=150;sc.bottom=-150;sc.near=1;sc.far=700;d.shadow.bias=-0.0006;d.shadow.normalBias=0.05;d.shadow.radius=6;d.shadow.blurSamples=16;
  scene.add(d);scene.add(d.target);
  const h=new T.HemisphereLight(0xc4d6ff,0x6a5a48,1.9);scene.add(h);
  return d;
}
function obliqueCam(hw,hh,cx,cy,tmin,tmax){ // centre (cx,cy) in screen metres (cy up)
  const cam=new T.PerspectiveCamera();cam.matrixAutoUpdate=false;
  const vn=new T.Vector3(0,1,K).normalize();
  const a=2/(tmax-tmin),b=-(a*tmin+1);
  // t = -(vn.y*Y+vn.z*Z) ; z_ndc=a*t+b
  cam.projectionMatrix.set(
    1/hw,0,0,-cx/hw,
    0,K/hh,-1/hh,-cy/hh,
    0,-a*vn.y,-a*vn.z,b,
    0,0,0,1);
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  return cam;
}
window.poseSprite=function({pitch,yaw=0,mpp=0.05,W=700,H=1400,px=350,py=1000}){
  const r=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});
  r.setPixelRatio(1);r.setSize(W,H);r.outputColorSpace=T.SRGBColorSpace;r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=1.05;
  r.shadowMap.enabled=true;r.shadowMap.type=T.PCFSoftShadowMap;r.setClearColor(0,0);
  const sc=new T.Scene();const d=setup(sc);
  // pose: rotate about heel (world: z=+L/2, y=0) around X axis
  O.G.position.set(0,0,0);O.G.rotation.set(0,0,0);O.G.updateMatrix();
  const heel=new T.Vector3(0,0,L/2);
  const ph=pitch*Math.PI/180;
  // G rotation about X at pivot heel: p' = heel + R*(p-heel) ; so position = heel - R*heel
  O.G.rotation.x=ph;const R=new T.Matrix4().makeRotationX(ph);const hr=heel.clone().applyMatrix4(R);O.G.position.copy(heel.clone().sub(hr));
  Y.rotation.y=-yaw*Math.PI/180;Y.updateMatrixWorld(true);
  // ground plane to receive shadow on the sole's skirt? none: sprite has only boot+leg
  // camera: heel ground point (0,0,L/2) -> screen (0, -L/2 ) metres ; want at pixel (px,py)
  const hwm=W*mpp/2,hhm=H*mpp/2;
  const cx=(W/2-px)*mpp, cy2=-(H/2-py)*mpp;
  const cam=obliqueCam(hwm,hhm,cx,cy2,-400,400);
  for(const o of [O.boot,O.leg]) o.frustumCulled=false;
  r.render(sc,cam);
  const url=r.domElement.toDataURL('image/png');r.dispose();
  return url;
};
window.shadowSprite=function({pitch,yaw=0,mpp=0.15,W=1024,H=1024,px=220,py=200}){
  const r=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});
  r.setSize(W,H);r.shadowMap.enabled=true;r.shadowMap.type=T.PCFSoftShadowMap;r.setClearColor(0,0);r.setPixelRatio(1);
  const sc=new T.Scene();const d=setup(sc);
  const heel=new T.Vector3(0,0,L/2);const ph=pitch*Math.PI/180;
  O.G.rotation.set(ph,0,0);const R=new T.Matrix4().makeRotationX(ph);O.G.position.copy(heel.clone().sub(heel.clone().applyMatrix4(R)));O.G.updateMatrixWorld(true);
  const gp=new T.Mesh(new T.PlaneGeometry(1000,1000).rotateX(-Math.PI/2),new T.ShadowMaterial({opacity:1,color:0x000000}));gp.receiveShadow=true;sc.add(gp);
  const saved=[O.boot.material,O.leg.material];
  for(const o of [O.boot,O.leg]){o.material=o.material.clone();o.material.colorWrite=false;o.material.depthWrite=false;}
  const hwm=W*mpp/2,hhm=H*mpp/2;
  const cx=(W/2-px)*mpp,cy2=-(H/2-py)*mpp;
  const cam=obliqueCam(hwm,hhm,cx,cy2,-600,600);gp.frustumCulled=false;
  r.render(sc,cam);const url=r.domElement.toDataURL('image/png');r.dispose();
  O.boot.material=saved[0];O.leg.material=saved[1];
  return url;
};
window.ready2=true;

window.stampMap=function({mpp=0.03,W=420,H=1100}){
  const r=new T.WebGLRenderer({antialias:false,alpha:true,preserveDrawingBuffer:true});r.setPixelRatio(1);r.setSize(W,H);r.setClearColor(0x000000,0);
  const sc=new T.Scene();
  const mat=new T.ShaderMaterial({vertexShader:'varying float vy;void main(){vec4 w=modelMatrix*vec4(position,1.0);vy=w.y;gl_Position=projectionMatrix*viewMatrix*w;}',
   fragmentShader:'varying float vy;void main(){float v=clamp(vy/4.0,0.0,0.9999);float hi=floor(v*255.0)/255.0;float lo=fract(v*255.0);gl_FragColor=vec4(hi,lo,0.0,1.0);}',side:T.DoubleSide});
  O.G.rotation.set(0,0,0);O.G.position.set(0,0,0);Y.rotation.set(0,0,0);Y.updateMatrixWorld(true);
  const m=new T.Mesh(window.geo,mat);m.matrixAutoUpdate=false;m.matrix.copy(O.boot.matrix);m.frustumCulled=false;
  // water the pole: only sole region (< 4 m height)
  sc.add(m);
  const cam=new T.OrthographicCamera(-W*mpp/2,W*mpp/2,H*mpp/2,-H*mpp/2,0.1,200);
  cam.position.set(0,-50,0);cam.up.set(0,0,-1);cam.lookAt(0,0,0);
  r.render(sc,cam);return r.domElement.toDataURL('image/png');
};
