// A distance (km; negative: infinitely far) as a number from 0 to 1, in 16
// bits: the depth of the frame, c / 65536 (exact in its 32-bit floats).
// The scene adds a share (`astray`, 0 to 1) times 0.75 / 65536: below the
// next code, and kept to 1/256 of a step.
float distanceCode(float t) {
  float c = floor((t > 0.0 ? clamp(0.5 + log2(t) / 20.0, 0.0, 0.99) : 1.0) * 65535.0 + 0.5);
  return c / 65536.0;
}
