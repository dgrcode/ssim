# Solar System Simulator

A solar system simulator for the browser, for children from 4 years, alone or with a parent. You make a crew, take off from Earth, select a target, and the autopilot flies there. Then you can walk and drive on the surface.

- All eight planets, Pluto, and 21 moons, with real sizes and distances.
- Real surface gravity on each body that you can land on.
- Keyboard and gamepad controls. Touch support is basic.

The project is in development.

## Run it

You need Node.js 22.12 or later.

```sh
npm install
npm run dev
```

Open the address that the command shows. The game uses WebGPU, with WebGL 2 for older browsers.

## Controls

| Action | Keyboard | Gamepad (Xbox layout) |
|---|---|---|
| Move or steer | `W` `A` `S` `D` or arrows | Left stick |
| Look | Drag with the pointer | Right stick |
| Roll | `Q` `E` | `X` `B` |
| Thrust | `Shift` | Right trigger |
| Main action or confirm | `Space` or `Enter` | `A` |
| Menu | `Tab` | Start or Back |
| Go back | `Esc` or `Backspace` | `B` |
| Change the view | `V` | `Y` |
| Select a target | `T` | |
| Land | `L` | |
| Fast travel | `F` | |
| Quad | `R` | `X` |
| Jetpack | `J` | `B` |
| Time speed | `,` `.` or `1` to `7` | `LB` `RB` |
| Photo mode | `P` | |
| Mute | `M` | |

## Development

| Command | Result |
|---|---|
| `npm run typecheck` | Checks the types |
| `npm test` | Runs the tests |
| `npm run build` | Makes the static website in `dist/` |

The `/debug` page starts the game at the countdown. The `at` query parameter selects a different start, for example `/debug?at=separation`.

- [`docs/concept.md`](docs/concept.md) describes the game.
- [`docs/architecture.md`](docs/architecture.md) describes the code.

## License and credits

The code has the [MIT license](LICENSE).

The MIT license does not apply to the third-party assets, such as the textures, sounds, and flags. Each asset keeps its own license. [`CREDITS.md`](CREDITS.md) gives the source, author, and license of each one. The game also shows this list on its Credits screen. If you publish a copy of the game, keep these credits.

This project has no connection to NASA or SpaceX, and they do not endorse it.
