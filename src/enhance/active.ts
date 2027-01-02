import { gcdrnet } from './models/gcdrnet'
import type { EnhanceModel } from './model'

/** The model behind the AI filter. */
export const activeModel: EnhanceModel = gcdrnet
