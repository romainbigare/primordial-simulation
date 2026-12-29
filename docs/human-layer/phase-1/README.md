# A calm day

The [scene](../../../web/look/bench/people.json) supplies all the people and parts. No person in it is a saved animal.
The deer uses an existing animal sprite. The [people and building parts](art.md) are procedural art.

## Watch the bench

Use the [picture tool](../../../web/look/README.md) from `web/` after installing the project dependencies.
The bench uses the same live layers and shaders as the map. It needs no saved world.

```sh
npm run look -- bench look/bench/people.json ../out/day
npm run look -- bench look/bench/people-fast.json ../out/fast
npm run look -- bench look/bench/people-phone.json ../out/phone --phone yes --cost yes
```

For a film, put a copy of the day scene in the output folder. Replace `times` with
`"film": {"seconds": 60, "fps": 12}`. Use a single value for `camera.mpp` to film one zoom.
The phone scene checks the layout with 200 bodies. For each picture the bench finishes the motion keys
due at that instant. The live map spreads that work across frames.

## Compare 200 walkers locally

Run the comparison from `web/` in a phone-sized browser. Use local tests only for this review.

```sh
node look/device.mjs --bench crowd --local yes --out ../out/crowd-local
```

The bench uses two sprite packs and the icon sheet. It needs no saved world.
The camera and walking speed stay fixed. The page shows deer, people, people and deer in that order.
It waits for the initial motion keys, reads a picture and lets each scene run for a second.
It then records five seconds of frame gaps with the live map's time limit for making keys.

Inspect `deer-phone.png` and `people-phone.png` for ten rows of twenty walkers each.
In `crowd.json`, compare the frame rate and the 95th percentile gap in milliseconds in both pairs.
These timings describe the local renderer. They cannot establish frame rate on an iPhone.

## What to check

At 20 seconds, follow the carrier past the new wall. At 40 seconds, follow the child past the roof.
Both keep the same pace. Only the new part fades in. The builder stands outside the front wall.
Zoom out and look for the sign. In fast gear the bodies fade away and the path and building remain.

Each act has a start time in seconds from the person's arrival. Its position is in metres from the scene centre.
The next act starts where the last one ends. A month lasts 20 seconds. The source gives the renderer the same
motion key across a month boundary unless a new act starts. The GPU advances walking by distance. A gesture at
rest advances through the same frames on the live clock.

The scene author gives each act a clear path and a place to stand. The bench does not solve routes or teach
anyone to build. Those questions belong to the simulation.

## Drawing cost

The shared row holds five texels of four 32-bit numbers, or 80 bytes per key. The day scene at the closest
zoom has six people, seven parts and one deer. The 14 keys take 1,120 bytes. The phone scene has 200 people,
or 16,000 bytes of keys. These numbers cover the keys alone. Only changed rows need to go to the GPU.

Living bodies share one draw. The renderer uses the packed edges of each pose to bound both the body
and its shadow. It mirrors the edges with the pose and projects them along the light. The clear margins
of a narrow figure therefore add no width to its shadow.

The generated fragment programs contain about 31,200 characters for
living bodies and 57,100 for bodies that lie dead. The 84 people and building packs take about 3.7 MB
on disk. The live page asks for packs by need. The bench asks ahead for every look in the scene so a new
wall can appear on time.
