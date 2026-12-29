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
due at that instant. The live map spreads that work across frames. Only the device test on a real iPhone
can settle frame rate.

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
