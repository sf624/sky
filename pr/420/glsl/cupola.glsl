#version 300 es
precision highp float;
precision highp int;

// A view from inside the Cupola. Meet the nearest of the seven
// planes, then intersect both ends of that window's metal sleeve.
// The frame is drawn at the canvas resolution, after averaging the
// moving Earth. All distances on the metal are in metres.
uniform vec4 uDome;    // apothem of end plate, recess depth, clear radius, corner radius
uniform vec4 uPane;    // ends of trapezoid, half width at narrow end and rate of widening
uniform vec4 uView;    // canvas, tangent of half field, eye to end plate
uniform mat3 uCamera;
uniform vec3 uLight;
out vec4 outColor;

const float PI = 3.14159265;
const float C = 0.8660254;
float pixel;

float mask(float d) { return 1.0 - smoothstep(-pixel, pixel, d); }
float band(float d, float halfWidth) { return mask(abs(d) - halfWidth); }
float tile(float x, float spacing) { return mod(x + 0.5 * spacing, spacing) - 0.5 * spacing; }
float box(vec2 p, vec2 h) {
  vec2 q = abs(p) - h;
  return min(0.0, max(q.x, q.y)) + length(max(q, 0.0));
}

float opening(vec2 p) {
  float u = (abs(p.x) - uPane.z - (p.y - uPane.x) * uPane.w) * inversesqrt(1.0 + uPane.w * uPane.w);
  float w = max(uPane.x - p.y, p.y - uPane.y);
  vec2 q = vec2(u, w) + uDome.w;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - uDome.w;
}

// Normal in the plane of a trapezoid, including the corner arcs.
// The recessed walls of the frame reflect the bright Earth.
vec2 edgeNormal(vec2 p) {
  vec2 n = normalize(vec2(sign(p.x), -uPane.w));
  vec2 m = vec2(0.0, sign(p.y - 0.5 * (uPane.x + uPane.y)));
  float u = (abs(p.x) - uPane.z - (p.y - uPane.x) * uPane.w) * abs(n.x);
  float w = max(uPane.x - p.y, p.y - uPane.y);
  vec2 arc = vec2(u, w) + uDome.w;
  if (min(arc.x, arc.y) > 0.0) return normalize(arc.x * n + arc.y * m);
  return u > w ? n : m;
}

// A screw in a countersink. Dark ring, bright lip, black hex socket.
vec3 screw(vec3 steel, vec3 base, vec2 q) {
  float r = length(q);
  float rim = mask(r - 0.0064);
  float hex = max(abs(q.y), dot(abs(q), vec2(C, 0.5)));
  vec3 screwHead = steel * clamp(0.46 + 58.0 * (q.y - q.x), 0.09, 1.0);
  screwHead = mix(screwHead, vec3(0.02), mask(hex - 0.0024));
  return mix(base, mix(vec3(0.014), screwHead, mask(r - 0.0049)), rim);
}

// A slim cable clipped to the web between two windows.
vec3 cable(vec3 col, vec3 steel, vec2 p) {
  float y = p.y;
  float x = p.x - 0.009 * sin(14.0 * y + 0.3) - 0.046 * smoothstep(0.32, 0.5, y);
  float clip = abs(tile(y - 0.108, 0.197));
  float ends = abs(y - 0.28) - 0.231;
  float wire = abs(x) - 0.007;
  col *= 1.0 - 0.68 * mask(max(abs(x + 0.006) - 0.011, ends));
  vec3 tube = vec3(0.14, 0.195, 0.24) * steel * (0.6 + 2.4 * band(x - 0.002, 0.002));
  col = mix(col, tube, mask(max(wire, ends)));
  return mix(col, steel * (0.3 + 0.48 * band(x, 0.007)), mask(max(ends, box(vec2(x, clip), vec2(0.014, 0.004)))));
}

vec3 latch(vec3 col, vec3 steel, vec2 p) {
  float backing = box(p - vec2(0.003, 0.0), vec2(0.032, 0.014)) - 0.004;
  col = mix(col, vec3(0.018), mask(backing - 0.004));
  col = mix(col, steel * (0.38 + 0.42 * band(backing, 0.002)), mask(backing));
  col = screw(steel, col, vec2(abs(p.x) - 0.022, p.y));
  vec3 brass = vec3(1.0, 0.51, 0.14) * steel;
  col = mix(col, brass, mask(box(p + vec2(0.0, 0.012), vec2(0.009, 0.026)) - 0.002));
  col = mix(col, brass * 1.8, mask(box(p + vec2(0.0, 0.032), vec2(0.013, 0.006)) - 0.001));
  return mix(col, vec3(0.07), mask(length(p + vec2(0.0, 0.011)) - 0.004));
}

