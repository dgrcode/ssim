# Solar system simulator: concept

Status: draft 5, 2026-12-23. The topic numbers are permanent. Items marked **Proposed** are suggestions that the project owner has not approved.

## 1. Core experience

Free exploration. The player selects a crew on Earth, takes off, and flies to space. In the cockpit, the player is the captain and selects a target. The autopilot flies there.

## 2. Player

Children from 4 years, alone or with a parent. There is one mode for everyone. Text is present and gives children a reason to learn to read, but a child who cannot read must be able to continue.

- **Proposed:** every control has an icon, a color, and a text label.

## 3. Platform and controls

Browser, with no installation. Laptops first, then tablets and phones. Keyboard and gamepad (standard Xbox layout) are required. Touch is basic.

- **Proposed:** graphics quality levels, because a phone cannot show the same detail as a laptop.

## 4. Goals

No missions, rewards, or scores now. The design must permit missions later.

## 5. Planets and moons

All eight planets, Pluto, and the main moons. The player can land and walk on every body that has a solid surface, with its real gravity.

**Moon list (21):**

- The 16 moons with a diameter above 1,000 km: Ganymede, Titan, Callisto, Io, the Moon, Europa, Triton, Titania, Rhea, Oberon, Iapetus, Charon, Umbriel, Ariel, Dione, Tethys.
- Five smaller moons that are interesting: Enceladus, Miranda, Mimas, Phobos, Deimos.

**Small bodies.** The player can land on all 21 bodies, walk, and drive. Phobos and Deimos have almost no gravity, so the autopilot holds the ship near them with gas jets. The suit and the quad also use small jets, so that a jump comes down. The planet of a moon is visible from each landing site. Titan has an orange sky and dense air that nobody can breathe.

**Environment alerts.** The ship and the suit show pressure, temperature, speed, and the external atmosphere. Alerts consider temperature, pressure, atmospheric density combined with speed, and toxic or corrosive gas.

- Yellow: warning.
- Orange: near a critical condition.
- Red: in reality, the ship or suit would be destroyed.

Nobody dies and nothing breaks.

**Gas and ice giants.** The ship can descend past the depth where it would be crushed, up to about 20% more. Then it stops. The daylight decreases with the depth as in the real gas. On Uranus and Neptune, the light becomes deep blue, because methane absorbs the red light.

- **Proposed:** the crew stays inside the ship at these planets. The Sun uses the same limit rule.
- **Later:** map tiles for Earth with 500 m per pixel. It is too early for this optimization.

## 6. Scale

Sizes and distances are real. Space is mostly dark, with stars. Cockpit markers, similar to augmented reality, show where the targets are. This is a primary purpose of the game: it corrects the false scale of usual solar system pictures.

## 7. Launch sites

Earth has a site similar to the Starship launch site. Other bodies have sites that earlier generations built. Where gravity is high, booster stages wait near the pad, and a crane puts the ship on a booster. Where gravity is low, the ship lands and takes off without a booster.

Only Earth and Venus need boosters. All other bodies with a solid surface have much lower gravity.

## 8. Rockets

One vehicle, based on Starship and its booster. The booster has limited fuel, separates, and returns. The ship has unlimited fuel. Paint and vehicle selection can come later.

The ship is an original model with its own name. Its shape is similar to Starship: one side is metal and the other side has ceramic tiles. It has no SpaceX names or logos.

## 9. People

The player creates a captain and adds crew members, up to 20 people in total. Types: adult, teenager, and kid (male or female), and baby. Each person has a name and a country. The suit shows the name and the flag. Everyone always wears a suit. The helmet is off only on the selection screen. The player controls only the captain. After a landing, all the crew goes out.

- **Proposed:** each person gets a default name, so a child can start without typing.
A new game starts with one astronaut, Alex, a boy, and one crew with Alex as the captain. The game selects his country from the time zone of the browser, then from its languages. Without a match, the country is Spain. The player can select from the 193 members of the United Nations, Kosovo, Palestine, Puerto Rico, Taiwan, and Vatican City. The list shows the current country and the country from the browser first, then all the others in alphabetical order. The player can select any person and change the type, the name, and the country.

The player selects the appearance of each person. There are four options for each feature:

- **Skin:** light, tan, brown, dark.
- **Eyes:** brown, blue, green, gray.
- **Hair color:** black, brown, blond, red.
- **Hairstyle:** bald, short, curly, long, ponytail. A baby is bald or has thin hair.
- **Facial hair:** none, stubble, moustache, beard. Only male adults and teenagers have it.

The name, the type, the country, and the appearance are in one list. When the player changes a feature of the face or the hair, the camera shows the face. When the player changes the age or the sex, it shows the full body.

