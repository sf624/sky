#version 300 es
#include "scene/head.glsl"

#include "scene/air.glsl"

#include "tone.glsl"

#include "scene/night.glsl"

#include "scene/light.glsl"

#include "scene/air-table.glsl"

#include "scene/helpers.glsl"

#include "scene/clouds/weather.glsl"
#include "scene/clouds/shape.glsl"

#include "scene/clouds/maps.glsl"

//[ middle clouds
#include "scene/middle.glsl"

//]
#include "scene/clouds/shadows.glsl"

#include "scene/clouds/march.glsl"
#include "scene/clouds/mist.glsl"

#include "scene/sea.glsl"

#include "scene/cirrus/sheets.glsl"

#include "scene/cirrus/ice.glsl"
#include "scene/cirrus/march.glsl"

#include "scene/distance.glsl"

#ifdef CIRRUS_PASS
#include "scene/pass/cirrus.glsl"
#elif defined(SHADOW_MAP)
#include "scene/pass/shadow-map.glsl"
#elif defined(TOPS_MAP)
#include "scene/pass/tops-map.glsl"
#elif defined(AIR_LUT)
#include "scene/pass/air-table.glsl"
#elif defined(SKY_LIGHT)
#include "scene/pass/sky-light.glsl"
#else
#include "scene/pass/view-ray.glsl"

#ifdef CLOUD_PASS
#include "scene/pass/clouds.glsl"
//[ middle clouds
#elif defined(MID_MAP)
#include "scene/pass/mid-map.glsl"
#elif defined(MID_PASS)
#include "scene/pass/middle.glsl"
//]
#else
#include "scene/land.glsl"
#ifdef LAND_PASS
#include "scene/pass/relief.glsl"
#else
#include "scene/main.glsl"
#endif
#endif
#endif
