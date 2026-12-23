/** Creates an element with a class and optional HTML content. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent?: HTMLElement, html = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (html) node.innerHTML = html;
  parent?.append(node);
  return node;
}

/** Sets the HTML of an element only when it changes. */
export function setHtml(node: Element & { dataset?: DOMStringMap }, html: string): void {
  const cache = node as Element & { lastHtml?: string };
  if (cache.lastHtml === html) return;
  cache.lastHtml = html;
  node.innerHTML = html;
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function flagUrl(country: string): string {
  return `${import.meta.env.BASE_URL}flags/${encodeURIComponent(country)}.svg`;
}
