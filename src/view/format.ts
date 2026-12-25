/** Functions that convert SI values to the text that the interface shows. */
export interface Reading {
  value: string;
  unit: string;
}

const AU = 1.495978707e11;
const G0 = 9.80665;

function compact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${trim(value / 1e9)} billion`;
  if (abs >= 1e6) return `${trim(value / 1e6)} million`;
  return Math.round(value).toLocaleString('en-US');
}

function trim(value: number): string {
  return value.toFixed(Math.abs(value) >= 100 ? 0 : 1).replace(/\.0$/, '');
}

export function formatDistance(metres: number): Reading {
  if (Math.abs(metres) < 1000) return { value: String(Math.round(metres)), unit: 'm' };
  const km = metres / 1000;
  if (Math.abs(km) < 99.95) return { value: km.toFixed(1), unit: 'km' };
  return { value: compact(km), unit: 'km' };
}

/** The distance with the astronomical unit for very large values. */
export function formatFarDistance(metres: number): string {
  if (metres >= 0.5 * AU) return `${trim(metres / AU)} AU`;
  const { value, unit } = formatDistance(metres);
  return `${value} ${unit}`;
}

export function formatSpeed(metresPerSecond: number): Reading {
  return { value: compact(metresPerSecond * 3.6), unit: 'km/h' };
}

export function formatTemperature(kelvin: number): Reading {
  return { value: Math.round(kelvin - 273.15).toLocaleString('en-US'), unit: '°C' };
}

export function formatPressure(pascal: number): Reading {
  const bar = pascal / 1e5;
  if (bar <= 0) return { value: '0', unit: 'bar' };
  if (bar < 0.001) return { value: '< 0.001', unit: 'bar' };
  if (bar < 0.1) return { value: bar.toFixed(3), unit: 'bar' };
  if (bar < 10) return { value: bar.toFixed(2), unit: 'bar' };
  return { value: compact(bar), unit: 'bar' };
}

export function formatGravity(metresPerSecondSquared: number): Reading {
  const g = metresPerSecondSquared / G0;
  const digits = g >= 0.0995 || g < 0.00005 ? 2 : g >= 0.00995 ? 3 : 4;
  return { value: g.toFixed(digits), unit: 'g' };
}

/** A duration with the two largest units, for example `3 d 4 h`. `null` gives a dash. */
export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '—';
  if (seconds < 10) return `${Math.max(0, seconds).toFixed(1)} s`;
  const units = [['y', 31557600], ['d', 86400], ['h', 3600], ['min', 60], ['s', 1]] as const;
  let rest = Math.round(seconds);
  const parts: string[] = [];
  for (const [name, size] of units) {
    const n = Math.floor(rest / size);
    rest -= n * size;
    if (n > 0 || parts.length > 0) parts.push(`${n} ${name}`);
    if (parts.length === 2) break;
  }
  return parts.join(' ');
}

/** The countdown label, for example `T-00:10` or `T+02:35`. */
export function formatClock(seconds: number): string {
  const sign = seconds < 0 ? '-' : '+';
  const total = seconds < 0 ? Math.ceil(-seconds) : Math.floor(seconds);
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return `T${sign}${mm}:${ss}`;
}
