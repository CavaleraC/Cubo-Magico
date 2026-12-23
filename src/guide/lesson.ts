import type { Face } from '../cube/geometry'
import type { Move } from '../cube/moves'

/** Como resolver: o caminho mais curto que o solver acha, ou o método de iniciante. */
export type Method = 'curto' | 'camadas'

export const STAGES = [
  'preparar a cruz', 'finalizar a cruz', 'primeira camada', 'segunda camada',
  'cruz amarela', 'face amarela', 'finalizar as quinas', 'finalizar os meios',
] as const

/** Uma lição: um objetivo pequeno, como encaixar uma peça. */
export interface Lesson {
  /** Posição em STAGES. */
  readonly stage: number
  readonly text: string
}

/** Um giro que sabe a que lição pertence. Sem lição, é um giro comum. */
export interface GuidedMove extends Move {
  readonly lesson?: Lesson
  /** Faz parte de uma sequência para decorar. */
  readonly formula?: boolean
  /** Centros que precisam estar em cima e na frente na hora do giro. */
  readonly grip?: { readonly up: Face; readonly front?: Face }
}
