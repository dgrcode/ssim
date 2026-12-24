/** The line lettering of the helmet and cabin projections. A capital letter is 6 units high, and Y goes down. */

/** Lines of one character: points `x,y` with a space between them, and `;` between lines. A line with `z` at its end is closed. */
const GLYPHS: Record<string, string> = {
  A: '0,6 0,0 4,0 4,6;0,3.5 4,3.5', B: '0,3 3.6,3 3.6,0 0,0 0,6 4,6 4,3 3.4,3', C: '4,0 0,0 0,6 4,6', D: '0,0 0,6;0,0 2.4,0 4,1.6 4,4.4 2.4,6 0,6', E: '4,0 0,0 0,6 4,6;0,3 3.4,3',
  F: '4,0 0,0 0,6;0,3 3.4,3', G: '4,0 0,0 0,6 4,6 4,3 2.2,3', H: '0,0 0,6;4,0 4,6;0,3 4,3', I: '0,0 0,6', J: '3.6,0 3.6,6 0,6 0,4.4', K: '0,0 0,6;4,0 0,3.2;1.3,2.3 4,6',
  L: '0,0 0,6 4,6', M: '0,6 0,0 5,0 5,6;2.5,0 2.5,4', N: '0,6 0,0 4,6 4,0', O: '0,0 4,0 4,6 0,6 z', P: '0,6 0,0 4,0 4,3.5 0,3.5', Q: '0,0 4,0 4,6 0,6 z;2.6,4.4 4.6,6.8',
  R: '0,6 0,0 4,0 4,3.5 0,3.5;2,3.5 4,6', S: '4,0 0,0 0,3 4,3 4,6 0,6', T: '0,0 4.4,0;2.2,0 2.2,6', U: '0,0 0,6 4,6 4,0', V: '0,0 2.2,6 4.4,0', W: '0,0 0,6 5,6 5,0;2.5,6 2.5,2',
  X: '0,0 4,6;4,0 0,6', Y: '0,0 0,3 4,3;4,0 4,6 0,6', Z: '0,0 4,0 0,6 4,6',
  a: '0,2 3.4,2 3.4,6 0,6 0,4 3.4,4', b: '0,0 0,6 3.4,6 3.4,2 0,2', c: '3.2,2 0,2 0,6 3.2,6', d: '3.4,0 3.4,6 0,6 0,2 3.4,2', e: '3.4,6 0,6 0,2 3.4,2 3.4,4 0,4',
  f: '2.4,0 0.8,0 0.8,6;0,2 2.4,2', g: '3.4,6 0,6 0,2 3.4,2 3.4,7.6 0.3,7.6', h: '0,0 0,6;0,2 3.4,2 3.4,6', i: '0,2 0,6;0,0.2 0,0.4', j: '1.2,2 1.2,7.6 0,7.6;1.2,0.2 1.2,0.4',
  k: '0,0 0,6;3,2 0,4.2;1.2,3.5 3.2,6', l: '0,0 0,6 1.2,6', m: '0,6 0,2 4.8,2 4.8,6;2.4,2 2.4,6', n: '0,6 0,2 3.4,2 3.4,6', o: '0,2 3.4,2 3.4,6 0,6 z',
  p: '0,7.6 0,2 3.4,2 3.4,6 0,6', q: '3.4,7.6 3.4,2 0,2 0,6 3.4,6', r: '0,6 0,2 2.4,2', s: '3.2,2 0,2 0,4 3.2,4 3.2,6 0,6', t: '0.8,0.6 0.8,6 2.6,6;0,2 2.6,2',
  u: '0,2 0,6 3.4,6 3.4,2', v: '0,2 1.7,6 3.4,2', w: '0,2 0,6 4.8,6 4.8,2;2.4,6 2.4,3', x: '0,2 3.2,6;3.2,2 0,6', y: '0,2 0,6 3.4,6;3.4,2 3.4,7.6 0.3,7.6', z: '0,2 3.2,2 0,6 3.2,6',
  0: '0,0 4,0 4,6 0,6 z', 1: '1,1 2.4,0 2.4,6', 2: '0,0 4,0 4,3 0,3 0,6 4,6', 3: '0,0 4,0 4,6 0,6;0.8,3 4,3', 4: '0,0 0,3.6 4,3.6;4,0 4,6',
  5: '4,0 0,0 0,3 4,3 4,6 0,6', 6: '4,0 0,0 0,6 4,6 4,3 0,3', 7: '0,0 4,0 4,1 1.8,6', 8: '0,0 4,0 4,6 0,6 z;0,3 4,3', 9: '4,3 0,3 0,0 4,0 4,6 0,6',
  '-': '0.4,3 3,3', '−': '0.4,3 3,3', '–': '0,3 3.6,3', '—': '0,3 4.4,3', '+': '0,3 3.4,3;1.7,1.3 1.7,4.7', '.': '0,5.7 0,6', ',': '0.5,5.6 0,7', ':': '0,1.8 0,2.1;0,4.6 0,4.9',
  '·': '0.4,3 0.4,3.2', '/': '0,6.4 2.8,-0.4', '%': '0,6 4,0;0,0.2 1.2,0.2 1.2,1.8 0,1.8 z;2.8,4.2 4,4.2 4,5.8 2.8,5.8 z', '°': '0,0 1.5,0 1.5,1.6 0,1.6 z',
  '×': '0,2.2 3,5.4;3,2.2 0,5.4', '<': '3,1.2 0,3.2 3,5.2', '>': '0,1.2 3,3.2 0,5.2', "'": '0,0 0,1.4', '(': '1.4,-0.4 0,1 0,5 1.4,6.4', ')': '0,-0.4 1.4,1 1.4,5 0,6.4',
};

