import test from 'node:test';
import assert from 'node:assert/strict';
import { LUNATION, moonAgeOn, onClock } from '../../js/astronomy.js';

function assertAge(year, day, expected) {
  const age = moonAgeOn(year, day);
  assert.ok(age >= 0 && age < LUNATION, `${year} day ${day}: ${age} outside one lunation`);
  assert.ok(Math.abs(age - expected) < 1e-9, `${year} day ${day}: expected ${expected}, got ${age}`);
}

test('moonAgeOn samples the selected date at noon in Japan', () => {
  assertAge(2000, 6, 28.895588);
  // 7 January 2000 at 03:00 UTC was JD 2451550.625.
  assert.equal(moonAgeOn(2000, 7), 2451550.625 - 2451550.26);
});

test('moonAgeOn wraps old dates and counts the leap day in 2000', () => {
  assertAge(1900, 1, 29.232944);
  assertAge(1900, 2, 0.702356);
  assertAge(2000, 60, 23.834412); // 29 February
  assertAge(2000, 61, 24.834412); // 1 March
});

test('moonAgeOn uses the year and day selected after a clock change', () => {
  // At 135 E, early on 1 January on the solar clock is still the leap year's last day in UTC.
  const utc = onClock('utc', 2025, 1, 3, 135);
  const [utcYear, utcDay] = utc;
  assert.deepEqual([utcYear, utcDay], [2024, 366]);
  assertAge(utcYear, utcDay, 0.413308);

  const [solarYear, solarDay] = onClock('solar', ...utc, 135);
  assert.deepEqual([solarYear, solarDay], [2025, 1]);
  assertAge(solarYear, solarDay, 1.413308);
});
