const screen = document.getElementById('loading');

/** Shows the current step and the completed part, from 0 to 1, on the loading screen of `index.html`. */
export function showLoading(label: string, part: number): void {
  if (!screen) return;
  screen.querySelector('.step')!.textContent = label;
  screen.querySelector<HTMLElement>('.bar i')!.style.transform = `scaleX(${part})`;
  screen.querySelector('.bar')!.setAttribute('aria-valuenow', String(Math.round(part * 100)));
}

/** Fades the loading screen out and removes it. */
export function finishLoading(): void {
  if (!screen) return;
  showLoading('Ready', 1);
  screen.classList.add('done');
  setTimeout(() => screen.remove(), 700);
}
