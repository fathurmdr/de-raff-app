import { expect, test, vi } from 'vitest'
import { bestStep, fitPicture } from '../src/pdf/fit'

const sized = (size: number) => ({ size })

test('takes the best step that stays under the limit, in few tries', async () => {
  const steps = [90, 80, 70, 60, 50, 40, 30, 20, 10]
  for (const limit of [10, 35, 60, 95]) {
    const make = vi.fn(async (s: number) => sized(s))
    const { made, fits, step } = await bestStep(steps, make, limit)
    expect(fits).toBe(true)
    expect(made.size).toBe(steps.find((s) => s <= limit))
    expect(steps[step]).toBe(made.size)
    expect(make.mock.calls.length).toBeLessThanOrEqual(4)
  }
})

test('gives the smallest step when none fits', async () => {
  expect(await bestStep([90, 50, 10], async (s) => sized(s), 5)).toEqual({ made: sized(10), step: 2, fits: false })
})

/** A camera photo, more or less. */
const jpeg = async (scale: number, quality: number) => ({ size: Math.round(4e6 * scale ** 1.8 * quality ** 2), scale, quality })

test('a picture keeps its pixels while lower quality is enough', async () => {
  const { made, fits } = await fitPicture(jpeg, 2_000_000, { lossy: true, least: 0.1 })
  expect(fits).toBe(true)
  expect(made.scale).toBe(1)
  expect(made.size).toBeLessThanOrEqual(2_000_000)
  expect(made.size).toBeGreaterThan(1_800_000)
})

test('a picture gets fewer pixels for a small limit, and comes close to it', async () => {
  const { made, fits } = await fitPicture(jpeg, 200_000, { lossy: true, least: 0.1 })
  expect(fits).toBe(true)
  expect(made.quality).toBeGreaterThanOrEqual(0.6)
  expect(made.size).toBeLessThanOrEqual(200_000)
  expect(made.size).toBeGreaterThan(150_000)
})

test('a picture says so when the limit is out of reach', async () => {
  const { made, fits } = await fitPicture(jpeg, 1000, { lossy: true, least: 0.2 })
  expect(fits).toBe(false)
  expect(made.scale).toBe(0.2)
})

test('without quality to give up, only the pixels go down', async () => {
  const png = async (scale: number) => ({ size: 8e6 * scale ** 2 })
  const { made, fits } = await fitPicture(png, 500_000, { lossy: false, least: 0.05 })
  expect(fits).toBe(true)
  expect(made.size).toBeGreaterThan(400_000)
})