const SPACE = 2.6;
const GAP = 1.5;
/** The width of a missing character, which the system font draws. */
const MISSING = 4;

interface Line {
  points: [number, number][];
  closed: boolean;
}

interface Glyph {
  lines: Line[];
  width: number;
}

const cache = new Map<string, Glyph | null>();

function glyphOf(char: string): Glyph | null {
  let glyph = cache.get(char);
  if (glyph !== undefined) return glyph;
  const small = '₀₁₂₃₄₅₆₇₈₉'.indexOf(char);
  const source = GLYPHS[small < 0 ? char : String(small)];
  if (source === undefined) glyph = null;
  else {
    const lines = source.split(';').map((line) => ({
      closed: line.endsWith('z'),
      points: line.replace(' z', '').split(' ').map((pair): [number, number] => {
        const [x, y] = pair.split(',').map(Number) as [number, number];
        return small < 0 ? [x, y] : [x * 0.55, y * 0.55 + 3.6];
      }),
    }));
    const width = char >= '0' && char <= '9' ? 4 : Math.max(...lines.flatMap((line) => line.points.map(([x]) => x)));
    glyph = { lines, width };
  }
  cache.set(char, glyph);
  return glyph;
}

const advance = (char: string) => (char === ' ' ? SPACE : (glyphOf(char)?.width ?? MISSING) + GAP);

/** The width of a text for capitals with the height `size`. */
export function textWidth(text: string, size: number): number {
  const units = [...text].reduce((sum, char) => sum + advance(char), 0);
  return (Math.max(0, units - (text.endsWith(' ') ? 0 : GAP)) * size) / 6;
}

/** The path data of a line with round corners. */
function pathOf({ points, closed }: Line, radius: number): string {
  const n = points.length;
  const at = (i: number) => points[(i + n) % n]!;
  const toward = ([ax, ay]: [number, number], [bx, by]: [number, number]) => {
    const length = Math.hypot(bx - ax, by - ay);
    const part = Math.min(radius, length / 2) / length;
    return `${+(ax + (bx - ax) * part).toFixed(3)} ${+(ay + (by - ay) * part).toFixed(3)}`;
  };
  const corner = (i: number) => `L${toward(at(i), at(i - 1))}Q${at(i).join(' ')} ${toward(at(i), at(i + 1))}`;
  if (closed) return `M${toward(at(0), at(1))}${points.slice(1).map((_, i) => corner(i + 1)).join('')}${corner(0)}Z`;
  return `M${at(0).join(' ')}${points.slice(1, -1).map((_, i) => corner(i + 1)).join('')}L${at(n - 1).join(' ')}`;
}

export interface TextRun {
  /** Path data for the characters that this lettering has. The unit is 1/6 of a capital. */
  path: string;
  /** The other characters, with their X position in the same unit. */
  missing: { char: string; x: number }[];
}

export function textRun(text: string): TextRun {
  const run: TextRun = { path: '', missing: [] };
  let x = 0;
  for (const char of text) {
    const glyph = char === ' ' ? null : glyphOf(char);
    if (glyph) {
      for (const line of glyph.lines) run.path += pathOf({ closed: line.closed, points: line.points.map(([px, py]): [number, number] => [px + x, py]) }, 0.9);
    } else if (char !== ' ') run.missing.push({ char, x });
    x += advance(char);
  }
  return run;
}

/** An SVG element with the text as lines. The color is the color of the text around it. */
export function textSvg(text: string, size: number, weight = 1): string {
  const width = textWidth(text, size);
  const pad = weight;
  const { path, missing } = textRun(text);
  const rest = missing.map(({ char, x }) => `<text x="${x}" y="6" font-size="8" fill="currentColor" stroke="none">&#${char.codePointAt(0)};</text>`).join('');
  const [w, h] = [(width + pad * 2).toFixed(1), (size * 1.3 + pad * 2).toFixed(1)];
  return `<svg class="stroke-text" aria-hidden="true" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><g transform="translate(${pad} ${pad}) scale(${size / 6})" fill="none" stroke="currentColor" stroke-width="${(weight * 6) / size}" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/>${rest}</g></svg>`;
}