// Handrail on the rib between panes. The grip sits above its feet.
// Project the ray onto both faces so the feet move behind it as we turn.
vec3 handrail(vec3 col, vec3 steel, vec2 p, vec2 slope, float pane) {
  vec2 q = p;
  q.x -= 0.254 + 0.28 * p.y;
  q.y -= 0.288;
  vec2 pad = vec2(q.x, abs(q.y) - 0.164);
  float foot = box(pad, vec2(0.015, 0.019)) - 0.005;
  col *= 1.0 - mask(max(abs(q.y) - 0.164, abs(q.x + 0.009) - 0.021)) * 0.65;
  col = mix(col, steel * (0.43 + 0.4 * band(foot, 0.003)), mask(foot));
  col = screw(steel, col, vec2(abs(pad.x) - 0.011, abs(pad.y) - 0.014));

  vec2 ray = slope;
  ray.x -= 0.28 * ray.y;
  vec2 grip = q - ray * 0.044;
  // The last 3 cm curve down into the feet.
  vec2 mid = mix(q, grip, 0.50);
  float t = smoothstep(0.131, 0.165, abs(mid.y));
  grip = mix(grip, q, t * t);
  float r = abs(grip.y);
  float tube = length(vec2(grip.x, max(r - 0.162, 0.0))) - 0.012;
  float x = clamp(grip.x / 0.012, -1.0, 1.0);
  vec3 sleeve = steel * (mod(pane, 3.0) == 0.0 ? vec3(0.13, 0.16, 0.18) : vec3(0.04, 0.41, 0.79));
  sleeve *= 0.76 + 0.18 * smoothstep(-0.2, 0.7, x);
  sleeve += steel * (0.33 * band(r - 0.113, 0.0016) + 0.13 * band(grip.x - 0.006, 0.002));
  vec3 paint = mix(sleeve, steel, smoothstep(0.122, 0.125, r));
  vec3 gripColor = paint * (0.18 + 0.82 * sqrt(max(1.0 - x*x, 0.0)));
  gripColor += steel * (0.13 + 0.56 * t) * band(grip.x + 0.004, 0.0018);
  return mix(col, gripColor, mask(tube));
}

// A short instrument lead clipped to the end plate, with a plug and
// a collar. Its bend and short shadow help distinguish two directions
// when Earth fills all seven windows.
vec3 lead(vec3 col, vec3 steel, vec2 p) {
  float x = p.x;
  float y = p.y - (0.019 * sin(19.5 * x) + 0.009 * cos(39.0 * x));
  float span = abs(x) - 0.148;
  float clip = abs(abs(x + 0.013) - 0.076) - 0.005;
  float plug = box(vec2(abs(x) - 0.145, y), vec2(0.026, 0.013)) - 0.003;
  col *= 1.0 - mask(max(span, abs(y + 0.008) - 0.009)) * 0.8;
  col = mix(col, steel * vec3(0.06, 0.29, 0.51) * (0.74 + band(y - 0.002, 0.002)), mask(max(span, abs(y) - 0.007)));
  col = mix(col, steel * (0.42 + 0.6 * band(y - 0.004, 0.003)), mask(max(clip, abs(y) - 0.011)));
  col = mix(col, steel * (0.30 + 0.38 * band(plug, 0.003)), mask(plug));
  col = mix(col, steel * (0.7 + 0.28 * band(y, 0.003)), mask(box(vec2(abs(x) - 0.125, y), vec2(0.006, 0.011))));
  return mix(col, vec3(0.022), mask(box(vec2(abs(x) - 0.158, y), vec2(0.011, 0.007))));
}

// A small white ID strip, its black marks too fine to read.
vec3 stripLabel(vec3 col, vec3 white, vec2 p) {
  float ends = box(p, vec2(0.026, 0.005));
  float bars = band(tile(p.x, 0.004), 0.001) * band(p.y, 0.003);
  return mix(col, white * (0.85 - 0.6 * bars), mask(ends));
}

