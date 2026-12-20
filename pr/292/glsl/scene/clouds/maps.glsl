// ---------- The clouds' depth maps ----------
// Two maps hold the optical depth of the clouds along straight lines, from
// SHADOW_N heights of the shell up to the tops: uShadow along the light
// (for everything outside the clouds, how deep in their shadow a point is,
// and for the clouds' own light past its first steps), uColumn straight up
// (the depth over a place: a deck's light from below). Each lies on a plane
// across its lines, through the eye; each texel is one line, marched once
// through the shell. The same shader draws both, with SHADOW_MAP defined,
// before a frame that needs them (see makeSky). After the opacity shadow
// maps of Kim and Neumann (2001), with the depths kept at heights instead
// of along the line.
// The plane is warped so that its texels are fine near the eye and grow far
// off, with no edge: x / (SHADOW_K + |x|) per axis, so SHADOW_K km away a
// texel is four times as wide as at the eye, and the far edge is infinitely
// far. A sun low in the sky lays its long shadows along few texels.
// The heights are SHADOW_N steps of the shell from CB, four to a layer of
// the texture (RGBA); the depth is 0 at the tops. A point in between takes
// the depth at its height, linearly.
// Stored as tau / (tau + SHADOW_ENC): 8 bits keep both thin shadows and deep
// ones apart.
// A map's layer is drawn again only when the aircraft has flown some way
// (one layer a frame): it is read where a point was when the layer was
// drawn, uShadowShift (km) away (uColumnShift for the column), each layer
// at its own.
uniform sampler2DArray uShadow, uColumn;
// The sky's light on a white matt surface facing up at 16 heights from CB
// to CT (x), for the four wavelengths of each of the three vec4 (y), of 2
// cloudSky there (8 bits: a quarter of it, uSkyEnc 4). fs draws it (with
// SKY_LIGHT defined, a program of its own: in the scene's, its march of the
// sky in 64 directions took 5.7 s of Direct3D's compiler) when the sun or
// the haze has changed: the table of the mean light is smooth in the sky's
// directions and missed up to 2 / 3 of it at dusk.
uniform sampler2D uSkyLight;
uniform float uSkyEnc;
bool skyMoon = true;
uniform vec2 uShadowShift[4], uColumnShift[4];
const float SHADOW_K = 40.0;
const int SHADOW_N = 16;
const float SHADOW_ENC = 4.0;
// The width of a map's texel along each axis of its plane (km), at v on the
// plane, in a map of n texels.
vec2 mapTexel(vec2 v, vec2 n) {
  return (SHADOW_K + abs(v)) * (SHADOW_K + abs(v)) / SHADOW_K * 2.0 / n;
}
// The axes of a map's plane, across its lines (dir).
void mapAxes(vec3 dir, out vec3 ax, out vec3 ay) {
  ax = normalize(cross(dir, abs(dir.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  ay = cross(dir, ax);
}
// The light's, set by main.
vec3 shX, shY;
void shadowAxes() {
  mapAxes(uLight, shX, shY);
}

// Where p lies in a layer of a map (plane axes ax, ay; shift: how far the
// aircraft has flown since the layer was drawn), moved by off (km) on the
// plane: the line off from p's.
vec3 mapAt(vec3 p, vec3 ax, vec3 ay, vec2 shift, int layer, vec2 off) {
  vec3 x = p + vec3(shift.x, -RG - uAlt, shift.y);
  vec2 v = vec2(dot(x, ax), dot(x, ay)) + off;
  return vec3(0.5 + 0.5 * v / (SHADOW_K + abs(v)), float(layer));
}
vec3 mapAt(vec3 p, vec3 ax, vec3 ay, vec2 shift, int layer) {
  return mapAt(p, ax, ay, shift, layer, vec2(0.0));
}

// The optical depth from p up to the tops along the lines of a map (map,
// its axes ax and ay, and its layers' shifts), between its heights, or by
// up (0 to 1) from the height above p alone; along the line off (km) on
// the map's plane from p's, at p's height. (The map as an argument: a
// program reads only the maps it names, and Direct3D 11 gives a program 16
// textures.)
float mapDepth(highp sampler2DArray map, vec3 ax, vec3 ay, vec2 shift[4], vec3 p, float up, vec2 off) {
  if (uCloud <= 0.0) return 0.0;
  float z = clamp((length(p) - RG - CB) / (CT - CB), 0.0, 1.0) * float(SHADOW_N);
  int k = min(int(z), SHADOW_N - 1), l = k / 4, c = k % 4;
  vec4 u = textureLod(map, mapAt(p, ax, ay, shift[l], l, off), 0.0);
  // (The height above: in this layer, the next one, or the tops.)
  float e1 = u[min(c + 1, 3)];
  if (c == 3) e1 = k == SHADOW_N - 1 ? 0.0 : textureLod(map, mapAt(p, ax, ay, shift[l + 1], l + 1, off), 0.0).x;
  vec2 e = vec2(u[c], e1);
  vec2 tau = SHADOW_ENC * e / max(1.0 - e, 1e-4);
  return mix(tau.x, tau.y, mix(z - float(k), 1.0, up));
}
float mapDepth(highp sampler2DArray map, vec3 ax, vec3 ay, vec2 shift[4], vec3 p, float up) {
  return mapDepth(map, ax, ay, shift, p, up, vec2(0.0));
}
