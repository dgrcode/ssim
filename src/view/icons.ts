/** Line icons on a 24 by 24 grid. */
const PATHS = {
  view: '<path d="M3 8h4l2-2.5h6L17 8h4v11H3z"/><circle cx="12" cy="13" r="3.5"/>',
  cockpit: '<path d="M4 18c0-8 3.5-13 8-13s8 5 8 13z"/><path d="M5.5 12h13M12 5v7"/>',
  target: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  land: '<path d="M12 3v11M7 9.5l5 5 5-5"/><path d="M3 20h18"/>',
  takeoff: '<path d="M12 15V4M7 8.5l5-5 5 5"/><path d="M3 20h18M8 18v2M16 18v2"/>',
  exit: '<path d="M13 4H5v16h8"/><path d="M10 12h11M17 8l4 4-4 4"/>',
  enter: '<path d="M12 2c3 2.5 4 6 4 9v6H8v-6c0-3 1-6.500 4-9z"/><path d="M8 13l-3 4v3l3-2M16 13l3 4v3l-3-2"/><circle cx="12" cy="9" r="1.5"/><path d="M12 17v5M10 20l2 2 2-2"/>',
  quad: '<circle cx="6" cy="16.500" r="3.500"/><circle cx="18" cy="16.500" r="3.500"/><path d="M9.500 16h5M4 11.500c3-2.500 5.500-1.500 7 0h4c1-1.500 3-2 5-1M14 11.500l1.500-5h3"/>',
  fast: '<path d="M4 5l7 7-7 7M12 5l7 7-7 7"/><path d="M2 12h3"/>',
  time: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2.500"/>',
  countdown: '<circle cx="12" cy="13" r="8"/><path d="M12 13V8M9 2h6M12 2v3M19 5l-2 2"/>',
  ignition: '<path d="M12 2c1 4 6 6.500 6 12a6 6 0 0 1-12 0c0-3 1.500-4.500 3-6 0 2 1 3 2 3 0-3-.500-6 1-9z"/><path d="M12 14c1.500 1.500 2 2.500 2 3.500a2 2 0 0 1-4 0c0-1 .500-2 2-3.500z"/>',
  separation: '<path d="M9 3c2-1.500 4-1.500 6 0v7H9z"/><path d="M9 14h6v7H9z"/><path d="M4 12h3M17 12h3M5 9l2 1.500M19 9l-2 1.500M5 15l2-1.500M19 15l-2-1.500"/>',
  orbit: '<circle cx="12" cy="12" r="4"/><ellipse cx="12" cy="12" rx="10.500" ry="4.500" transform="rotate(-25 12 12)"/>',
  booster: '<path d="M9 3h6v15H9zM9 6H6l3 3M15 6h3l-3 3M10 18l-1 3M14 18l1 3M12 18v3"/>',
  pressure: '<path d="M4 17a9 9 0 1 1 16 0"/><path d="M12 14l4-5"/><circle cx="12" cy="14" r="1.500"/><path d="M7 20h10"/>',
  temperature: '<path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z"/><path d="M12 9v8"/>',
  speed: '<path d="M3 18a9 9 0 1 1 18 0"/><path d="M12 17l5-6M5 12l2 1M12 9v2M19 12l-2 1"/>',
  air: '<path d="M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7"/>',
  altitude: '<path d="M2 20l6-9 4 6 2-3 5 6z"/><path d="M19 13V3M16 6l3-3 3 3"/>',
  gravity: '<path d="M7 9h10l3 11H4z"/><circle cx="12" cy="6" r="2.500"/>',
  arrival: '<path d="M6 21V3M6 4h12l-3 4 3 4H6"/>',
  radio: '<circle cx="12" cy="9" r="2"/><path d="M12 11l-4 10M12 11l4 10M9.500 17h5M7.500 4.500a6 6 0 0 0 0 9M16.500 4.500a6 6 0 0 1 0 9"/>',
  stop: '<path d="M8 2h8l6 6v8l-6 6H8l-6-6V8z"/><path d="M8 12l3 3 5-6"/>',
  warning: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.100"/>',
  critical: '<path d="M12 2l10 10-10 10L2 12z"/><path d="M12 7v7M12 17v.100"/>',
  failure: '<path d="M8 2h8l6 6v8l-6 6H8l-6-6V8z"/><path d="M8.500 8.500l7 7M15.500 8.500l-7 7"/>',
  close: '<path d="M5 5l14 14M19 5L5 19"/>',
  check: '<path d="M4 13l5 5L20 6"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  back: '<path d="M20 12H5M11 5l-7 7 7 7"/>',
  dice: '<rect x="4" y="4" width="16" height="16"/><path d="M8.500 8.500v.100M15.500 8.500v.100M12 12v.100M8.500 15.500v.100M15.500 15.500v.100"/>',
  rocket: '<path d="M14 4c3-2 6-1.500 6-1.500s.500 3-1.500 6L13 15l-4-4z"/><path d="M9 11H5l3-4h4M13 15v4l4-3v-4M6 15c-2 1-2.500 5-2.500 5s4-.500 5-2.500"/><circle cx="15.500" cy="8" r="1.500"/>',
  thrust: '<path d="M8 3h8l-1 6H9zM9 12c0 4 3 5 3 10 0-5 3-6 3-10z"/>',
  action: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  helmet: '<circle cx="12" cy="11" r="9"/><path d="M5.500 11c0-6 13-6 13 0s-13 6-13 0zM7 20h10"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  sound: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11"/>',
  muted: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9.500l5 5M21 9.500l-5 5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.500v.100"/>',
  slow: '<path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/>',
  sun: '<circle cx="12" cy="12" r="5"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3M4 4l2 2M18 18l2 2M4 20l2-2M18 6l2-2"/>',
  earth: '<circle cx="12" cy="12" r="9"/><path d="M5 7c3 0 3 3 6 3s1-4 4-6M3.500 14c3-1 6 0 6 3s1 2 2 4M15 14c2-1 4 0 5 1-1 2-3 4-4 3s-2-3-1-4z"/>',
  moon: '<circle cx="12" cy="12" r="9"/><circle cx="9" cy="9" r="2"/><circle cx="15" cy="14" r="2.500"/><circle cx="8" cy="16" r="1"/>',
  planet: '<circle cx="12" cy="12" r="6"/><ellipse cx="12" cy="12" rx="11" ry="3" transform="rotate(-18 12 12)"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName, className = 'ico'): string {
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${PATHS[name]}</svg>`;
}

/** A neutral head and shoulders. The size shows the age group. */
export function personIcon(type: string, className = 'ico'): string {
  const scale = type.startsWith('adult') ? 1 : type.startsWith('teen') ? 0.86 : type === 'baby' ? 0.56 : 0.72;
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${1.35 / scale}" stroke-linecap="square" aria-hidden="true"><g transform="translate(12 22) scale(${scale}) translate(-12 -22)"><circle cx="12" cy="8" r="4.500"/><path d="M4 22v-2c0-4 3.500-6 8-6s8 2 8 6v2"/></g></svg>`;
}
