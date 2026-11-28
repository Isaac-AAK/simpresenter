import type { StageBlock, StageBlockType } from './types'

type Box = Omit<StageBlock, 'id'>

const make = (boxes: Box[]): StageBlock[] => boxes.map((b, i) => ({ ...b, id: `${b.type}-${i}` }))

export const STAGE_BLOCK_NAMES: Record<StageBlockType, string> = {
  clock: 'Clock',
  timer: 'Timer',
  current: 'Current slide',
  next: 'Next slide',
  message: 'Stage message',
  title: 'Item title',
  status: 'Black / cleared warning',
  videoTime: 'Video time left',
  notes: 'Speaker notes'
}

export const STAGE_PRESETS: { id: string; name: string; blocks: StageBlock[] }[] = [
  {
    id: 'speaker',
    name: 'Speaker (big timer)',
    blocks: make([
      { type: 'clock', x: 0.02, y: 0.02, w: 0.3, h: 0.15 },
      { type: 'title', x: 0.34, y: 0.03, w: 0.3, h: 0.06 },
      { type: 'status', x: 0.34, y: 0.1, w: 0.3, h: 0.07 },
      { type: 'timer', x: 0.64, y: 0.01, w: 0.34, h: 0.24 },
      { type: 'message', x: 0.02, y: 0.26, w: 0.96, h: 0.1 },
      { type: 'current', x: 0.02, y: 0.38, w: 0.96, h: 0.36 },
      { type: 'next', x: 0.02, y: 0.76, w: 0.96, h: 0.22 }
    ])
  },
  {
    id: 'worship',
    name: 'Worship (lyrics)',
    blocks: make([
      { type: 'clock', x: 0.02, y: 0.02, w: 0.22, h: 0.1 },
      { type: 'title', x: 0.26, y: 0.03, w: 0.48, h: 0.07 },
      { type: 'status', x: 0.76, y: 0.03, w: 0.22, h: 0.07 },
      { type: 'message', x: 0.02, y: 0.13, w: 0.96, h: 0.08 },
      { type: 'current', x: 0.02, y: 0.23, w: 0.96, h: 0.46 },
      { type: 'next', x: 0.02, y: 0.71, w: 0.96, h: 0.27 }
    ])
  },
  {
    id: 'presenter',
    name: 'Presenter (slides + notes)',
    blocks: make([
      { type: 'clock', x: 0.02, y: 0.02, w: 0.22, h: 0.1 },
      { type: 'title', x: 0.26, y: 0.03, w: 0.42, h: 0.07 },
      { type: 'timer', x: 0.7, y: 0.01, w: 0.28, h: 0.14 },
      { type: 'message', x: 0.02, y: 0.13, w: 0.96, h: 0.08 },
      { type: 'current', x: 0.02, y: 0.23, w: 0.58, h: 0.46 },
      { type: 'next', x: 0.62, y: 0.23, w: 0.36, h: 0.3 },
      { type: 'status', x: 0.62, y: 0.56, w: 0.36, h: 0.08 },
      { type: 'notes', x: 0.02, y: 0.71, w: 0.96, h: 0.27 }
    ])
  },
  {
    id: 'timer',
    name: 'Timer only',
    blocks: make([
      { type: 'clock', x: 0.02, y: 0.03, w: 0.35, h: 0.14 },
      { type: 'message', x: 0.02, y: 0.78, w: 0.96, h: 0.19 },
      { type: 'timer', x: 0.02, y: 0.2, w: 0.96, h: 0.56 }
    ])
  },
  {
    id: 'video',
    name: 'Video countdown',
    blocks: make([
      { type: 'clock', x: 0.02, y: 0.02, w: 0.3, h: 0.14 },
      { type: 'timer', x: 0.64, y: 0.01, w: 0.34, h: 0.2 },
      { type: 'videoTime', x: 0.02, y: 0.22, w: 0.96, h: 0.48 },
      { type: 'message', x: 0.02, y: 0.74, w: 0.96, h: 0.22 }
    ])
  }
]

export const DEFAULT_STAGE_LAYOUT = STAGE_PRESETS[0].blocks
