// All three passes draw independently. Reserve a fifth of the ground contrast even under overlapping
// fog, shadow, smoke and storm. Alpha here is for obscuring air only, excluding emissive flames and bolts.
const AIR_MIST_MAX = 0.48; const AIR_CLOUD_MAX = 0.12;
const SMOKE_MAX = 0.34;
const LAND_CONTRAST = 0.20;
const STORM_MAX = 1.0 - LAND_CONTRAST / ((1.0 - AIR_MIST_MAX) * (1.0 - AIR_CLOUD_MAX) * (1.0 - SMOKE_MAX));
