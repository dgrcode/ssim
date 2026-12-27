import { ACESFilmicToneMapping, Color, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene } from 'three';
import { WebGPURenderer } from 'three/webgpu';
import type { Appearance, HairStyle } from '../src/core/appearance';
import type { CrewMember, PersonType } from '../src/core/types';
import { lighting } from '../src/people/materials';
import { createPerson } from '../src/people/model';
import { computePose, createPose, type Motion } from '../src/people/pose';

const query = new URLSearchParams(location.search);
const types = (query.get('types') ?? 'adult-male').split(',') as PersonType[];
const yaws = (query.get('yaws') ?? '20,90,200').split(',').map(Number);
const size = Number(query.get('size') ?? 2);
const middle = Number(query.get('y') ?? 0.9);
const sunny = query.get('sun') === '1';

const pick = (name: string, person: number, normal: string) => query.get(name)?.split(',')[person] ?? normal;

const renderer = new WebGPURenderer({ antialias: true });
await renderer.init();
renderer.toneMapping = ACESFilmicToneMapping;
renderer.setPixelRatio(devicePixelRatio);
document.body.append(renderer.domElement);

const scene = new Scene();
scene.background = new Color(sunny ? 0x11141c : 0x7f93b8);
lighting.studio.value = sunny ? 0 : 1;
if (sunny) {
  const sun = new DirectionalLight(0xfff4e6, 3);
  sun.position.set(2, 3, -3);
  scene.add(sun, new HemisphereLight(0xbdd8ff, 0x8a7a66, 0.4));
}

const people = types.flatMap((type, t) => yaws.map((yaw) => {
  const member: CrewMember = {
    id: `suit-${t}`, type, name: ['Daniel', 'Ana', 'Leo', 'Mia'][t % 4]!, country: ['es', 'co', 'fr', 'jp'][t % 4]!,
    appearance: { hairStyle: (query.get('hair')?.split(',')[t] ?? 'short') as HairStyle, hairColor: pick('color', t, 'brown'), facialHair: pick('beard', t, 'none'), skin: pick('skin', t, 'tan'), eyes: pick('eyes', t, 'brown') } as Appearance,
  };
  const person = createPerson(member, t === 0);
  person.setHelmet(query.get('helmet') !== '0');
  scene.add(person.group);
  return { person, yaw };
}));
const gap = Number(query.get('gap') ?? 0.95);
people.forEach(({ person }, i) => person.group.position.set(((people.length - 1) / 2 - i) * gap, 0, 0));

const camera = new PerspectiveCamera(18, 1, 0.1, 100);
let turn = 0;
addEventListener('pointermove', (e) => {
  if (e.buttons) turn += e.movementX * 0.01;
});

function frame(ms: number) {
  camera.aspect = innerWidth / innerHeight;
  camera.position.set(0, middle, -size / 2 / Math.tan((camera.fov * Math.PI) / 360));
  camera.lookAt(0, middle, 0);
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  const motion = (query.get('motion') ?? 'idle') as Motion;
  for (const { person, yaw } of people) {
    person.group.rotation.y = (yaw * Math.PI) / 180 + turn;
    person.applyPose(computePose(person.dims, { motion, phase: Number(query.get('phase') ?? 0), time: Number(query.get('time') ?? 1) + (ms / 1000) * Number(query.has('live')), speed: 1.3, wave: Number(query.get('wave') ?? 0) }, createPose()));
  }
  void renderer.render(scene, camera);
}
void renderer.setAnimationLoop(frame);
(window as { game?: unknown }).game = people;
