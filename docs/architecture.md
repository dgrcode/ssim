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
- **Ground:** the ground is at the mean radius within `flatRadius` of a site. Planet meshes must not go above the mean radius near a site. Terrain patches cover them. The Moon patch is flat only around the pads, up to about 110 m from the center.
- **Moon ground:** `moon-field.ts` makes the height maps in a worker (`moon-light.worker.ts`) at the start of the game: a near map (1 m), a far map (9 m), and a small tile for the dust. The mesh, the walking height, the shadows, and the color all use these maps. `moon-ground.ts` draws rings of cells around the player, with the smallest cells near the player.
- **Moon rocks:** `rock-shape.ts` makes the shapes and a solid rock texture from formulas. `moon-rocks.ts` places the rocks and draws them, with dust on the top and at the base.
- **Late update:** a body moves up to thousands of km in one frame at a fast time speed. Code that compares the camera or the captain with a body must use values of the same frame. `lateUpdate` of a module runs after `update` of all modules, when all positions are correct.
- **Moon quad:** `quad.ts` calculates the motion with a spring and a damper for each wheel, in steps of 1/240 s. It has no dependency on the scene, so the tests can drive it. `quad-model.ts` makes the shapes and moves the handlebar to the body size of the rider. `mount.ts` gives the places of the body, the hands, and the feet for each moment of the mount movement, and `pose.ts` bends the limbs to these places. `surface.ts` connects the quad, the captain, the rocks, and the dust. `rock-field.ts` gives the rocks to the wheels and to the walkers.
- **Lamps on the Moon:** `src/core/lamps.ts` adds the light of the quad headlights and the helmet lamps in the materials of the ground, the rocks, the people, the quad, the ship, and the base. A new light in the scene makes three.js compile all materials again, and that stops the picture for a moment. The lamps make no shadows. `surface.ts` sets the lamps in each frame.
- **Light at night:** on the Moon, the ground, the rocks, and the marks in the dust use `nightLight` in `moon-ground.ts`. A new material that lies on the ground must use it too. Without it, the material is black at night. People and vehicles use `lighting.fill` and `lighting.fillFrom`.
- **Hill shadows:** the worker calculates the edge of the shadow for each texel when the direction of the Sun changes. `src/core/terrainShade.ts` holds the result, and `src/space/lighting.ts` applies it to the ground, the people, the rocks, and the ship. Only the Moon has hill shadows.
- **Safety stop:** `flight.ts` stops the ship above `floorAltitude`. During the stop, the engines point against the motion, and at low speed the nose points up. A manual rotation stops this for some seconds. Above a body without a solid surface, the deceleration increases with the speed of the fall, so the vertical braking takes at most 60 s. A body with a solid surface always uses 50 m/s².
- **Temperature on Mars:** `THIN_AIR_DAY` in `src/flight/atmosphere.ts` has the daily cycle at the ground, and the difference from the mean air decreases with altitude. The source is Munguira et al. (2023), "Near Surface Atmospheric Temperatures at Jezero From Mars 2020 MEDA Measurements", JGR Planets 128, https://doi.org/10.1029/2022JE007559. A value is the mean of the surface temperature and the air temperature at 1.45 m in Table 1, for Ls 90 and Ls 180: -4 °C at 13:00 and -80 °C before sunrise. The times between these extremes come from Figure 2, read by eye. The altitude depth of 2 km is an estimate. The game uses the summer values all year.
- **Temperature alerts:** `LIMITS` in `src/flight/atmosphere.ts` has the usual limits. A body can have its own `temperatureLimits`, in its atmosphere or, without an atmosphere, in its body data. On Mercury, noon is orange and the morning is yellow. Cold gives no alert on any body.
- **Data sources for Mercury and Venus:** the orbit elements agree with https://ssd.jpl.nasa.gov/planets/approx_pos.html, and the rotation agrees with `pck00011.tpc` from NAIF. The radius and GM come from JPL Horizons (https://ssd.jpl.nasa.gov/api/horizons.api). The density and temperature of the air of Venus come from the Venus International Reference Atmosphere, as given in Table 3.1.1 of Justus and Braun, "Atmospheric Environments for Entry, Descent and Landing (EDL)", https://ntrs.nasa.gov/citations/20070032693. The pressures are from the gas law with a molar mass of 43.45 g/mol, and the surface pressure agrees with https://spenvis.oma.be/ecss/e_st_10_04c/ecss_18_07_02.htm. The pressure at 140 km has no source.
- **Cloud planets:** `src/space/giants.ts` draws the four giant planets: the globe, the haze, and the fog below the pressure of 1 bar. The reference level of each body is at 1 bar. The globe is not visible when the fog covers the full view. `saturn-rings.ts` draws the rings and gives their shadow to the planet.
- **Shadows:** `src/space/lighting.ts` makes two shadow maps: a sharp one around the captain, and a wide one. An object that only the shadow maps must show is on `SHADOW_LAYER`. The soft circle below a person is only for the crew selection, which has no sun.
- **Ship axes:** local +Y points to the nose, and local +Z is the side with ceramic tiles. When the booster is attached, the ship origin is `BOOSTER_HEIGHT` above the booster origin.
- **Astronauts and crews:** `src/view/roster.ts` has all changes to the saved data as pure functions, and reads and writes `localStorage` (key `ssim-roster`, with a version number). It also reads the older data, which has the crews in `missions`. A crew has only the ids of its astronauts, with the captain first. `CrewScreen` writes `state.crewStage`: the visible people, the person in focus, the camera angles, and the part of the window without panels. `state.crew` gets its value from `crewReady`. The debug page does not use the saved data. `src/core/appearance.ts` has the options and the colors of the features, and `src/core/emblem.ts` has the shape of the emblem for the suit and the panels.
- **Loading screen:** `index.html` has the picture, and `src/loading.ts` changes it. A module with a slow `init` has `loading` with a label and its part of the time, and can report its progress. The screen goes away after the first complete picture of the game.
- **Bodies on the crew stage:** `body.ts` makes the geometry of one person, which takes about 0.15 s. `body-maker.ts` does this in a worker, one person at a time, so the picture does not stop. `Cast.prepare` gives the people who are ready. `Cast.sync` makes all people at once, for the start of a mission. While no crew is open, only one astronaut is on the stage.
- **Return of the booster:** `boosterReturn.ts` plans the full flight at the separation: free fall, flip, boostback burn, turn, drag, and landing burn. It returns functions of the time, so the result does not depend on the time scale. The engines and the gas thrusters come from the same plan as the motion. A separation that is too late for this plan uses the guided path of `descent.ts`.
- **Camera in manual flight:** `freeView.ts` decides when the player has full control. `CameraRig` then keeps the rotation of the outside camera fixed relative to the stars, and the cabin seat points to the nose.
- **Orbit map:** `orbit.ts` calculates the orbit around the reference body from the position and the velocity, as if no other body and no engine acts. `orbitMap.ts` draws it. A body without a solid surface never has an impact: a path into it has the status `air`.
- **Marks:** `markerLayer.ts` gives a mark to each body that is in view. Out of view, only the target, the reference body, its parent, the Sun, and Earth have one. `Hud.blockedAreas` collects the interface parts of all modules from the document, and `cockpit.ts` adds its screens. No label and no edge arrow covers them. A new interface part that is not a button or a list must be in `INTERFACE_PARTS` in `hud.ts`.
- **Instrument panel:** `flightPanel.ts` puts the instruments at the bottom of the screen, below an arc. During a launch, the arc has the timeline. `panelLayout` in `timeline.ts` has the sizes. `gauges.ts` makes each instrument as SVG text from numbers, so the tests can check the geometry. The CSS variable `--band` has the height of the panel, and `--above` has the height of the buttons above it. `src/core/nozzles.ts` has the engine positions for the 3D model and for the instrument.
- **Sound and vibration:** `src/core/air.ts` has how well the air carries both. Outside the ship, there is no sound and no camera shake in a vacuum. In the cabin, the structure carries a small part.
- **Helmet view:** `visor.ts` is one shader that covers the picture. It draws the rim, the reflections, the glare, and the data. It divides its colors by the exposure, because the tone mapping applies to the full picture. `visorShape.ts` has the outline of the glass, which the shader and the data share. `visorHud.ts` draws the data on a canvas, only when a value changes. `strokeFont.ts` is the line lettering, so no font file is necessary. A character that it does not have uses the system font. The class `projected` gives the HTML controls and marks the same look.
- **Interface:** each control has an icon, a color, and a short English label. A child who cannot read must be able to continue.
- **Assets:** only assets whose license permits commercial use without a share-alike condition. Record each file in `CREDITS.md` with its source, author, and license. Generate models and sounds with code. The recordings are the exception: the footsteps, mixed with `scripts/footstep-sounds.mjs`, and the voice of the countdown, cut with `scripts/countdown-sounds.mjs`.
- **Comments:** declarations can have a short docstring. Logic has no comments, except for an external constraint, a pointer to related logic, or a contract docstring. Use Simplified Technical English: short sentences and active voice.
- **Markdown:** one paragraph on one line.