- A baby cannot be the captain.
- An adult or teenager carries each baby out of the ship. On the ground, the baby can crawl.
- The people have the look of a painted sculpture, like the series Arcane: visible brush strokes, clear planes in the face, and hair in large locks. The suit has continuous limbs. They are not photorealistic.

## 10. Before launch

A short cinematic shows the crew on the bridge to the ship. The camera then shows the launchpad. The player presses a button to start a 10-second countdown. The voice is the original commentary of the Apollo 11 launch. It continues with "all engine running, liftoff" when the player starts the engines.

## 11. Launch

A timeline on a flat arc, similar to the SpaceX streams, shows the key events. The present time is at the top of the arc. The player presses a button for the countdown, the ignition, and the stage separation. All other events are automatic, and precise timing is not necessary.

- After the separation, the booster turns around with jets of cold gas. It then starts its engines and flies back. The camera flies in front of the ship and looks back, so that the player sees the ship and the booster. When the booster starts to fly back, the camera returns to its normal position. From a distance of 50 m until its landing, the booster has a marker, as the Moon and the Sun have.
- **Proposed:** the timeline waits at an event until the player presses the button.
- On the left of the timeline, one instrument shows the engines of the active stage. A bright dot is an engine that runs. The arc around the engines shows the propellant. The ship has unlimited fuel, so its arc is full and has an infinity sign.
- Next to it, a ball shows the vehicle in three dimensions, with the horizon and the direction north.
- On the right, two dials show the speed and the altitude. A full dial is the value in orbit. These values are not in the panels at the top.
- The arc goes from one edge of the screen to the other. It is the top edge of the instrument panel.
- The instruments stay after the launch, in space, during a landing, and on the ground. Then the buttons are in the middle, in place of the timeline. In the cabin, the screens of the cockpit show the data after the launch.
- The instruments are the reference for the style of the full flight interface: thin lines, round shapes, and no boxes.
- The smoke has an anime style: solid billows with clear light and shadow. The trail is one continuous column.

## 12. Flight and gravity

Launch to orbit is automatic. In space, the player has three options at any time:

- Select a target. The autopilot flies there and enters orbit.
- Select "land". The ship lands on the target.
- Fly manually with WASD or the arrow keys, for example to leave an orbit. The Q and E keys roll the ship, and the Shift key starts the engines. A gamepad does the same.
- To leave an orbit, the player points the ship along the flight direction, and holds Shift until the ship has the escape speed. This takes 160 s at 1x. The screen shows the keys, the flight direction, and the escape speed.
- The target list shows the Sun and the planets. A tap on a planet with moons shows that planet and its moons, and a second tap selects one of them. The moons of the system where the ship is show when the list opens. A dot below a planet is one moon.
- A round map on the right side shows the nearest body and the orbit of the ship. The map is visible up to 30 radii from the body. A green orbit is stable without engines. A red orbit that blinks ends on the surface, and the map shows the time until the impact. A yellow orbit goes through the atmosphere. A white orbit leaves the body, or the autopilot changes it. At a very small moon, the autopilot holds the orbit with the gas jets, and the map shows a white circle.
- Jets of cold gas start and stop each rotation in space, in manual flight and under the autopilot.
- Change the time speed with the `.` key (faster) and the `,` key (slower). The keys 1 to 7 select a speed directly.

When the player releases the keys, the ship coasts and gravity acts on it. If the ship moves toward a surface, the autopilot stops it before a crash (see topic 15).

A green AUTOPILOT sign in a corner of the screen is on when the autopilot controls the ship, and when it takes control to prevent a crash.

## 13. Time speed

Real time by default, with multipliers of 10, 30, 100, 300, 1,000, and 3,000. Each change is gradual.

The ship without the booster can accelerate at 1 g or more. A special button starts fast travel at a percentage of the speed of light, with a gradual start and a gradual stop.

- Fast travel uses 10% of the speed of light. At this speed, relativity effects are almost invisible, so the game does not draw them. To cross Pluto's orbit takes 4.6 days, or about 2.2 minutes at 3,000x.
- **Proposed:** the gradual start and stop take a few seconds of play time. This is fiction: at 1 g, the real acceleration takes about 35 days.
- **Proposed:** fast travel is for planets only. At 10% of the speed of light, the Moon is 13 seconds away, so Moon trips use normal acceleration.
- The game limits the time speed when events would pass too quickly: 100x in a launch, 10x just before the stage separation, one orbit in at least 10 seconds of play, slower before an arrival, and gradually down to 1x in a landing. The screen shows the reason for the limit.
- A few seconds before a key moment, the time speed returns to 1x. The key moments are the stage separation, the arrival in an orbit of the Earth, and the arrival at a target. The player can then increase it again.
- After a landing, the time speed returns to 1x.

## 14. Arrival

