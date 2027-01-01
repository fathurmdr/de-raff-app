/** Finding the best quality that stays under a size. Takes the encoder, so it can be tested without a browser. */

export interface Fitted<T> {
  made: T
  /** Whether it is under the limit. If not, it is the smallest one that was worth making. */
  fits: boolean
}

/** `steps` go from best to smallest. Tries about log2 of them. */
export async function bestStep<S, T extends { size: number }>(
  steps: readonly S[],
  make: (step: S) => Promise<T>,
  limit: number,
): Promise<Fitted<T> & { step: number }> {
  let low = 0
  let high = steps.length - 1
  let best: { made: T; step: number } | undefined
  let smallest: T | undefined
  while (low <= high) {
    const step = (low + high) >> 1
    const made = await make(steps[step])
    if (made.size <= limit) {
      best = { made, step }
      high = step - 1
    } else {
      if (step === steps.length - 1) smallest = made
      low = step + 1
    }
  }
  if (best) return { ...best, fits: true }
  return { made: smallest!, step: steps.length - 1, fits: false }
}

export const TOP_QUALITY = 0.92
/** Below this, fewer pixels look better than more blocks. */
const LOW_QUALITY = 0.6
const LAST_QUALITY = 0.4

/** One picture. Gives up quality first, then pixels, down to `least` of the original width. */
export async function fitPicture<T extends { size: number }>(
  encode: (scale: number, quality: number) => Promise<T>,
  limit: number,
  { lossy, least }: { lossy: boolean; least: number },
): Promise<Fitted<T>> {
  let made = await encode(1, TOP_QUALITY)
  if (made.size <= limit) return { made, fits: true }
  let scale = 1
  if (lossy) made = await encode(1, LOW_QUALITY)
  while (made.size > limit && scale > least) {
    // The size follows the number of pixels, roughly.
    scale = Math.max(least, scale * Math.min(0.95, Math.sqrt(limit / made.size) * 0.98))
    made = await encode(scale, LOW_QUALITY)
  }
  if (made.size > limit) {
    if (lossy) made = await encode(scale, LAST_QUALITY)
    return { made, fits: made.size <= limit }
  }
  if (!lossy) return { made, fits: true }
  let low = LOW_QUALITY
  let high = TOP_QUALITY
  for (let i = 0; i < 4; i++) {
    const quality = (low + high) / 2
    const next = await encode(scale, quality)
    if (next.size <= limit) {
      made = next
      low = quality
    } else high = quality
  }
  return { made, fits: true }
}
