// Reserve a fifth of the ground contrast under overlapping fog, shadow, smoke and storm.
// This bound applies below the overhead banks, which clear on approach. Exclude flames and bolts.
const AIR_MIST_MAX = 0.48; const AIR_MAX = 0.54;
const SMOKE_MAX = 0.34;
const LAND_CONTRAST = 0.20;
const STORM_MAX = 1.0 - LAND_CONTRAST / ((1.0 - AIR_MAX) * (1.0 - SMOKE_MAX));
