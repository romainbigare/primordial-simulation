import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plain } from './kit.mjs';
const { TrailHistory } = new Function('bodyWidthM', `${plain('trail-history')}\nreturn { TrailHistory };`)(b => b.lengthM * 0.25);
const key = (t0, x = 0, velocity = 1, duration = 4) => ({ p0:[x, 2], v:[velocity, 0], t0, t1:t0+duration, alpha:1, lengthM:2 });

/** The visible legs of a history. */
const legsOf = h => h.near([-1e9, -1e9, 1e9, 1e9]);
test('small contiguous updates across keys form one visit; a repeat marks the full leg', () => {
  const h = new TrailHistory(); h.observe(1, key(0,0,1,2), 0);
  for (let i=1;i<=200;i++) h.observe(1,key(0,0,1,2),i/100);
  h.observe(1,key(2,2,1,2),2);
  for (let i=1;i<=200;i++) h.observe(1,key(2,2,1,2),2+i/100);
  assert.equal(legsOf(h).length, 0);
  h.observe(2,key(5),5); h.observe(2,key(5),9);
  const legs = legsOf(h); assert.equal(legs.length,1);
  assert.ok(legs[0].a[0] < .001 && legs[0].b[0] > 3.99, JSON.stringify(legs[0]));
  assert.equal(legs[0].visits,2);
});
test('reversal repeats a visit; a nearby distinct lane does not', () => {
  const h = new TrailHistory(); h.observe(1,key(0),0); h.observe(1,key(0),4);
  const reverse = { ...key(4,4,-1), p0:[4,2] };
  h.observe(1,reverse,4); h.observe(1,reverse,8);
  assert.equal(legsOf(h)[0].visits,2);
  const other = { ...key(9), p0:[0,3] };
  h.observe(2,other,9); h.observe(2,other,13);
  assert.equal(legsOf(h)[0].visits,2);
});
test('edit, rewind and a long invisible gap cannot create stale traffic', () => {
  const h = new TrailHistory(); h.observe(1,key(0),0); h.observe(1,key(0),4);
  h.observe(2,key(5),5); h.observe(2,key(5),9); assert.ok(legsOf(h).length);
  h.clear([0,0,4,4]); assert.equal(legsOf(h).length,0);
  h.observe(1,key(10),10); h.observe(1,key(10),50); assert.equal(legsOf(h).length,0);
  h.observe(2,key(2),2); assert.equal(legsOf(h).length,0);
});

test('a late key update accounts for both sides of a continuous key boundary', () => {
  const h = new TrailHistory();
  h.observe(1,key(0,0,1,2),0);
  h.observe(1,key(2,2,1,2),3);
  h.observe(1,key(2,2,1,2),4);
  h.observe(2,key(5),5); h.observe(2,key(5),9);
  const legs = legsOf(h);
  assert.equal(legs.length,1);
  assert.ok(legs[0].b[0] >= 3.99);
  assert.equal(legs[0].visits,2);
});
test('history and repeated visits have fixed limits', () => {
  const h = new TrailHistory(), far = key(0,0,4*8200,1);
  h.observe(1,far,0); h.observe(1,far,1);
  assert.equal(h.legs.size,8192);
  const p = new TrailHistory();
  for (let i=0;i<750;i++) { const k=key(i*5); p.observe(i,k,i*5); p.observe(i,k,i*5+4); }
  assert.equal(legsOf(p)[0].visits,720);
});
