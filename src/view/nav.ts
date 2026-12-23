/** Focus movement in menus with a D-pad or arrow keys. */
export type Direction = 'up' | 'down' | 'left' | 'right';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The index of the best box in a direction from the current box. Returns `current` when there is no box in that direction.
 * With `current` -1 the result is 0.
 */
export function nextFocus(boxes: readonly Box[], current: number, direction: Direction): number {
  const from = boxes[current];
  if (!from) return boxes.length > 0 ? 0 : -1;
  const horizontal = direction === 'left' || direction === 'right';
  const sign = direction === 'right' || direction === 'down' ? 1 : -1;
  let best = current;
  let bestScore = Infinity;
  boxes.forEach((box, i) => {
    if (i === current) return;
    const dx = box.x + box.width / 2 - (from.x + from.width / 2);
    const dy = box.y + box.height / 2 - (from.y + from.height / 2);
    const forward = (horizontal ? dx : dy) * sign;
    if (forward <= 4) return;
    const side = Math.abs(horizontal ? dy : dx);
    const score = forward + side * 3;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}
