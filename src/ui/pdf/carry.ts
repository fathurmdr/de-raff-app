/** A result on its way from one tool to the next. Only in memory, gone after a reload. */
export interface Carried {
  name: string
  file: Blob
}

let carried: Carried | null = null

export const handOver = {
  give(file: Carried) {
    carried = file
  },
  peek: () => carried,
  /** The next tool gets it once. */
  take() {
    const file = carried
    carried = null
    return file
  },
  clear() {
    carried = null
  },
}
