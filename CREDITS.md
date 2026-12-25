# Credits

Each third-party asset in this repository, with its source, author, and license. The MIT license in `LICENSE` is for the code of this project. It does not change the license of these assets.

| File | Source | Author | License |
|---|---|---|---|
| `public/textures/{8k,2k}_earth_day.jpg`, `_earth_night.jpg`, `_earth_clouds.jpg` | https://www.solarsystemscope.com/textures/ (resized and re-encoded) | Solar System Scope (INOVE) | CC BY 4.0 |
| `public/textures/{8k,2k}_earth_normal.jpg`, `_earth_water.jpg` | https://www.solarsystemscope.com/textures/ (converted from TIFF, resized) | Solar System Scope (INOVE) | CC BY 4.0 |
| `public/textures/{8k,2k}_moon.jpg`, `{8k,2k}_mars.jpg`, `{8k,2k}_mercury.jpg`, `{8k,2k}_venus.jpg` (cloud tops; the source and `8k_venus.jpg` are 4096 px wide), `{8k,2k}_jupiter.jpg`, `{8k,2k}_saturn.jpg`, `4k_saturn_ring.png`, `2k_uranus.jpg`, `2k_neptune.jpg`, `{8k,2k}_stars.jpg`, `2k_sun.jpg` | https://www.solarsystemscope.com/textures/ (resized and re-encoded) | Solar System Scope (INOVE) | CC BY 4.0 |
| `public/textures/{8k,2k}_moon_normal.jpg` | https://svs.gsfc.nasa.gov/4720/ CGI Moon Kit, `ldem_16_uint.tif` (LOLA heights, made into a normal map) | NASA's Scientific Visualization Studio (Ernie Wright), LRO/LOLA | NASA public domain |
| `public/textures/{4k,1k}_phobos.jpg` | https://astrogeology.usgs.gov/search/map/phobos_viking_global_mosaic_5m (gray mosaic, color set from the color indices (see below), resized) | USGS Astrogeology and DLR, from NASA Viking Orbiter images. Please cite the authors. | Public domain (USGS Astrogeology, access constraints "public domain") |
| `public/textures/{4k,1k}_deimos.jpg` | https://github.com/nasa/NASA-3D-Resources/tree/master/Images%20and%20Textures/Mars%20-%20Deimos (gray map; the unmapped north-west, about 17 %, is invented; two steps in brightness removed; large brightness variation reduced; color set from the color indices (see below), resized) | NASA (NASA 3D Resources) | NASA, "free and without copyright", see https://github.com/nasa/NASA-3D-Resources and https://www.nasa.gov/nasa-brand-center/images-and-media/ |
| `public/textures/{4k,1k}_io.jpg` | https://astrogeology.usgs.gov/search/map/io_galileo_ssi_voyager_color_merged_global_mosaic_1km (color moved to the color indices, resized; the source color uses near infrared light) | USGS Astrogeology, from NASA Galileo and Voyager images | Public domain (USGS Astrogeology, access constraints "public domain") |
| `public/textures/{4k,1k}_europa.jpg` | https://astrogeology.usgs.gov/search/map/europa_voyager_galileo_ssi_global_mosaic_500m (gray mosaic; areas near the poles, about 6 %, are invented; the redder color of the dark terrain is invented; color set from the color indices (see below), resized) | USGS Astrogeology, from NASA Galileo and Voyager images | Public domain (USGS Astrogeology, access constraints "public domain") |
| `public/textures/{4k,1k}_ganymede.jpg` | https://astrogeology.usgs.gov/search/map/ganymede_voyager_galileo_ssi_color_global_mosaic_1_4km (areas near the poles, about 4 %, are invented; color moved to the color indices, resized) | USGS Astrogeology, from NASA Galileo and Voyager images | Public domain (USGS Astrogeology, access constraints "public domain") |
| `public/textures/{4k,1k}_callisto.jpg` | https://astrogeology.usgs.gov/search/map/callisto_galileo_voyager_global_mosaic_1km (gray mosaic; areas near the south pole, about 4 %, are invented; color set from the color indices (see below), resized) | USGS Astrogeology, from NASA Galileo and Voyager images | Public domain (USGS Astrogeology, access constraints "public domain") |
| `public/flags/*.svg` | https://github.com/lipis/flag-icons (`flags/4x3`) | Panayiotis Lipiridis and contributors | MIT, see `public/flags/LICENSE.txt` |
| `public/sounds/countdown.mp3`, `liftoff.mp3` | https://images.nasa.gov/details/KSC-19690716-MH-NAS01-0001-Apollo_11_Launch_President_Johnson_Jack_King_Narration_Press_Site-B_1372 (Apollo 11 launch, 16 July 1969; cut and filtered). NASA does not endorse this project. | NASA Kennedy Space Center (voice: Jack King) | NASA public domain, see https://www.nasa.gov/nasa-brand-center/images-and-media/ |
| `public/sounds/step-*.wav` (heavier part and boots) | https://freesound.org/people/swuing/sounds/38873/ and https://freesound.org/people/swuing/sounds/38874/, cut by congusbongus in https://opengameart.org/content/footsteps-on-different-surfaces (mixed and filtered) | swuing | CC BY 4.0 (the pack states CC BY 3.0) |
| `public/sounds/step-metal-*.wav` (metal) | https://freesound.org/people/Eelke/sounds/462598/, from the same pack (mixed and filtered) | Eelke | CC BY 4.0 (the pack states CC BY 3.0) |
| `public/sounds/step-regolith-*.wav` (gravel) | https://freesound.org/people/Ali_6868/packs/21608/, from the same pack (mixed and filtered) | Ali_6868 | CC0 |
| `public/sounds/step-grass-*.wav` (grass) | https://opengameart.org/content/fantozzis-footsteps-grasssand-stone (mixed and filtered) | Fantozzi | CC0 |

## Maps of the moons and Pluto

`scripts/moon-textures.mjs` makes these maps from the sources above. Each map is equirectangular with north at the top, east longitude to the right, and longitude 0° at the center (the frame of `directionFromLatLon`).

The invented areas are not data. The script continues the tones from the edge of the data, and it adds fine detail from other areas of the same map, turned on the sphere.

The mean color of a map comes from the B−V and V−R color indices of the body, relative to the Sun (B−V 0.65, V−R 0.52, Johnson system). The source is table IV (data of Harris 1961) in https://ntrs.nasa.gov/citations/19740014371 (NASA X-922-74-112). The table has no values for some bodies or indices. These are estimates: Phobos, Deimos, Mimas, Miranda, Ariel, Umbriel, Charon, and V−R of Enceladus, Tethys and Iapetus. The color of the Titan surface is also an estimate. Pluto keeps the mean color of its source.

Titan seen from space is an orange haze, and these files show the surface below it. The indices of the haze (B−V 1.29, V−R 0.84, same table) and its albedo of 0.22 give the linear color (0.47, 0.35, 0.19) with the brightness rule below.

The mean brightness of a map is compressed, as in the Moon map: `min(0.3 × (albedo / 0.12)^0.3, 0.45)` in linear light, with the geometric albedo of the body.
