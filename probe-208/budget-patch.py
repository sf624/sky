# budget-patch.py IN OUT: on top of probe-patch.py's output, ?probe=N for the budget by term (issue #208 step C).
# All linear before the exposure, RGB by the page's weights, log2-encoded over [-12, 4] as the other probe modes.
# Sea: 20 air in front, 21 glitter, 22 body (sun), 23 foam (sun), 24 mirror, 25 body+foam (sky), 26 T to the sea.
# Deck: 30 air in front, 31 cloud as seen (to*C), 32 C at the cloud, 33 C's sun part, 34 sun irradiance on a level top,
#       35 to (transmittance eye->cloud), 36 raw (cloudSun, sAmb, Tc). 37: the sun's light at the top of the air (normal to it).
import sys
src = open(sys.argv[1]).read()
def rep(old, new, count=1):
    global src
    n = src.count(old)
    assert n == count, (old[:70], n)
    src = src.replace(old, new)
Z = 'vec4[3](vec4(0.0), vec4(0.0), vec4(0.0))'
decl = ('#ifdef PROBE\n' + ''.join(f'vec4 {v}[3] = {Z};\n' for v in
        ('dbBody', 'dbFoam', 'dbMir', 'dbSkyB', 'dbT', 'dbAirC', 'dbTo', 'dbCsun', 'dbEtop')) +
        'vec3 dbRaw = vec3(0.0);\n#endif\n')
rep('void addSea(vec3 pg,', decl + 'void addSea(vec3 pg,')
rep('      L[k] += g + T[k] * lit[k] * soft * c / PI * (SEA[k] + foam.x + foam.y * PLUME[k]);\n',
    '      L[k] += g + T[k] * lit[k] * soft * c / PI * (SEA[k] + foam.x + foam.y * PLUME[k]);\n'
    '#ifdef PROBE\n      dbBody[k] = T[k] * lit[k] * soft * c / PI * SEA[k]; dbFoam[k] = T[k] * lit[k] * soft * c / PI * (foam.x + foam.y * PLUME[k]);\n#endif\n')
old = '    L[k] += T[k] * (Fm * mix(mir[k], S[k], seen) + down.y * 1.6 * (SEA[k] + foam.x + foam.y * PLUME[k]) * sky);\n'
rep(old, old + '#ifdef PROBE\n    dbMir[k] = T[k] * Fm * mix(mir[k], S[k], seen); dbSkyB[k] = T[k] * down.y * 1.6 * (SEA[k] + foam.x + foam.y * PLUME[k]) * sky; dbT[k] = T[k];\n#endif\n')
rep('      cloudSun = uintBitsToFloat(cl.y);\n', '      cloudSun = uintBitsToFloat(cl.y);\n#ifdef PROBE\n      dbRaw = vec3(cloudSun, sAmb, Tc);\n#endif\n')
old = '    for (int k = 0; k < 3; k++) C[k] += uLightI * cloudSun * dim * exp(-(uBR[k] * cloudOl.x + extM * uMA[k] * cloudOl.y + uBO[k] * cloudOl.z));\n'
rep(old, old + '#ifdef PROBE\n    { float mu0 = max(dot(normalize(o + d * tBar), uLight), 0.0);\n'
    '      for (int k = 0; k < 3; k++) { dbCsun[k] = uLightI * cloudSun * dim * exp(-(uBR[k] * cloudOl.x + extM * uMA[k] * cloudOl.y + uBO[k] * cloudOl.z));\n'
    '        dbEtop[k] = uLightI * mu0 * exp(-(uBR[k] * cloudOl.x + extM * uMA[k] * cloudOl.y + uBO[k] * cloudOl.z)); } }\n#endif\n')
for o in ('        L[k] += to * (which == 0 ? C[k] : which == 1 ? H[k] : M[k]);\n',):
    rep(o, '#ifdef PROBE\n        if (which == 0) { dbAirC[k] = L[k]; dbTo[k] = to; }\n#endif\n' + o, 2)
o = '        L[k] += to * (isClouds ? C[k] : H[k]);\n'
rep(o, '#ifdef PROBE\n        if (isClouds) { dbAirC[k] = L[k]; dbTo[k] = to; }\n#endif\n' + o, 2)
# output modes
rep('    if (m == 10) pv = prb3;\n', '''    if (m == 10) pv = prb3;
#define DBRGB(X) (ISUN * vec3(dot(uWR[0], X[0]) + dot(uWR[1], X[1]) + dot(uWR[2], X[2]), dot(uWG[0], X[0]) + dot(uWG[1], X[1]) + dot(uWG[2], X[2]), dot(uWB[0], X[0]) + dot(uWB[1], X[1]) + dot(uWB[2], X[2])))
    vec4 dbOne[3] = vec4[3](vec4(1.0), vec4(1.0), vec4(1.0)), dbX[3];
    for (int k = 0; k < 3; k++) dbX[k] = dbTo[k] * C[k];
    if (m == 20) pv = DBRGB(prbA);
    if (m == 21) pv = DBRGB(G);
    if (m == 22) pv = DBRGB(dbBody);
    if (m == 23) pv = DBRGB(dbFoam);
    if (m == 24) pv = DBRGB(dbMir);
    if (m == 25) pv = DBRGB(dbSkyB);
    if (m == 26) pv = DBRGB(dbT) / DBRGB(dbOne);
    if (m == 30) pv = DBRGB(dbAirC);
    if (m == 31) pv = DBRGB(dbX);
    if (m == 32) pv = DBRGB(C);
    if (m == 33) pv = DBRGB(dbCsun);
    if (m == 34) pv = DBRGB(dbEtop);
    if (m == 35) pv = DBRGB(dbTo) / DBRGB(dbOne);
    if (m == 36) pv = dbRaw;
    if (m == 37) { vec4 dbS[3] = vec4[3](vec4(uLightI), vec4(uLightI), vec4(uLightI)); pv = DBRGB(dbS) / 64.0; }
''')
open(sys.argv[2], 'w').write(src)
print('ok')
