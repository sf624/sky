# probe-patch.py IN OUT: a copy of main's index.html for the camera's budget (issue: orbit by day).
# ?probe=N shows one stage, log2-encoded over [-12, 4] (v = (log2(x) + 12) / 16):
#   3 the light before the sea (air, and clouds in front) x uExposure, 4 the rest (the sea's) x uExposure,
#   5 the linear colour x uExposure (before the camera), 6 after the white balance, 7 after saturation and
#   the roll to white, 9 after the look (before the tone curve), 10 the linear colour before the exposure.
# Camera switches (JS): ?pwb=r,g,b the balance, ?psat=S the saturation, ?plook=L the look's power.
# Globals: window.__expT, the terms of exposureAt for the view as it is (and exposureFor's result).
import sys
src = open(sys.argv[1]).read()
def rep(old, new, count=1):
    global src
    n = src.count(old)
    assert n == count, (old[:70], n)
    src = src.replace(old, new)

# --- the probe define, as Q.fs defines get into fs
rep("if (id === 'fs') defs = Object.entries({ ...Q.fs,",
    "if (id === 'fs') defs = Object.entries({ ...Q.fs, ...(+new URLSearchParams(location.search).get('probe') ? { PROBE: +new URLSearchParams(location.search).get('probe') } : {}),")
rep("    const pinned = new URLSearchParams(location.search).get('expo');",
    "    const pinned = new URLSearchParams(location.search).get('expo');\n"
    "    const PQ = new URLSearchParams(location.search);\n"
    "    const PWB = PQ.get('pwb') ? PQ.get('pwb').split(',').map(Number) : null, PSAT = PQ.get('psat'), PLOOK = PQ.get('plook');")
rep("        ['uniform1f', 'uLook', shownWith.look = v.look],",
    "        ['uniform1f', 'uLook', shownWith.look = (PLOOK !== null ? +PLOOK : v.look)],")
rep("        ['uniform3fv', 'uBalance', shownWith.balance = bal ?? DAY_BALANCE],",
    "        ['uniform3fv', 'uBalance', shownWith.balance = (PWB ?? bal ?? DAY_BALANCE)],")
rep("        ['uniform1f', 'uSaturation', shownWith.saturation = saturationFor()],",
    "        ['uniform1f', 'uSaturation', shownWith.saturation = (PSAT !== null ? +PSAT : saturationFor())],")

# --- exposure terms
rep("    const byDay = Math.max(Math.min(key, white), Math.min(floor, white + FLOOR_OVER * Math.max(0, DAY_HIGH - lit)));",
    "    const byDay = Math.max(Math.min(key, white), Math.min(floor, white + FLOOR_OVER * Math.max(0, DAY_HIGH - lit)));\n"
    "    if (d === 0 && elev === state.elev) window.__expT = { elev, alt: state.alt, low, high, mid, lit, stlit: st.lit, below: st.below, from, cloud: st.cloud, beam: st.beam,\n"
    "      sunlit: sunlitLevel(state.alt, elev), sunlit2: sunlitLevel(TOPS_KM, elev), bare: BARE, tops, grey, key, white, floor, byDay };")
rep("    return Math.min(E, dayEye(E, down), moonEye(E));\n  }",
    "    const R = Math.min(E, dayEye(E, down), moonEye(E));\n"
    "    if (window.__expT) Object.assign(window.__expT, { E, dayEye: dayEye(E, down), moonEye: moonEye(E), R, down });\n"
    "    return R;\n  }")

# --- the shader
probeDecl = ("#ifdef PROBE\n  vec4 prbA[3] = vec4[3](vec4(0.0), vec4(0.0), vec4(0.0));\n#endif\n")
rep("  float orbit = orbitShare(), glowNear =", probeDecl + "  float orbit = orbitShare(), glowNear =")
rep("    addSea(pg, d, tmax, od, betaM, extM, visX, low + over, down, L, G);",
    "#ifdef PROBE\n    prbA = L;\n#endif\n    addSea(pg, d, tmax, od, betaM, extM, visX, low + over, down, L, G);", src.count("    addSea(pg, d, tmax, od, betaM, extM, visX, low + over, down, L, G);"))
rep("  col = max(col, 0.0);                               // colours outside sRGB",
    "  col = max(col, 0.0);                               // colours outside sRGB\n#ifdef PROBE\n  vec3 prb3 = col;\n#endif")
rep("  col *= uBalance;\n", "  col *= uBalance;\n#ifdef PROBE\n  vec3 prb4 = col;\n#endif\n")
rep("  col = mix(col, vec3(lum), 0.85 * smoothstep(1.0, 6.0, lum));\n",
    "  col = mix(col, vec3(lum), 0.85 * smoothstep(1.0, 6.0, lum));\n#ifdef PROBE\n  vec3 prb5 = col;\n#endif\n")
rep("  col = pow(col, vec3(1.0 / 2.2));                   // display encoding\n",
"""  col = pow(col, vec3(1.0 / 2.2));                   // display encoding
#ifdef PROBE
  {
    vec3 pA = ISUN * vec3(dot(uWR[0], prbA[0]) + dot(uWR[1], prbA[1]) + dot(uWR[2], prbA[2]),
                          dot(uWG[0], prbA[0]) + dot(uWG[1], prbA[1]) + dot(uWG[2], prbA[2]),
                          dot(uWB[0], prbA[0]) + dot(uWB[1], prbA[1]) + dot(uWB[2], prbA[2]));
    vec3 pv = vec3(0.0);
    int m = int(PROBE);
    if (m == 3) pv = pA * uExposure;
    if (m == 4) pv = max(prb3 - pA, 0.0) * uExposure;
    if (m == 5) pv = prb3 * uExposure;
    if (m == 6) pv = prb4;
    if (m == 7) pv = prb5;
    if (m == 9) pv = looked;
    if (m == 10) pv = prb3;
    col = clamp((log2(max(pv, 1e-30)) + 12.0) / 16.0, 0.0, 1.0);
  }
#endif
""")
open(sys.argv[2], 'w').write(src)
print('ok')
