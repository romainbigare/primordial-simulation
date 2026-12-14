#!/bin/bash
# god_fetch.sh DIR [name...]: downloads into DIR what god.json names (with names, only what those pictures name) from
# Poly Haven (all CC0): each texture source that is not a
# layer of the game's strips (its diffuse, 2k JPEG), the relief of those god.json lists under "relief" (2k PNG), and
# each sky panorama ("sky", its tone-mapped JPEG). Files already there are kept.
set -e
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1"
cd "$1"
shift
read -r textures reliefs skies < <(python3 -I -c "import json,sys
d=json.load(open('$here/god.json'))
ps=[p for n,p in d['pictures'].items() if not sys.argv[1:] or n in sys.argv[1:]]
t=sorted({v[0] for p in ps for v in p.get('textures', {}).values() if ':' not in v[0]})
s=sorted({p['sky'] for p in ps if 'sky' in p})
r=[x for x in d['relief'] if x in t]
print(','.join(t) or '-', ','.join(r) or '-', ','.join(s) or '-')" "$@")
textures=${textures/#-/}; reliefs=${reliefs/#-/}; skies=${skies/#-/}
url() { curl -sS "https://api.polyhaven.com/files/$1" | python3 -I -c "import json,sys;d=json.load(sys.stdin);print($2)"; }
for t in ${textures//,/ }; do
  [ -f "${t}_diff_2k.jpg" ] || curl -sS -o "${t}_diff_2k.jpg" "$(url "$t" "d['Diffuse']['2k']['jpg']['url']")"
done
for t in ${reliefs//,/ }; do
  [ -f "${t}_disp_2k.png" ] || curl -sS -o "${t}_disp_2k.png" "$(url "$t" "d['Displacement']['2k']['png']['url']")"
done
for s in ${skies//,/ }; do
  [ -f "$s.jpg" ] || curl -sS -o "$s.jpg" "$(url "$s" "d['tonemapped']['url']")"
done
