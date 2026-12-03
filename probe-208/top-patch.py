# top-patch.py IN OUT: the probe of step D. ?ptop=P: the sun's light scattered many times near a cloud's top grows as
# (the sun's cosine on the level / 0.5)^P: the light that a level top takes in, against the fit to sun-lit spheres.
# ?pform=1: only as far as the layer is a sheet (formSheet). Weight: not where the slab's light from below rules
# (below; ?pall=1: everywhere), fading with the depth above the place (2 to 6). Every fragment program gets the defines.
import sys
src = open(sys.argv[1]).read()
def rep(old, new, count=1):
    global src
    n = src.count(old); assert n == count, (old[:70], n); src = src.replace(old, new)
rep("      let fsrc = document.getElementById(id).textContent.trim() + '\\n';\n",
    "      let fsrc = document.getElementById(id).textContent.trim() + '\\n';\n"
    "      { const PQ = new URLSearchParams(location.search); if (PQ.get('ptop')) fsrc = fsrc.replace('#version 300 es', '#version 300 es\\n#define PTOP ' + (+PQ.get('ptop')).toFixed(3) + (PQ.get('pform') === '1' ? '\\n#define PFORM 1' : '') + (PQ.get('pall') === '1' ? '\\n#define PALL 1' : '')); }\n")
old = "      many = ms + mix(diffuse * mix(1.0, cells * deck.x / dSlab, slabLevel), mix(diffuse, cells * deck.x, formSheet), below);\n"
rep(old, old + """#ifdef PTOP
      {
        float lev = (1.0 - below) * (1.0 - smoothstep(2.0, 6.0, above));
#ifdef PFORM
        lev *= formSheet;
#endif
#ifdef PALL
        lev = 1.0;
#endif
        many *= mix(1.0, pow(clamp(sunUp, 0.02, 1.0) / 0.5, PTOP), lev);
      }
#endif
""")
open(sys.argv[2], 'w').write(src)
print('ok')
