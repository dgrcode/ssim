import { Vector3 } from 'three';

/** Terms of Meeus, Astronomical Algorithms, table 47.A: multiples of D, M, M', F, then longitude in 1e-6 deg and distance in m. */
const LONGITUDE_DISTANCE = [
  [0, 0, 1, 0, 6288774, -20905355], [2, 0, -1, 0, 1274027, -3699111], [2, 0, 0, 0, 658314, -2955968], [0, 0, 2, 0, 213618, -569925],
  [0, 1, 0, 0, -185116, 48888], [0, 0, 0, 2, -114332, -3149], [2, 0, -2, 0, 58793, 246158], [2, -1, -1, 0, 57066, -152138],
  [2, 0, 1, 0, 53322, -170733], [2, -1, 0, 0, 45758, -204586], [0, 1, -1, 0, -40923, -129620], [1, 0, 0, 0, -34720, 108743],
  [0, 1, 1, 0, -30383, 104755], [2, 0, 0, -2, 15327, 10321], [0, 0, 1, 2, -12528, 0], [0, 0, 1, -2, 10980, 79661],
  [4, 0, -1, 0, 10675, -34782], [0, 0, 3, 0, 10034, -23210], [4, 0, -2, 0, 8548, -21636], [2, 1, -1, 0, -7888, 24208],
  [2, 1, 0, 0, -6766, 30824], [1, 0, -1, 0, -5163, -8379], [1, 1, 0, 0, 4987, -16675], [2, -1, 1, 0, 4036, -12831],
  [2, 0, 2, 0, 3994, -10445], [4, 0, 0, 0, 3861, -11650], [2, 0, -3, 0, 3665, 14403], [0, 1, -2, 0, -2689, -7003],
  [2, 0, -1, 2, -2602, 0], [2, -1, -2, 0, 2390, 10056], [1, 0, 1, 0, -2348, 6322], [2, -2, 0, 0, 2236, -9884],
  [0, 1, 2, 0, -2120, 5751], [0, 2, 0, 0, -2069, 0], [2, -2, -1, 0, 2048, -4950],
] as const;

/** Terms of table 47.B: multiples of D, M, M', F, then latitude in 1e-6 deg. */
const LATITUDE = [
  [0, 0, 0, 1, 5128122], [0, 0, 1, 1, 280602], [0, 0, 1, -1, 277693], [2, 0, 0, -1, 173237], [2, 0, -1, 1, 55413], [2, 0, -1, -1, 46271],
  [2, 0, 0, 1, 32573], [0, 0, 2, 1, 17198], [2, 0, 1, -1, 9266], [0, 0, 2, -1, 8822], [2, -1, 0, -1, 8216], [2, 0, -2, -1, 4324],
  [2, 0, 1, 1, 4200], [2, 1, 0, -1, -3359], [2, -1, -1, 1, 2463], [2, -1, 0, 1, 2211], [2, -1, -1, -1, 2065], [0, 1, -1, -1, -1870],
  [4, 0, -1, -1, 1828], [0, 1, 0, 1, -1794], [0, 0, 0, 3, -1749], [0, 1, -1, 1, -1565], [1, 0, 0, 1, -1491], [0, 1, 1, 1, -1475],
  [0, 1, 1, -1, -1410], [0, 1, 0, -1, -1344], [1, 0, 0, -1, -1335], [0, 0, 3, 1, 1107], [4, 0, 0, -1, 1021], [4, 0, -1, 1, 833],
] as const;

const DEG = Math.PI / 180;
const angle = (degrees: number) => (degrees % 360) * DEG;

/** The Moon relative to the center of Earth in m, in the world frame (J2000 ecliptic). `T` is Julian centuries TT since J2000. */
export function lunarPosition(T: number, out: Vector3): Vector3 {
  const L = angle(218.3164477 + 481267.88123421 * T - 0.0015786 * T * T);
  const D = angle(297.8501921 + 445267.1114034 * T - 0.0018819 * T * T);
  const M = angle(357.5291092 + 35999.0502909 * T - 0.0001536 * T * T);
  const Mm = angle(134.9633964 + 477198.8675055 * T + 0.0087414 * T * T);
  const F = angle(93.272095 + 483202.0175233 * T - 0.0036539 * T * T);
  const A1 = angle(119.75 + 131.849 * T);
  const A2 = angle(53.09 + 479264.29 * T);
  const A3 = angle(313.45 + 481266.484 * T);
  const E = 1 - 0.002516 * T - 0.0000074 * T * T;
  const eccentricity = (m: number) => (m === 0 ? 1 : Math.abs(m) === 1 ? E : E * E);

  let longitude = 3958 * Math.sin(A1) + 1962 * Math.sin(L - F) + 318 * Math.sin(A2);
  let distance = 385000560;
  for (const [d, m, mm, f, l, r] of LONGITUDE_DISTANCE) {
    const a = d * D + m * M + mm * Mm + f * F;
    longitude += l * eccentricity(m) * Math.sin(a);
    distance += r * eccentricity(m) * Math.cos(a);
  }
  let latitude =
    -2235 * Math.sin(L) + 382 * Math.sin(A3) + 175 * Math.sin(A1 - F) + 175 * Math.sin(A1 + F) + 127 * Math.sin(L - Mm) - 115 * Math.sin(L + Mm);
  for (const [d, m, mm, f, b] of LATITUDE) latitude += b * eccentricity(m) * Math.sin(d * D + m * M + mm * Mm + f * F);

  const precession = (5029.0966 * T + 1.11113 * T * T) / 3600;
  const lon = L + (longitude * 1e-6 - precession) * DEG;
  const lat = latitude * 1e-6 * DEG;
  const flat = distance * Math.cos(lat);
  return out.set(flat * Math.cos(lon), distance * Math.sin(lat), -flat * Math.sin(lon));
}