## How to add a planet

Mars is the example. Copy its pattern, and add to the tables below. Do not add a new `if` for one planet to shared code when a table can hold the difference.

1. **Data:** `BodyId` in `src/core/types.ts`, `src/space/bodies.ts` (radius, gravity, atmosphere), and `src/space/motion-data.ts` (JPL orbit elements and the IAU rotation).
2. **Picture:** one file such as `src/space/mars.ts` with a `PlanetDefinition`, and one entry in `PLANETS` in `src/space/planets.ts`. That file loads the textures when the camera comes near, and draws the sky from an `AirModel`. Put the texture as `8k_<name>.jpg` and `2k_<name>.jpg` in `public/textures`, and record it in `CREDITS.md` and `scripts/space-textures.mjs`. A planet with thick clouds can also give `clouds`, `createSky`, and `overcast`; `src/space/venus.ts` is the example. An atmosphere that does not agree with the exponential model has a `profile` in `bodies.ts`.
3. **Light:** an entry in `SURROUNDINGS` in `src/space/surroundings.ts`. The brightness of the Sun is the same at all planets, as if the camera adapts.
4. **Flight:** `ORBIT_ALTITUDE` in `src/flight/config.ts`. A body without a solid surface needs no site. `floorAltitude` in `src/flight/world.ts` stops the ship there.
5. **Site, only with a solid surface:** `SITES` in `src/core/sites.ts` and `SHIP_LANDING_OFFSET` in `src/flight/config.ts`. A site without a booster gets the base from `src/vehicle/moonSite.ts` automatically. Add its colors to `GROUND_LOOKS` in `src/vehicle/grounds.ts`. A landing through dense air has an entry in `DENSE_LANDING`. A site with a booster needs an entry in `LAUNCH_TIMES`, structures such as `src/vehicle/venusSite.ts`, and, if the Earth ascent is too fast for its air, an ascent in `src/flight/ascent.ts`.
6. **Ground, only with a solid surface:** a file such as `src/people/mars-terrain.ts`, and an entry in `BUILDERS` in `src/people/index.ts`, and in `STRUCTURES` and `RANGE` in `src/people/surface.ts`. The height must not be below zero. The mean color must agree with the color that the planet material uses near the site.
7. **Interface:** `BODY_ICONS` in `src/view/hud.ts` and `COLORS` in `src/view/orbitMap.ts`.
8. **Checks:** presets in `dev/space.ts`, starts in `src/debug.ts`, and tests for the position, the landing, the take-off, and the ground.

## Checks

- `npm run typecheck`, `npm test`, and `npm run build`.
- `node scripts/shot.mjs <url> .shots/<name>.png [waitMs] [javascript]` takes a screenshot in Chrome. The game context is `window.game`.
- `/debug` starts the game at the countdown. The `at` query parameter selects a different start, for example `/debug?at=separation`. See `src/debug.ts`.
