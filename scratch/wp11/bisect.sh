#!/bin/bash
# bash scratch/wp11/bisect.sh a|b|c1|c2|e|g (from the repo root): the page built with the ground job changed as named, and when each program is made and how long its first draw took (draw_ms):
#  a  the ground's fragment body is a constant (no call into the plant model)       b  the loops stay, every call inside them is a constant
#  c1 the loops over lattices, kinds and groups are fixed ones (the driver may unroll them), the draws' loop rolled        c2 the draws' loop fixed too
#  e  ground is the last program the page makes ahead                                g  ground is not made ahead at all
set -e
v=$1; mkdir -p out/wp11c
export PLAYWRIGHT=${PLAYWRIGHT:-/opt/node22/lib/node_modules/playwright}
names=land,marks,reach,cover,ground,members,still,lines,signs
python3 - "$v" <<'P'
import sys, re
v = sys.argv[1]
def edit(path, f):
    s = open(path).read(); t = f(s)
    assert t != s, (path, v); open(path, 'w').write(t)
G = 'web/shaders/lib/mark_ground.wgsl'; F = 'web/shaders/ground.wgsl'; M = 'web/src/map.ts'
if v == 'a': edit(F, lambda s: s.replace('let sums = ground_sums(l, sq, ground_patch.x);', 'let sums = vec2f(f32(l) + 1.0, 0.5);'))
if v == 'b':
    edit(G, lambda s: re.sub(r'    let q = plant_of\(.*?\n    sum \+= plant_ground\(q, model_fit\(q\)\);', '    sum += r.x * size;', s, flags=re.S))
if v in ('c1', 'c2'):
    edit(F, lambda s: s.replace('rolled(COVER_LATTICES)', 'COVER_LATTICES'))
    edit(G, lambda s: s.replace('c < rolled(4)', 'c < 4').replace('g < rolled(GROUPS)', 'g < GROUPS'))
    if v == 'c2': edit(G, lambda s: s.replace('rolled(GROUND_DRAWS)', 'GROUND_DRAWS'))
if v == 'e': edit(M, lambda s: s.replace("'ground', 'marks', 'reach', 'cover', 'members', 'still', 'lines', 'signs']", "'marks', 'reach', 'cover', 'members', 'still', 'lines', 'signs', 'ground']"))
if v == 'g': edit(M, lambda s: s.replace("'land', 'ground', 'marks'", "'land', 'marks'"))
P
[ "$v" = g ] && names=land,marks,reach,cover,members,still,lines,signs
(cd web && npm run build 2>&1 | tail -1)
NAMES=$names node scratch/wp11/compile.mjs bis-$v 2>&1 | grep COMPILE | tee out/wp11c/bisect-$v.log
git checkout web/shaders web/src
