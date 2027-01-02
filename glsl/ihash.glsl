// An integer hash: xor-shifts and multiplies, Wellons' lowbias32
// (hash-prospector, public domain). Inputs one apart give unrelated words.
uint ihash(uint x) {
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}
