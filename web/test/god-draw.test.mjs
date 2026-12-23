// Where the tag of an arrow goes on the map (web/src/god-draw.ts). Run after `npx tsc -p .`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';

const { tagPlace } = new Function(`${plain('god-draw')}\nreturn { tagPlace };`)();

test('a tag stays in the view and off its arrow, whichever way the arrow points and where its tail leaves the view', () => {
  const view = [400, 400], size = [140, 22];
  for (const mid of [[200, 200], [200, 12], [200, 390], [12, 200], [388, 200], [30, 30]]) {
    for (let turn = 0; turn < 16; turn++) {
      const a = (turn / 16) * 2 * Math.PI, along = t => [mid[0] + Math.cos(a) * t, mid[1] + Math.sin(a) * t];
      const [x, y] = tagPlace(along(17), along(-17), size, view), said = `middle ${mid}, turn ${turn}: ${[x, y]}`;
      assert.ok(x >= 70 && x <= 330 && y >= 11 && y <= 389, said);
      for (let t = -17; t <= 17; t++) assert.ok(Math.abs(along(t)[0] - x) >= 70 || Math.abs(along(t)[1] - y) >= 11, said);
    }
  }
});
