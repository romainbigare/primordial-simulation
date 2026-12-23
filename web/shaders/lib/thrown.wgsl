// The thrown trees of the live map, as the programs that draw them share them (thrown.wgsl, tree_leaves.wgsl): the rows of
// the live row table that hold a tree (the layer lists them, web/src/sprite-trees.ts), and what the vertex stage finds of one.

struct TreeRows { row: array<vec4i, TREE_ROWS_MOST / 4> }
@group(0) @binding(49) var<uniform> tree_rows: TreeRows;

// A thrown tree now: its key, where it stands, its map (lib/body_tree.wgsl) and the ground's light and how much of it shows.
struct Thrown { k: Key, st: Stand, map: TreeMap, light: vec4f }

// The row of the live row table that holds the `n`th tree.
fn tree_row(n: u32) -> u32 { return u32(tree_rows.row[n / 4u][n % 4u]); }

// Whether the tree of key `k` shows at all, and the sprites it is drawn from are loaded.
fn tree_shows(k: Key) -> bool { return k.alpha > 0.0 && on_its_own(k.len, view_mpp()) > 0.0 && k.ent >= 0 && k.ent < TREES && models_ready(); }

// The tree of key `k`, which shows (`tree_shows`).
fn thrown_of(k: Key) -> Thrown {
  let st = key_stand(k);
  let ground = ground_under(st.foot);
  let age = live_ago(view_now(), k.since);
  let wet = k.alpha * on_its_own(k.len, view_mpp()) * dead_shows(k.decay, age);
  return Thrown(k, st, tree_map(k.ent, k.len, st.heading, st.air), vec4f(light_on(ground.slope), wet));
}
