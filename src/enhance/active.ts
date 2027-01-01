import { gcdrnet } from './models/gcdrnet'
import { scunet } from './models/scunet'
import type { EnhanceModel } from './model'

/** What a model is used for: the AI filter, or taking the grain out of a page. */
export type Job = 'ai' | 'smooth'

/** The model behind each job. `gpu` says whether the browser can run models on the graphics chip. */
export const models: Record<Job, (gpu: boolean) => EnhanceModel> = {
  ai: () => gcdrnet,
  smooth: scunet,
}
