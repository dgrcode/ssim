import { DataTexture, FloatType, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, NearestFilter, RedFormat, RepeatWrapping, type PixelFormat } from 'three';

/** A smooth texture of half floats. */
export function halfTexture(data: Uint16Array<ArrayBuffer>, size: number, format: PixelFormat, repeat = false) {
  const map = new DataTexture(data, size, size, format, HalfFloatType);
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  if (repeat) map.wrapS = map.wrapT = RepeatWrapping;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}

/** A height map in m. The shader reads single texels. */
export function heightTexture(heights: Float32Array<ArrayBuffer>, size: number) {
  const map = new DataTexture(heights, size, size, RedFormat, FloatType);
  map.minFilter = map.magFilter = NearestFilter;
  map.needsUpdate = true;
  return map;
}
