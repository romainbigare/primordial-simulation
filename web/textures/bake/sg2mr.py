# sg2mr.py IN.glb OUT.glb: rewrites KHR_materials_pbrSpecularGlossiness materials as metal-roughness (diffuse -> base colour)
import sys,json,struct
b=open(sys.argv[1],'rb').read()
jl=struct.unpack('<I',b[12:16])[0]; j=json.loads(b[20:20+jl]); rest=b[20+jl:]
for m in j['materials']:
    sg=m.get('extensions',{}).pop('KHR_materials_pbrSpecularGlossiness',None)
    if sg is not None:
        pbr={'metallicFactor':0.0,'roughnessFactor':0.8}
        if 'diffuseTexture' in sg: pbr['baseColorTexture']=sg['diffuseTexture']
        if 'diffuseFactor' in sg: pbr['baseColorFactor']=sg['diffuseFactor']
        m['pbrMetallicRoughness']=pbr
    if not m.get('extensions'): m.pop('extensions',None)
j['extensionsUsed']=[e for e in j.get('extensionsUsed',[]) if e!='KHR_materials_pbrSpecularGlossiness']
if not j['extensionsUsed']: j.pop('extensionsUsed')
if 'extensionsRequired' in j: j['extensionsRequired']=[e for e in j['extensionsRequired'] if e!='KHR_materials_pbrSpecularGlossiness']; 
if not j.get('extensionsRequired',True): j.pop('extensionsRequired')
js=json.dumps(j,separators=(',',':')).encode(); js+=b' '*((4-len(js)%4)%4)
out=b'glTF'+struct.pack('<II',2,12+8+len(js)+len(rest))+struct.pack('<I',len(js))+b'JSON'+js+rest
open(sys.argv[2],'wb').write(out)
