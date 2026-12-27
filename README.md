# Solar System Simulator

A solar system simulator for the browser, for children from 4 years, alone or with a parent. You make a crew, take off from Earth, select a target, and the autopilot flies there. Then you can walk and drive on the surface.

**[Play it in your browser](https://dgrcode.github.io/ssim/)**

![The rocket takes off from the launch tower, between clouds of smoke and fire](docs/images/launch.jpg)

My son loves to watch SpaceX launches, so they are a big inspiration for this game. You can see it in the shape of the spacecraft and in the launch screen.

- All eight planets, Pluto, and 21 moons, with real sizes and distances.
- Real surface gravity on each body that you can land on.
- Keyboard and gamepad controls. Touch support is basic.

The project is in development.

## Pictures

![The game screen during the take-off, with the flight controls, the mission timeline, the speed, and the altitude](docs/images/liftoff-controls.jpg)

| | |
|---|---|
| ![The ship above the ocean of Earth, with the reflection of the Sun on the water](docs/images/earth-orbit.jpg) | ![The ship above a base on the Moon, with its engines on](docs/images/moon-landing.jpg) |
| In orbit around Earth | At the Moon base |
| ![An astronaut on a quad, high above the surface of the Moon](docs/images/moon-quad.jpg) | ![The dark ship in front of the thin blue edge of Uranus](docs/images/uranus.jpg) |
| A quad jump in low gravity | The night side of Uranus |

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