The captain walks and explores the ground around the launchpad. The ground has no end in any direction. On the Earth, only the sea stops the captain. The mark of the ship shows the way back, and the player can board the ship from each place. There are no buildings to visit. Vehicles can come later.

- **Proposed:** a "return to ship" button.

## 15. Mistakes

No crash and no empty tank. In a condition that would cause a crash, the ship stops and a crash indicator comes on. A hard mode can come later.

## 16. Cameras and cockpit

- Third-person view of the ship or the captain.
- Wide special views for launch and landing.
- In space, the player can turn the outside camera around the ship in all directions without limits, in all flight modes.
- The orbit map shows the time of one orbit when the orbit is stable.
- In manual flight, the camera does not turn automatically. The player can turn it in all directions without limits. The direction that the player selects stays, also in a new orbit. When a trip starts, the camera turns gradually to the target, until the player turns it.
- First-person views: inside the suit helmet, and inside the cockpit. Target selection is in the cockpit.

The interface looks like real flight software and uses correct technical terms. It is not cute or simplified for children.

Indicators: pressure, temperature, speed, atmosphere, and alerts.

Also: distance to target, arrival time, time multiplier, altitude, local gravity, booster fuel, and the time that a radio message needs to reach Earth.

## 17. Visual style

Photorealistic planets, spacecraft, and environments. People are simplified, at about the detail level of Kerbal Space Program, but with human looks and proportions. A Pixar-like style for the full game is dropped for now.

## 18. Sound

No voices. Music is optional. In third-person view, space is silent. Inside the ship there is always sound. In an atmosphere, sound changes approximately with the type of atmosphere.

## 19. Learning

No lessons or narrator now. English only.

## 20. Open source and assets

Code: MIT. Original models: Creative Commons with attribution (CC BY 4.0). Third-party assets must permit commercial use, because the project can have sponsors. The repository keeps a list of sources and credits.

- Solar System Scope textures: CC BY 4.0, commercial use permitted. They cover the Sun, the eight planets, and the Moon. They do not cover Pluto or the other moons.
- Pluto and the other moons need other sources, such as NASA and USGS maps. Check the terms of each file.

## 21. First version

1. Internal test: Earth and the Moon.
2. First version: add the Sun and Mars.
3. Later: the other planets, Pluto, and the moons.

## 22. Inspiration

- SpaceEngine: the primary visual reference.
- Kerbal Space Program: good look, but not its alien-like characters.
- NASA's Eyes on the Solar System: very good.
- SpaceX ISS docking simulator: good reference for a realistic cockpit interface.
- If the Moon Were Only 1 Pixel: good concept, but the style is too simple.
- Not references for style: Outer Wilds, and Toca Boca (too childish).

## 23. Technology

- TypeScript, Three.js, and Vite. The game is a static website.
- WebGPU for graphics, with WebGL 2 for older browsers.
- 64-bit positions for real scale. The game draws everything relative to the camera, so that objects do not shake at large distances.
- Models come from scripts in the repository and use the glTF format. Engine sounds are generated. Footsteps are recordings.
- Git tracks the project. The branch is `main`.

## 24. Build plan for the Earth and Moon test

1. Space: the Sun, Earth, the Moon, and stars at real scale, with a camera and time multipliers.
2. Ship and flight: the ship model, orbits, autopilot, manual flight, and fast travel.
3. Cockpit: indicators, target markers, and target selection.
4. Launch: the pad, the booster, the timeline, and the stage separation.
5. Moon landing: landing sequence, walking, and helmet view.
6. Crew: selection screen, cinematic, and sound.

## 25. Quad

An electric quad stands near the ship on the Moon, Mercury, Venus, and Mars. The captain walks to it and gets on. It makes long distances easy. There is no limit to the distance from the ship. Boots and wheels leave marks and throw dust on all four: in the thin air of Mars the dust hangs and drifts, and on the hard rock of Venus the marks are weak and the puffs are short.

- The design is original and made for airless ground: wheels of woven wire, large dust fenders, a battery, headlights, and an antenna. It has no logos.
- The gravity is real. The quad brakes slowly, slides in fast turns, and flies far from the edge of a crater. It does not turn over, so that a small child can drive it.
- The wheels leave tracks and throw dust. Without air, the fine dust does not float: it flies in arcs and falls as fast as a stone. This is the same on the Moon and on Mercury.
- Large rocks stop the quad and the people. The wheels go over small rocks.
- The headlights become bright in a shadow and at night. After a drive, they stay on in the dark when the captain gets off.
- Craters, cliffs, and hills throw shadows in the sunlight. They are long when the Sun is low, and their edges are sharper far from the Sun. Under the clouds of Venus and the haze of Titan, the light has no direction, so there are none.
- The headlights throw shadows: of rocks, people, the ship, the base, hills, and crater rims. A shadow has a softer edge farther from the quad. The lamps on the helmets show no shadows, because a shadow is hidden behind its object for the person who holds the lamp.
- The temperature on the Moon follows the Sun: about 117 °C at noon, and about -170 °C at midnight. In the shadow of a hill, it falls to about -100 °C. In orbit, the ship becomes cold in the shadow of a planet or a moon.
- The night on the Moon is almost black. The lamps on the helmets go on automatically in the dark, and they show the ground where the person looks. The lights of the base stay visible from far away. Floodlights show the pad and the ship.
- The captain walks to the side of the quad, holds the handlebar, steps on the foot board, and brings the other leg over the seat. To get off, they do the same in the opposite direction.
- Controls: `R` or the X button gets on and off. The movement keys or the left stick drive and steer. Space or the A button brakes.

