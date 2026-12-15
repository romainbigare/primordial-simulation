# python3 scratch/wp11/stub.py full|union|plant|fit (from the repo root): stubs one piece of the ground job's plant model in web/shaders, to time the ground program's first draw without it (scratch/wp11/ground_gap.sh restores the files).
import re, sys
v = sys.argv[1]
def body(path, head):
    s = open(path).read(); i = s.index(head); j = s.index('{', s.index(')', i)); depth = 0
    for k in range(j, len(s)):
        depth += (s[k] == '{') - (s[k] == '}')
        if depth == 0: return s, i, j, k + 1
    raise SystemExit('no end: ' + head)
def stub(path, head, text):
    s, i, j, k = body(path, head); open(path, 'w').write(s[:j] + '{ ' + text + ' }' + s[k:])
if v == 'union':
    stub('web/shaders/lib/models.wgsl', 'fn boxes_union(', 'var t = 0.0; for (var i = 0; i < n; i++) { t += 2.0 * boxes[i].x * boxes[i].y * boxes[i].z; } return t;')
elif v == 'plant':
    stub('web/shaders/lib/mark.wgsl', 'fn plant_of(', 'var p: Plant; p.at = c; p.d = size + 0.1 * z; p.h = size + 0.1 * z + 0.1 * r.x + 0.01 * up + 0.01 * crowns + 0.01 * tint + 0.01 * wades + 0.01 * salt + 0.01 * f32(l + t + sq.x); return p;')
elif v == 'fit':
    stub('web/shaders/lib/models.wgsl', 'fn model_fit(', 'return ModelFit(0, q.d, q.h, 1.0, 1.0, 0.0);')
elif v != 'full': raise SystemExit('full|union|plant|fit')
