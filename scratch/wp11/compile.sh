#!/bin/bash
# bash scratch/wp11/compile.sh base|full|rgba8|nocrowns|noground (from the repo root): when each program of the page is made, on a page of the build: base (11b43aa1), this commit, or this commit with crowns_at or mark_ground stubbed.
set -e
v=$1; mkdir -p out/wp11c
export PLAYWRIGHT=${PLAYWRIGHT:-/opt/node22/lib/node_modules/playwright}
if [ "$v" = base ]; then
  rm -rf ../wp11-base; git worktree add -f ../wp11-base 11b43aa1
  ln -s "$PWD/web/node_modules" ../wp11-base/web/node_modules
  (cd ../wp11-base/web && npm run build 2>&1 | tail -1)
  NAMES=land,marks,reach,cover LOOK_DIST=$PWD/../wp11-base/web/dist node scratch/wp11/compile.mjs base 2>&1 | grep COMPILE | tee out/wp11c/base.log
  exit 0
fi
case $v in
  nocrowns) sed -i 's|^fn crowns_at(at: vec2f) -> f32 { return .*|fn crowns_at(at: vec2f) -> f32 { return 0.0; }|' web/shaders/lib/cover_patch.wgsl ;;
  noground) sed -i 's|^fn mark_ground(l: i32, at: vec2f) -> f32 { return .*|fn mark_ground(l: i32, at: vec2f) -> f32 { return 1.0; }|' web/shaders/lib/cover_patch.wgsl ;;
  rgba8) sed -i "s|ground: \[{ to: 'rgba16float'|ground: [{ to: 'rgba8unorm'|" web/src/gpu-uses.ts ;;
  nofinish) sed -i 's|drawn(); this.gl.finish(); draw_ms = Math.round(performance.now() - now);|drawn();|' web/src/gpu-webgl2-programs.ts ;;
  full) ;;
esac
(cd web && npm run build 2>&1 | tail -1)
node scratch/wp11/compile.mjs $v 2>&1 | grep COMPILE | tee out/wp11c/$v.log
git checkout web/shaders web/src
