"""Original procedural people and simple settlement parts; CC0 1.0."""
import math
from PIL import Image, ImageDraw

# Cloth albedo before the bake's lighting. coats.py identifies this material
# by its chromaticity, which stays constant as a sleeve turns in the light.
CLOTH = {'woman': (137,100,68), 'man': (103,113,94), 'child': (165,135,82)}

# Points are metres, x right, y forward, z up. Camera is 35 degrees above the horizon.
def render(kind, act, phase, heading, side, frame, foot, stationary=False):
    image = Image.new('RGBA', (frame, frame))
    draw = ImageDraw.Draw(image)
    angle = -math.radians(heading)
    ca, sa = math.cos(angle), math.sin(angle)
    scale = frame / side
    shapes = []
    def transform(p):
        x,y,z = p
        return (x*ca-y*sa, x*sa+y*ca, z)
    def project(p):
        x,y,z = p
        return (frame/2 + x*scale, frame*foot - (z*.8192-y*.5736)*scale)
    def poly(points, color):
        pts = [transform(p) for p in points]
        shapes.append((sum(p[1]*.8192+p[2]*.5736 for p in pts)/len(pts), [project(p) for p in pts], color))
    def ellipsoid(center, radii, color):
        # A faceted ellipsoid with directional light. Triangles are sorted with the other surfaces.
        cx,cy,cz = center; rx,ry,rz = radii
        rings, slices = 6, 10
        def p(i,j):
            lat=-math.pi/2+math.pi*i/rings; lon=2*math.pi*j/slices
            return (cx+rx*math.cos(lat)*math.cos(lon),cy+ry*math.cos(lat)*math.sin(lon),cz+rz*math.sin(lat))
        for i in range(rings):
            for j in range(slices):
                lat=-math.pi/2+math.pi*(i+.5)/rings; lon=2*math.pi*(j+.5)/slices
                nx,ny,nz=math.cos(lat)*math.cos(lon),math.cos(lat)*math.sin(lon),math.sin(lat)
                shade=.7+.3*max(0,(-nx-.5*ny+1.3*nz)/1.72)
                poly([p(i,j),p(i,j+1),p(i+1,j+1),p(i+1,j)],tuple(int(c*shade) for c in color))
    def limb(a,b,r0,r1,color):
        # Tapered segment and round joints.
        dx,dy,dz=(b[i]-a[i] for i in range(3)); length=math.sqrt(dx*dx+dy*dy+dz*dz) or 1
        u=(-dy,dx,0); ul=math.hypot(u[0],u[1])
        if ul<.001: u=(1,0,0); ul=1
        u=tuple(v/ul for v in u); v=(dy*u[2]-dz*u[1],dz*u[0]-dx*u[2],dx*u[1]-dy*u[0]); v=tuple(x/length for x in v)
        def point(c,r,t): return tuple(c[k]+r*(u[k]*math.cos(t)+v[k]*math.sin(t)) for k in range(3))
        for i in range(8):
            t=2*math.pi*i/8; t2=2*math.pi*(i+1)/8
            shade=.68+.25*max(0,math.cos(t-.7))
            poly([point(a,r0,t),point(a,r0,t2),point(b,r1,t2),point(b,r1,t)],tuple(int(c*shade) for c in color))
        ellipsoid(b,(r1,r1,r1),color)
    def box(x0,y0,z0,x1,y1,z1,color):
        pts=[(x0,y0,z0),(x1,y0,z0),(x1,y1,z0),(x0,y1,z0),(x0,y0,z1),(x1,y0,z1),(x1,y1,z1),(x0,y1,z1)]
        for ids,shade in [((0,1,5,4),.76),((1,2,6,5),.64),((2,3,7,6),.78),((3,0,4,7),.66),((4,5,6,7),.94)]:
            poly([pts[i] for i in ids],tuple(int(c*shade) for c in color))
    if kind.startswith('human-') and kind not in ('human-wall','human-roof','human-pile','human-path'):
        variant=kind.split('-')[1]; h={'woman':1.62,'man':1.75,'child':1.12}[variant]; s=h/1.75
        skin={'woman':(169,116,83),'man':(186,136,101),'child':(173,119,85)}[variant]
        cloth=CLOTH[variant]
        hair=(48,37,29); leg=(91,76,56); tau=2*math.pi*phase
        def P(x,y,z):return (x*s,y*s,(z + (.65 if act=='ride' else 0))*s)
        def L(a,b,r0,r1,c):limb(P(*a),P(*b),r0*s,r1*s,c)
        def E(a,r,c):ellipsoid(P(*a),tuple(x*s for x in r),c)
        # A cyclic stride moves feet in opposite directions; gestures use the same phase clock.
        stride=math.sin(tau) if act in ('walk','carry') and not stationary else 0
        if act=='ride':
            old_P=P
            P=lambda x,y,z:(x*s,y*s,z*s)
            E((0,0,.78),(.31,.68,.27),(119,89,64)); E((0,.68,1.25),(.16,.22,.18),(119,89,64))
            L((0,.43,.91),(0,.64,1.22),.16,.12,(119,89,64))
            E((0,.86,1.17),(.13,.16,.10),(80,60,45))
            for q in (-1,1):
                E((q*.12,.78,1.30),(.024,.024,.023),(32,27,22))
                L((q*.08,.61,1.34),(q*.10,.58,1.52),.046,.014,(76,56,42))
                for y in (-.43,.43):
                    L((q*.22,y,.67),(q*.22,y,.10),.07,.045,(94,72,54)); E((q*.22,y,.07),(.06,.09,.04),(56,47,37))
            L((0,-.65,.92),(0,-.93,.60),.07,.035,(64,48,39))
            P=old_P
        seated=act in ('sit','ride'); laying=act=='lie'
        if laying:
            E((0,0,.22),(.19,.40,.14),cloth); E((0,.42,.22),(.12,.14,.13),skin)
            for q in (-1,1):
                L((q*.10,-.30,.20),(q*.12,-.62,.11),.085,.06,leg);L((q*.12,-.62,.11),(q*.12,-.81,.10),.06,.045,skin)
                L((q*.19,.20,.20),(q*.27,-.02,.14),.06,.04,skin)
        else:
            pelvis=.94 if not seated else .64
            E((0,0,pelvis),(.18,.12,.15),leg)
            E((0,0,pelvis+.27),(.22,.13,.31),cloth)
            for q in (-1,1):
                if seated:
                    if act=='ride':
                        knee=(q*.32,.20,.30); ankle=(q*.34,.10,-.07)
                    else:
                        knee=(q*.13,.26,.46); ankle=(q*.13,.28,.08)
                else:
                    step=(phase+(0 if q==1 else .5))%1
                    travel=(.27-.54*step/.6) if step<.6 else (-.27+.54*(step-.6)/.4)
                    lift=0 if step<.6 else .08*math.sin(math.pi*(step-.6)/.4)
                    if act not in ('walk','carry') or stationary: travel=lift=0
                    knee=(q*.11,travel*.5,.51+lift*.5); ankle=(q*.11,travel,.09+lift)
                L((q*.105,0,pelvis),knee,.095,.070,leg); L(knee,ankle,.07,.044,skin)
                E((ankle[0],ankle[1]+.05,ankle[2]-.035),(.065,.12,.045),(74,57,42))
            E((0,0,pelvis+.62),(.062,.065,.09),skin)
            E((0,0,pelvis+.77),(.12,.105,.15),skin)
            E((0,-.012,pelvis+.86),(.125,.11,.09),hair)
            if variant=='woman': E((0,-.09,pelvis+.71),(.10,.08,.17),hair)
            for q in (-1,1):
                shoulder=(q*.19,0,pelvis+.49)
                if act=='talk': elbow=(q*.28,.11,pelvis+.32); hand=(q*.29,.24,pelvis+.42+.06*math.sin(tau+q))
                elif act in ('lift','carry'): elbow=(q*.23,.18,pelvis+.30); hand=(q*.13,.30,pelvis+.43+.04*math.sin(tau))
                elif act=='strike': elbow=(q*.26,.13,pelvis+.35); hand=(q*.16,.25,pelvis+.48+.18*math.sin(tau))
                elif act=='ride': elbow=(q*.25,.12,pelvis+.33); hand=(q*.19,.30,pelvis+.31)
                else: elbow=(q*.24,-q*stride*.09,pelvis+.25); hand=(q*.24,-q*stride*.18,pelvis+.07)
                L(shoulder,elbow,.07,.053,cloth);L(elbow,hand,.05,.035,skin)
            if act=='carry': E((0,.35,pelvis+.40),(.19,.14,.16),(144,115,75))
            if act=='strike':
                swing=.75-.88*math.sin(tau)
                hand=(.16,.25,pelvis+.48+.18*math.sin(tau))
                head=(.16,.25+.29*math.sin(swing),hand[2]+.29*math.cos(swing))
                L(hand,head,.024,.022,(105,74,43))
                E(head,(.055,.083,.055),(66,60,51))
    elif kind=='human-wall':
        box(-1.5,-.09,0,1.5,.09,1.55,(133,102,72))
        for x in (-1.4,-.7,0,.7,1.4):box(x-.035,-.12,0,x+.035,.12,1.55,(84,65,46))
        for z in (.35,.75,1.15):box(-1.5,-.12,z,1.5,.12,z+.035,(97,72,49))
    elif kind=='human-roof':
        # Thatched slopes. Each course laps over the one below it.
        for direction in (-1,1):
            for row in range(5):
                y0=row*.21; y1=y0+.23
                z0=2.3-.8*y0; z1=2.3-.8*y1
                for i in range(28):
                    x=i*.12-1.68
                    tone=((i*37+row*17)%19)-row*4
                    color=(171+tone,130+tone,72+tone)
                    poly([(x,y0*direction,z0),(x+.125,y0*direction,z0),
                          (x+.125,y1*direction,z1),(x,y1*direction,z1)],color)
                limb((-1.68,y1*direction,z1),(1.68,y1*direction,z1),.014,.014,(106,78,46))
        limb((-1.69,0,2.31),(1.69,0,2.31),.048,.048,(106,77,48))
    elif kind=='human-pile':
        for i in range(5):
            x=(i%3-1)*.19;y=(i//3)*.18-.1;ellipsoid((x,y,.15+i*.025),(.18,.15,.14),(135+i*4,108+i*3,73+i*2))
    elif kind=='human-path':
        box(-1.5,-.35,.006,1.5,.35,.012,(145,124,91))
        for i in range(18):
            x=-1.4+(i*37%280)/100;y=((i*53%60)-30)/100;ellipsoid((x,y,.02),(.045,.025,.012),(111,99,81))
    for _,points,color in sorted(shapes,key=lambda x:x[0]):draw.polygon(points,fill=(*color,255))
    return image