void main() {
  vec2 slope = (gl_FragCoord.xy * 2.0 - uView.xy) * (uView.z / uView.y);
  vec3 ray = normalize(uCamera * vec3(slope, 1.0));
  float a = dot(ray.xy, ray.xy) > 0.0 ? atan(ray.x, ray.y) : 0.0;
  float panel = floor(a * (3.0 / PI) + 0.5);
  float turn = panel * (PI / 3.0);
  if (panel == -3.0) panel = 3.0;
  vec2 axis = vec2(sin(turn), cos(turn));
  vec2 tangent = vec2(axis.y, -axis.x);
  float r = dot(axis, ray.xy), across = dot(tangent, ray.xy);
  float plate = uDome.x, eye = uView.w;
  bool front = r * eye < plate * ray.z;
  float k = front ? ray.z : C * r + 0.5 * ray.z;
  float day = smoothstep(-0.26, 0.32, -uLight.z);
  float lit = 1.0 - smoothstep(0.30, 0.35, uLight.z);
  vec3 black = mix(vec3(0.014, 0.021, 0.025), vec3(0.031, 0.032, 0.036), day);
  if (k < 0.12) {
    outColor = vec4(black * 0.6, 1.0);
    return;
  }
  float range = (front ? eye : C * plate + 0.5 * eye) / k;
  vec2 dir = front ? ray.xy : vec2(across, 0.5 * r - C * ray.z);
  vec2 p = dir * range;
  if (!front) p.y -= 0.5 * plate - C * eye;
  vec2 q = p + dir * (uDome.y / k);
  float nearEdge = front ? length(p) - uDome.z : opening(p);
  float farEdge = front ? length(q) - uDome.z : opening(q);
  float gap = max(nearEdge, farEdge);
  pixel = max(0.00037, uView.z / uView.y * range / (k * length(vec3(slope, 1.0))));

  // A faint cast from the panes. Leave the image and its highlights
  // sharp, especially the stars over the dark limb.
  float reflection = pow(max(0.0, 1.0 - k), 3.0);
  vec4 glass = vec4(vec3(0.011, 0.020, 0.026) * (0.1 + 0.23 * day + 0.5 * reflection),
                    0.025 + 0.14 * reflection);
  if (gap < -max(0.03, 2.0 * pixel)) {
    outColor = glass;
    return;
  }

  // Brushed metal, the copper seal and two thin pressure pane rims.
  float edge = nearEdge;
  vec2 edgeDir = front ? normalize(p) : normalize(p - vec2(0.0, 0.28));
  vec3 light = vec3(dot(tangent, uLight.xy), 0.5 * dot(axis, uLight.xy) - C * uLight.z, dot(axis, uLight.xy) * C + 0.5 * uLight.z);
  if (front) light = uLight;
  float strip = smoothstep(-0.48, 0.9, -dot(edgeDir, light.xy));
  float direct = lit * pow(strip, 4.0) * max(light.z, 0.0);
  float bounce = mix(0.32, 0.91, day) * (0.51 + 0.49 * strip);
  vec3 steel = vec3(0.44, 0.47, 0.51) * bounce + vec3(0.52, 0.49, 0.40) * direct;
  vec3 copper = vec3(0.49, 0.205, 0.104) * bounce;
  // At night, a little blue-green instrument light reaches the lower rails.
  if (!front) steel += vec3(0.002, 0.095, 0.086) * (1.0 - day)
    * smoothstep(0.1, 0.6, p.y) * (0.6 + 0.4 * cos(7.0 * p.x + panel));
  bool horizontal = abs(p.x) < uPane.z + uPane.w * (p.y - uPane.x) + 0.03
                 && (p.y < 0.062 || p.y > 0.51);
  float perimeter = front ? a * uDome.z : horizontal ? p.x : p.y;
  float space = front ? 2.0 * PI * uDome.z / 66.0 : 0.046;
  vec3 col = black * (0.90 + 0.13 * sin(13.0 * p.x + cos(17.0 * p.y)));
  col *= 1.0 - 0.24 * band(edge - 0.073, 0.014);
  if (edge < 0.089) {
    // The side of the recess is visible at a grazing angle.
    float side = clamp(-edge / max(farEdge - edge, 0.0002), 0.0, 1.0);
    if (edge < 0.0) {
      vec2 wall = front ? edgeDir : edgeNormal(mix(p, q, side));
      vec2 reflected = reflect(dir, wall);
      float down = front ? k : 0.5 * k - C * reflected.y;
      float earth = smoothstep(0.25, 0.44, down) * day;
      float incidence = max(0.0, -dot(wall, light.xy));
      vec2 exitAt = mix(p, q, side) + (1.0 - side) * uDome.y * light.xy / max(light.z, 0.001);
      float shadow = front ? length(exitAt) - uDome.z : opening(exitAt);
      float sun = lit * incidence * smoothstep(0.0, 0.27, light.z) * mask(shadow);
      float glint = pow(max(0.0, dot(vec3(reflected, k), light)), 48.0);
      vec3 shine = vec3(0.33, 0.49, 0.67) * earth * (0.21 + 0.79 * strip);
      shine += sun * vec3(1.0, 0.91, 0.77) * (0.7 + 2.1 * glint);
      // Filter the thin edges in units of the projected recess depth.
      float scale = max(0.004, farEdge - edge);
      float seam = band((side - 0.66) * scale, 0.051 * scale);
      seam += band((side - 0.31) * scale, 0.034 * scale);
      float rim = band((side - 0.87) * scale, 0.062 * scale);
      rim += 0.37 * band((side - 0.45) * scale, 0.056 * scale);
      col = steel * (0.14 + 0.17 * side + 0.65 * rim) + shine * (0.22 + 1.24 * rim);
      col = mix(col, black, 0.9 * clamp(seam, 0.0, 1.0));
      col += copper * band((side - 0.12) * scale, 0.077 * scale);
    } else {
      col = mix(col, steel * (0.36 + 0.48 * band(edge - 0.008, 0.002)), band(edge - 0.005, 0.005));
      col = mix(col, copper * (front ? 0.34 : 1.0), band(edge - 0.013, 0.003));
      col = mix(col, steel * 0.38, band(edge - 0.020, 0.002));
      col += steel * (0.14 * band(edge - 0.034, 0.011) + 0.51 * band(edge - 0.050, 0.002));
      col = screw(steel, col, vec2(tile(perimeter, space), edge - 0.034));
      col = mix(col, steel * 0.20, band(edge - 0.057, 0.003));
      col *= 1.0 - 0.60 * band(edge - 0.066, 0.004);
    }
  }
  if (front) col *= 0.76;
  // Fasteners, hand holds and a few retainers on alternate ribs.
  float open = mask(gap);
  if (front) {
    vec2 tab = vec2(tile((a - 0.50) * 0.414, PI * 0.414), edge - 0.029);
    if (abs(tab.x) < 0.053) {
      col = latch(col, steel, tab);
      open *= 1.0 - mask(box(tab + vec2(0.0, 0.032), vec2(0.012, 0.006)));
    }
    if (panel == 1.0 && edge > 0.040)
      col = lead(col, steel, vec2(0.5 * (a - turn), edge - 0.089));
    if (panel == -2.0)
      col = stripLabel(col, steel, vec2(0.5 * (a - turn) + 0.059, edge - 0.077));
    float post = abs(a - turn) * 0.50;
    if (post > 0.18 && edge > 0.063) {
      col = screw(steel, col, vec2(post - 0.215, edge - 0.125));
      col *= 1.0 - 0.63 * band(post - 0.258, 0.004);
    }
  } else {
    float web = (plate + 0.5 * p.y) * 0.57735 - abs(p.x);
    if (web < 0.091) {
      col *= 1.0 - 0.7 * band(web - 0.005, 0.003);
      if (p.x > 0.0 && abs(panel) != 2.0) col = cable(col, steel, vec2(web - 0.025, p.y));
      if (p.x < 0.0) col = screw(steel * 0.79, col, vec2(web - 0.030, tile(p.y - 0.08, 0.20)));
    }
    if (abs(panel) == 1.0 && p.y > -0.002)
      col = stripLabel(col, steel, vec2(p.x - 0.093 * panel, p.y - 0.012));
    if (web < 0.099 && p.x < 0.0 && panel != -1.0)
      col = handrail(col, steel, vec2(-p.x, p.y), vec2(-dir.x, dir.y) / k, panel);
    if (p.y < 0.069) col = latch(col, steel, vec2(p.x + 0.057 * sin(4.0 * panel), uPane.x - p.y - 0.03));
    if (p.y > 0.58) {
      float y = p.y - 0.58;
      col = black * (0.85 + 0.3 * cos(25.0 * y));
      col *= 1.0 - 0.75 * band(tile(y, 0.119), 0.004);
      col = mix(col, steel * (0.26 + 0.63 * band(y - 0.059, 0.005)), mask(box(vec2(p.x, y - 0.062), vec2(0.19, 0.011)) - 0.003));
      float x = abs(p.x);
      col = mix(col, steel * (0.15 + 0.35 * band(y - 0.062, 0.003)),
                mask(box(vec2(x - 0.162, y - 0.062), vec2(0.009, 0.023))));
      col = screw(steel, col, vec2(x - 0.162, abs(y - 0.062) - 0.016));
      col = stripLabel(col, steel, vec2(x - 0.106, y - 0.021));
      if (abs(panel) == 1.0 || panel == 3.0) {
        float slot = box(vec2(p.x, y - 0.174), vec2(0.146, 0.040)) - 0.009;
        col = mix(col, steel * (0.05 + 0.21 * band(slot, 0.004)), mask(slot));
        col *= 1.0 - 0.7 * mask(max(box(vec2(p.x, y - 0.174), vec2(0.117, 0.028)),
                                      abs(tile(p.x, 0.009)) - 0.003));
        col = screw(steel, col, vec2(x - 0.136, y - 0.174));
      }
      col *= 1.0 - 0.58 * smoothstep(0.12, 0.47, y);
    }
  }
  outColor = mix(vec4(col, 1.0), glass, open);
}