### Jetpack

The captain always wears a jetpack, on every body with a solid surface. It adapts to the air:

- **Wings:** they open only where the air can carry a person: on the Earth, Venus, and Titan. At speed, the wings carry the weight and the captain lies in the air. On Mars, the air is too thin, so the captain uses only the jets.
- **Controls:** one button starts it. Hold the jump button to go up. Release it, and the jetpack holds its height and stops. The land button goes down softly. A small child cannot crash: the jetpack climbs over hills and over the base, and it does not land on a roof or in the sea.
- **Speed:** at most 250 km/h. The thick air of Venus and Titan makes it slower. On a small moon, the limit is half the speed of an orbit, so that nobody leaves the moon.
- **Night:** a search light shows the ground in front. It becomes stronger with the height.
- The jets throw dust near the ground. They have no limit of fuel, as the ship.

## 26. Helmet view

The view from inside the helmet shows what a person in a suit sees. The data is light on the glass, and not boxes on top of the picture.

- The rim of the helmet is close to the eye, so it is soft. Sunlight falls on its inner side.
- The curved glass reflects the ground and the sky at its edges. The Sun makes glare, and fine scratches shine around it. When a hill, the ship, or the night hides the Sun, there is no glare.
- The glass shows the time outside, the temperature, the pressure, the atmosphere, the gravity, the signal delay, and the name and the flag. On the quad it also shows the speed. It shows only values that the game calculates.
- The data follows the round shape of the glass. The scales for the temperature and the gravity are arcs along the rim.
- An arrow on the glass shows the direction to an object out of view. For an object behind the person, the arrow points to the bottom.
- Marks on the glass show the Sun, the planets, the moons, and the ship. The cabin uses the same marks.
- Only the moons of the system where the ship is have marks, and the target. When moons are close together on the screen, only the most important mark shows.
- The glass is darker on a body with an atmosphere, so that the data is clear in front of a bright sky.

## 27. Saved astronauts and crews

The game saves each person that the player makes. These are the astronauts. There is no limit to their number. A crew is a named group of up to 20 astronauts.

- The left side of the screen shows all astronauts. The player opens an astronaut to change the name, the type, the country, and the appearance. The player can turn the camera around the astronaut and move it closer.
- While no crew is open, only one astronaut stands on the stage: the first one, or the one that the player opened last. The list marks this astronaut. With an open crew, the people of that crew are on the stage.
- The right side shows the crews. The player opens a crew, adds astronauts from the list, and selects the captain of that crew. A baby cannot be the captain.
- An astronaut can be in many crews, and can be the captain in one and not in another. A change to an astronaut is visible in all crews.
- A mission starts only from an open crew. The game shows the crew and asks before it starts.
- To delete an astronaut or a crew, the player presses the delete button two times.
- **Emblem:** a rocket with a curved trail, in one color. Each suit has it on the arm below the flag. It is black, and gold for the captain. In a crew list, the gold emblem shows the captain.
- The game saves each change immediately, in the browser of the player. The data does not go to a server, and another browser or device does not have it.

## 28. Photo mode

The camera button (`P`) stops the time. The player then moves the camera around the ship or the captain, and takes pictures of that moment. The button for the cabin view and the helmet view has an eye.

- **Camera:** a drag goes around the subject, the movement keys move the camera, `Q` and `E` roll it, and the wheel moves it closer. With `Shift`, a drag turns the camera at its place. In the cabin and in the helmet, the camera only turns.
- **Settings:** ISO, shutter, aperture, zoom, and focus from near to infinity. The picture changes immediately. A high ISO gives a brighter picture with grain. A small f-number gives a strong blur.
- **Focus on a point:** a click or a tap on an object makes that point sharp. It stays sharp when the camera moves, until the player moves the focus slider or presses Reset. A click on the sky sets the focus to infinity.
- **Labels:** the player can show all labels, no labels, or only some of them.
- **Pictures:** each photo saves two files. The first is exactly the picture on the screen, without the controls. The second has more pixels, smoother edges, and softer shadows, and takes some seconds.
