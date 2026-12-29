## People and settlement sprites

The `human-*` packs are original procedural geometry by this project, dedicated to the public domain under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). `bake/people_shapes.py` builds their bodies, clothing,
mount and parts, and `bake/people.py` renders them into the animal pack format. Run the animal bake first, then run
`python3 web/textures/bake/people.py` from the repository root. They use the same five headings, cells and pack loader
as the animals. The wall and roof share a ground-center anchor. The path and pile have their own ground-center anchors.
