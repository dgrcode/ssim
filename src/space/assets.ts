import { NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture, TextureLoader } from 'three';
import type { Quality } from '../core/types';

export interface Textures {
  earthDay: Texture;
  earthNight: Texture;
  earthClouds: Texture;
  earthNormal: Texture;
  earthWater: Texture;
  moon: Texture;
  moonNormal: Texture;
  stars: Texture;
  sun: Texture;
}

export async function loadTextures(quality: Quality, anisotropy: number, report?: (part: number) => void): Promise<Textures> {
  const size = quality === 'high' ? '8k' : '2k';
  const loader = new TextureLoader().setPath(`${import.meta.env.BASE_URL}textures/`);
  let loaded = 0;
  const load = async (file: string, color: boolean) => {
    const texture = await loader.loadAsync(file);
    report?.(++loaded / 9);
    texture.colorSpace = color ? SRGBColorSpace : NoColorSpace;
    texture.wrapS = RepeatWrapping;
    texture.anisotropy = anisotropy;
    return texture;
  };
  const [earthDay, earthNight, earthClouds, earthNormal, earthWater, moon, moonNormal, stars, sun] = await Promise.all([
    load(`${size}_earth_day.jpg`, true),
    load(`${size}_earth_night.jpg`, true),
    load(`${size}_earth_clouds.jpg`, false),
    load(`${size}_earth_normal.jpg`, false),
    load(`${size}_earth_water.jpg`, false),
    load(`${size}_moon.jpg`, true),
    load(`${size}_moon_normal.jpg`, false),
    load(`${size}_stars.jpg`, true),
    load('2k_sun.jpg', true),
  ]);
  return { earthDay, earthNight, earthClouds, earthNormal, earthWater, moon, moonNormal, stars, sun };
}
