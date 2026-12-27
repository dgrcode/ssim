/** Draws the marks of `MarkerLayer` on a photo. The styles are the same as in `view.css`. */

const isShown = (node: Element) => {
  const { width, height } = node.getBoundingClientRect();
  return width > 0 && height > 0;
};

function drawRing(g: CanvasRenderingContext2D, ring: HTMLElement, projected: boolean): void {
  const { x, y, width } = ring.getBoundingClientRect();
  const style = getComputedStyle(ring);
  const { classList } = ring;
  const middle = [x + width / 2, y + width / 2] as const;
  g.globalAlpha = Number(style.opacity);
  if (classList.contains('crosshair')) {
    g.fillStyle = style.getPropertyValue('--go');
    g.fillRect(middle[0] - 1, y, 2, 13);
    g.fillRect(middle[0] - 1, y + width - 13, 2, 13);
    g.fillRect(x, middle[1] - 1, 13, 2);
    g.fillRect(x + width - 13, middle[1] - 1, 13, 2);
    g.fillRect(middle[0] - 1, middle[1] - 1, 2, 2);
    return;
  }
  const line = parseFloat(style.borderTopWidth);
  g.strokeStyle = style.borderTopColor;
  g.lineWidth = line;
  if (style.borderTopStyle === 'dashed') g.setLineDash([3 * line, 3 * line]);
  const isTarget = classList.contains('target');
  const arcs = projected && !isTarget ? [20, 110, 200, 290].map((from) => [from, from + 50] as const) : [[0, 360] as const];
  for (const [from, to] of arcs) {
    g.beginPath();
    g.arc(...middle, (width - line) / 2, ((from - 90) * Math.PI) / 180, ((to - 90) * Math.PI) / 180);
    g.stroke();
  }
  g.setLineDash([]);
  if (!isTarget) return;
  g.fillStyle = style.getPropertyValue('--accent');
  const [near, far] = [-8 + line, width + 8 - line];
  for (const cx of [near, far]) {
    for (const cy of [near, far]) {
      g.fillRect(x + (cx === near ? cx : cx - 10), y + (cy === near ? cy : cy - 1), 10, 1);
      g.fillRect(x + (cx === near ? cx : cx - 1), y + (cy === near ? cy : cy - 10), 1, 10);
    }
  }
}

function drawText(g: CanvasRenderingContext2D, node: HTMLElement): void {
  const { x, y, height } = node.getBoundingClientRect();
  const style = getComputedStyle(node);
  const text = node.textContent ?? '';
  g.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  g.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
  g.fillStyle = style.color;
  g.textBaseline = 'middle';
  g.fillText(style.textTransform === 'uppercase' ? text.toUpperCase() : text, x, y + height / 2);
}

function drawLines(g: CanvasRenderingContext2D, svg: SVGSVGElement): void {
  const group = svg.querySelector('g');
  const place = group?.getScreenCTM();
  if (!group || !place) return;
  const color = getComputedStyle(svg).color;
  g.save();
  g.transform(place.a, place.b, place.c, place.d, place.e, place.f);
  g.strokeStyle = g.fillStyle = color;
  g.lineWidth = Number(group.getAttribute('stroke-width'));
  g.lineCap = g.lineJoin = 'round';
  g.stroke(new Path2D(group.querySelector('path')?.getAttribute('d') ?? ''));
  g.font = '8px system-ui, sans-serif';
  g.textBaseline = 'alphabetic';
  for (const text of group.querySelectorAll('text')) g.fillText(text.textContent ?? '', Number(text.getAttribute('x')), Number(text.getAttribute('y')));
  g.restore();
}

function drawLabel(g: CanvasRenderingContext2D, label: HTMLElement, projected: boolean): void {
  const { x, y, width, height } = label.getBoundingClientRect();
  const style = getComputedStyle(label);
  g.globalAlpha = Number(style.opacity);
  const fade = g.createLinearGradient(x, 0, x + width, 0);
  if (projected) {
    fade.addColorStop(0, style.getPropertyValue('--glow'));
    fade.addColorStop(1, 'transparent');
    g.fillStyle = fade;
    g.fillRect(x, y + height - 1, width, 1);
  } else {
    fade.addColorStop(0, 'rgba(4, 5, 7, 0.75)');
    fade.addColorStop(0.7, 'rgba(4, 5, 7, 0.45)');
    fade.addColorStop(1, 'rgba(4, 5, 7, 0)');
    g.fillStyle = fade;
    g.fillRect(x, y, width, height);
    g.fillStyle = style.borderLeftColor;
    g.fillRect(x, y, 1, height);
  }
  for (const part of label.children) {
    if (part instanceof SVGSVGElement) drawLines(g, part);
    else drawText(g, part as HTMLElement);
  }
}

/** Draws the visible marks in `root` on the full area of `picture`. */
export function drawMarks(picture: HTMLCanvasElement, root: HTMLElement): void {
  if (!isShown(root)) return;
  const g = picture.getContext('2d')!;
  const projected = root.classList.contains('projected');
  const scale = picture.width / innerWidth;
  const layer = document.createElement('canvas');
  Object.assign(layer, { width: picture.width, height: picture.height });
  const marks = layer.getContext('2d')!;
  marks.scale(scale, scale);
  for (const line of root.querySelectorAll('line')) {
    if (line.style.display === 'none') continue;
    const at = (name: string) => Number(line.getAttribute(name));
    marks.strokeStyle = getComputedStyle(line).stroke;
    marks.lineWidth = 1;
    marks.beginPath();
    marks.moveTo(at('x1'), at('y1'));
    marks.lineTo(at('x2'), at('y2'));
    marks.stroke();
  }
  for (const node of root.querySelectorAll<HTMLElement>('.mark-ring, .mark-label')) {
    if (!isShown(node)) continue;
    marks.save();
    if (node.classList.contains('mark-ring')) drawRing(marks, node, projected);
    else drawLabel(marks, node, projected);
    marks.restore();
  }
  g.save();
  g.shadowBlur = (projected ? 8 : 4) * scale;
  g.shadowColor = projected ? 'rgba(90, 170, 255, 0.8)' : 'rgba(0, 0, 0, 0.9)';
  g.drawImage(layer, 0, 0);
  g.restore();
}
