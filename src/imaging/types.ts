/** Raw RGBA pixels. Same shape as ImageData, but usable outside the browser (tests). */
export interface Raster {
  width: number
  height: number
  data: Uint8ClampedArray<ArrayBuffer>
}

export interface Point {
  x: number
  y: number
}

/** Corners in order: top left, top right, bottom right, bottom left. */
export type Quad = [Point, Point, Point, Point]

export type Rotation = 0 | 90 | 180 | 270

export function createRaster(width: number, height: number): Raster {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) }
}

export const FULL_QUAD: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
]
