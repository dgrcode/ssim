import { HAIR_HEX, SKIN_HEX, type HairStyle } from '../core/appearance';
import { EMBLEM_PATH } from '../core/emblem';
import type { CrewMember } from '../core/types';
import { shownFacialHair } from './crew';

/** Line icons on a 24 by 24 grid. */
const PATHS = {
  camera: '<path d="M3 8h4l2-2.5h6L17 8h4v11H3z"/><circle cx="12" cy="13" r="3.5"/>',
  cockpit: '<path d="M4 18c0-8 3.5-13 8-13s8 5 8 13z"/><path d="M5.5 12h13M12 5v7"/>',
  target: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  land: '<path d="M12 3v11M7 9.5l5 5 5-5"/><path d="M3 20h18"/>',
  takeoff: '<path d="M12 15V4M7 8.5l5-5 5 5"/><path d="M3 20h18M8 18v2M16 18v2"/>',
  exit: '<path d="M13 4H5v16h8"/><path d="M10 12h11M17 8l4 4-4 4"/>',
  enter: '<path d="M12 2c3 2.5 4 6 4 9v6H8v-6c0-3 1-6.500 4-9z"/><path d="M8 13l-3 4v3l3-2M16 13l3 4v3l-3-2"/><circle cx="12" cy="9" r="1.5"/><path d="M12 17v5M10 20l2 2 2-2"/>',
  jetpack: '<rect x="5" y="3" width="5" height="11" rx="2.500"/><rect x="14" y="3" width="5" height="11" rx="2.500"/><path d="M10 6h4M10 11h4M6 14l-.5 2.500h4L9 14M15 14l-.5 2.500h4L18 14M7.500 18.500v3M16.500 18.500v3"/>',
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
  iso: '<rect x="3" y="3" width="18" height="18"/><path d="M8 5.500v5M5.500 8h5M13.500 16h5M20 4L4 20"/>',
  aperture: '<circle cx="12" cy="12" r="9"/><path d="M14.500 3.500L9 12M20.500 9l-10-1.500M18 18.500L14.500 9M9.500 20.500L15 12M3.500 15l10 1.500M6 5.500L9.500 15"/>',
  focus: '<path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5"/><circle cx="12" cy="12" r="3"/>',
  zoom: '<circle cx="10.500" cy="10.500" r="7"/><path d="M15.500 15.500L21 21M10.500 7.500v6M7.500 10.500h6"/>',
  label: '<path d="M3 5h11l7 7-7 7H3z"/><circle cx="7.500" cy="12" r="1"/>',
  close: '<path d="M5 5l14 14M19 5L5 19"/>',
  trash: '<path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>',
  copy: '<path d="M8 8h12v13H8z"/><path d="M16 8V3H4v13h4"/>',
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
  mercury: '<circle cx="12" cy="12" r="8"/><path d="M8 5c3 3 0 6 3 9s4 2 4 5"/><circle cx="15.500" cy="10" r="2"/><circle cx="7.500" cy="14" r="1"/>',
  mars: '<circle cx="12" cy="12" r="9"/><path d="M7 4.800c2.500 2 7.500 2 10 0"/><path d="M5.500 14c3-2 4 1 6.500 0s3-1.500 5.500-.5"/><circle cx="7.500" cy="10" r="1"/>',
  venus: '<circle cx="12" cy="12" r="9"/><path d="M4.500 8c5-2 6 3 14 .5M3.200 13c6-3 9 3 17.600-.5M6 18c4-2 7 1.500 11.500-.5"/>',
  jupiter: '<circle cx="12" cy="12" r="9"/><path d="M4 9h16M3 13h18M5.500 17h13"/><ellipse cx="15" cy="15" rx="2.500" ry="1.500"/>',
  icegiant: '<circle cx="12" cy="12" r="9"/><path d="M4 9c5 2 11 2 16 0"/>',
  planet: '<circle cx="12" cy="12" r="6"/><ellipse cx="12" cy="12" rx="11" ry="3" transform="rotate(-18 12 12)"/>',
  /* Each of the icons below shows one feature of its body. */
  phobos: '<path d="M3 11c0-4 4-7 10-6s9 3 8 8-6 7-11 6-7-4-7-8z"/><circle cx="8.500" cy="11" r="3"/><path d="M14 9l5 3M13 13l5 3"/>',
  deimos: '<path d="M6 12c0-4 3-6 7-5s6 3 5 6-3 4-7 4-5-2-5-5z"/><path d="M10 11v.100M14 13v.100"/>',
  io: '<circle cx="11" cy="14" r="8"/><path d="M14.500 7l2-2.500M16.500 4.500c-1-3-5-3-5 0M16.500 4.500c1-3 5-3 5.500 1"/><circle cx="8" cy="12" r="1.500" fill="currentColor"/><circle cx="13" cy="17" r="1.500" fill="currentColor"/>',
  europa: '<circle cx="12" cy="12" r="9"/><path d="M4 8c5 3 10 5 17 6M6 18c3-5 8-11 12-13M3.500 13c4-1 9 2 10 8M9 4c1 4 5 8 11 9"/>',
  ganymede: '<circle cx="12" cy="12" r="9"/><path d="M5 7c6 2 8 9 14 11M7.500 5c6 2 7 8 13 10M4 14c3 1 4 3 5 6"/><circle cx="7.500" cy="11.500" r="1" fill="currentColor"/><circle cx="16" cy="7.500" r="1.500"/>',
  callisto: '<circle cx="12" cy="12" r="9"/><circle cx="10" cy="10" r="4"/><circle cx="10" cy="10" r="1.200" fill="currentColor"/><path d="M16 8v.100M17 13v.100M14.500 17v.100M9 17v.100M6 15v.100M15 5.500v.100"/>',
  mimas: '<circle cx="12" cy="12" r="9"/><circle cx="9.500" cy="10" r="5"/><circle cx="9.500" cy="10" r="1.500" fill="currentColor"/>',
  enceladus: '<circle cx="12" cy="10" r="8"/><path d="M8 13l3 3M11.500 12l3 3M15 11l2.500 2.500"/><path d="M9 19l-2 4M12 19v4M15 19l2 4"/>',
  tethys: '<circle cx="12" cy="12" r="9"/><path d="M13 3c-6 5-6 13 0 18M16 4c-6 5-6 11 0 16"/>',
  dione: '<circle cx="12" cy="12" r="9"/><path d="M5 7c4 0 6 2 6 6M7 4.500c5 1 8 5 7 9M3.500 12c3 0 5 2 5 5M5 17c2 0 3 1 3 3"/>',
  rhea: '<circle cx="12" cy="12" r="9"/><circle cx="14" cy="10" r="1.800" fill="currentColor"/><path d="M14 6v-1.500M14 14v4M10 10H5M18 10h1.500M11 7L9 5M17 13l2 2M11 13l-3 4M17 7l1-1"/>',
  titan: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="10.500" stroke-dasharray="2.500 2.500"/><path d="M5.500 10h13M5.500 14h13"/>',
  iapetus: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>',
  miranda: '<circle cx="12" cy="12" r="9"/><path d="M7 8l5 7 5-7M9.500 6.500l2.500 4 2.500-4M5 16l4 3"/>',
  ariel: '<circle cx="12" cy="12" r="9"/><path d="M3.500 10l4.500 3 3-4 4 5 5.500-3M7 19l4-3 5 3"/>',
  umbriel: '<circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity="0.35"/><circle cx="12" cy="6.500" r="2.500" stroke-width="2"/>',
  titania: '<circle cx="12" cy="12" r="9"/><path d="M4 15l6-4 3 1 7-5M5 18l6-4 3 1 6-4.500"/>',
  oberon: '<circle cx="12" cy="12" r="9"/><circle cx="8.500" cy="9" r="2" fill="currentColor"/><circle cx="15.500" cy="11" r="1.500" fill="currentColor"/><circle cx="10" cy="16" r="2.500" fill="currentColor"/>',
  triton: '<circle cx="12" cy="12" r="9"/><circle cx="8" cy="8" r="1.500"/><circle cx="13" cy="6.500" r="1.500"/><circle cx="12" cy="11" r="1.500"/><circle cx="17" cy="9.500" r="1.500"/><path d="M5 15h9M9 18h9"/>',
  pluto: '<circle cx="12" cy="12" r="9"/><path d="M13 19c-4-2-6.500-4.500-6.500-7a3 3 0 0 1 6-1 3 3 0 0 1 6 1c0 2.500-2 5-5.500 7z" fill="currentColor"/>',
  charon: '<circle cx="12" cy="12" r="9"/><path d="M5.500 6a9 9 0 0 1 13 0c-3 4-10 4-13 0z" fill="currentColor"/><path d="M3.500 14l6 1 4-1 7 2"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName, className = 'ico'): string {
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${PATHS[name]}</svg>`;
}

/** The hair behind and in front of the head of a portrait. */
const HAIR_SHAPES: Record<HairStyle, readonly [back: string, front: string]> = {
  short: ['', 'M10 15c-1-8 3-11 10-11s11 3 10 11c-1-3-2-5-4-6-4 1-9 1-13 0-2 1-2 3-3 6z'],
  curly: ['M9 17c-4-3-2-6-1-8-1-4 3-6 5-6 3-3 6-2 7-1 2-2 6-1 7 1 4 0 5 3 5 6 2 3 1 6-1 8z', 'M10 14c0-3 2-5 4-5 2 1 4 1 6 0 2 1 4 1 6 0 2 0 4 2 4 5 1-7-3-9-10-9s-11 2-10 9z'],
  long: ['M9 30c-2-6-1-12 0-17C10 6 14 4 20 4s10 2 11 9c1 5 2 11 0 17z', 'M10 17c-1-9 3-12 10-12s11 3 10 12c-1-4-4-7-9-9-3 3-8 4-11 9z'],
  bald: ['', ''],
  ponytail: ['M26 6c6-1 9 3 8 9 0 4 1 7-1 10-3-3-4-7-4-11z', 'M10 14c0-7 4-10 10-10s10 3 10 10c-1-3-4-6-10-6s-9 3-10 6z'],
};

/** A flat portrait with the hair and the skin of a person. */
export function portrait(member: CrewMember): string {
  const { skin, hairColor, hairStyle } = member.appearance;
  const hex = (value: number) => `#${value.toString(16).padStart(6, '0')}`;
  const [skinFill, hair] = [hex(SKIN_HEX[skin]), hex(HAIR_HEX[hairColor])];
  const [back, front] = member.type === 'baby' && hairStyle !== 'bald' ? ['', 'M14 8c2-3 9-3 12 0-3-1-9-1-12 0z'] : HAIR_SHAPES[hairStyle];
  const scale = member.type.startsWith('adult') ? 1 : member.type.startsWith('teen') ? 0.94 : member.type === 'baby' ? 0.76 : 0.86;
  const face = shownFacialHair(member);
  const beard = face === 'beard' || face === 'stubble' ? `<path d="M10 14.500c.500 4 1.500 6 3.500 6.300 2 .300 3-1 6.500-1s4.500 1.300 6.500 1c2-.300 3-2.300 3.500-6.300 0 9-4 12.500-10 12.500s-10-3.500-10-12.500z" fill="${hair}" opacity="${face === 'beard' ? 1 : 0.35}"/>` : '';
  const moustache = face === 'moustache' ? `<path d="M14.500 21c2-2.500 4-2.500 5.500-1.500 1.500-1 3.500-1 5.500 1.500-2 0-4 .200-5.500-.500-1.500.700-3.500.500-5.500.500z" fill="${hair}"/>` : '';
  return `<svg class="portrait" viewBox="0 0 40 40" aria-hidden="true"><g transform="translate(20 40) scale(${scale}) translate(-20 -40)"><path d="${back}" fill="${hair}"/><path d="M5 40c0-7 5-10 15-10s15 3 15 10z" fill="#cfd5dc"/><path d="M16 24h8v7c-2 2-6 2-8 0z" fill="${skinFill}"/><path d="M10 15c0-6 4-9 10-9s10 3 10 9c0 7-4 12-10 12S10 22 10 15z" fill="${skinFill}"/>${beard}${moustache}<path d="${front}" fill="${hair}"/></g></svg>`;
}

/** The emblem of the astronauts in the color of the text. */
export const emblem = (): string => `<svg class="emblem" viewBox="0 0 100 100" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${EMBLEM_PATH}"/></svg>`;
