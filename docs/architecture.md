# Architecture

Read `docs/concept.md` for the game concept. This file defines the technical contracts.

## Structure

- `src/core/`: shared contracts and the frame loop. `types.ts` defines all state, commands, and frames of reference. `sites.ts` defines launch sites and vehicle dimensions.
- Each other folder in `src/` is one module with a `create…Module()` factory in its `index.ts`. Modules communicate only through `ctx.state`, `ctx.input`, and `ctx.bus`. A module can import from `src/core/`, but not from another module.
- `src/main.ts` connects the modules.
- `dev/<module>.html` is a development page that runs one module with a prepared state.

## Module responsibilities

| Folder | Owns | Writes to state |
|---|---|---|
| `src/space/` | Body data, ephemeris, planets, Sun, sky, atmosphere, scene lighting | nothing |
| `src/flight/` | All motion of the ship and booster, time speed, environment readings, alerts, launch timeline logic, phase changes except `crew`, `boarding`, and `surface` | `time scale`, `ship`, `booster`, `launch`, `environment`, `target`, `phase` |
| `src/vehicle/` | Models of the ship and booster, engine and separation effects, launch site structures | nothing |
| `src/view/` | Input devices, cameras, cockpit, indicators, markers, menus, crew selection interface, launch timeline interface | `input`, `view`, `crew` |
| `src/people/` | People models, terrain around the sites, walking, boarding cinematic | `captain`, `phase` for `boarding` and `surface` |
| `src/audio/` | All sound | nothing |

## Rules

- **Units:** SI units and radians, except where a name says otherwise.
- **Real scale:** world positions are JavaScript doubles. Keep the camera at the render origin. Convert each world position with `ctx.toRender` before you give it to a mesh. Never put a world position in a GPU buffer.
- **Renderer:** `WebGPURenderer` from `three/webgpu` with a logarithmic depth buffer. Write shaders in TSL (`three/tsl`). `ShaderMaterial` does not work. The code must also work with `?webgl`.
- **Ground:** the ground is at the mean radius within `flatRadius` of a site. Planet meshes must not go above the mean radius near a site. Terrain patches cover them.
- **Shadows:** `src/space/lighting.ts` makes two shadow maps: a sharp one around the captain, and a wide one. An object that only the shadow maps must show is on `SHADOW_LAYER`. The soft circle below a person is only for the crew selection, which has no sun.
- **Ship axes:** local +Y points to the nose, and local +Z is the side with ceramic tiles. When the booster is attached, the ship origin is `BOOSTER_HEIGHT` above the booster origin.
- **Interface:** each control has an icon, a color, and a short English label. A child who cannot read must be able to continue.
- **Assets:** only assets whose license permits commercial use without a share-alike condition. Record each file in `CREDITS.md` with its source, author, and license. Generate models and sounds with code. The footsteps are the exception: they are recordings, mixed with `scripts/footstep-sounds.mjs`.
- **Comments:** declarations can have a short docstring. Logic has no comments, except for an external constraint, a pointer to related logic, or a contract docstring. Use Simplified Technical English: short sentences and active voice.
- **Markdown:** one paragraph on one line.

## Checks

- `npm run typecheck`, `npm test`, and `npm run build`.
- `node scripts/shot.mjs <url> .shots/<name>.png [waitMs] [javascript]` takes a screenshot in Chrome. The game context is `window.game`.
- `/debug` starts the game at the countdown. The `at` query parameter selects a different start, for example `/debug?at=separation`. See `src/debug.ts`.
