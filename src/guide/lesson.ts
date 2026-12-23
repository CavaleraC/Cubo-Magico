import type { Face } from '../cube/geometry'
import type { Move } from '../cube/moves'

/** Como resolver: o caminho curto que o computador acha, ou um dos métodos que as pessoas usam. */
export const METHODS = ['curto', 'camadas', 'cfop'] as const
export type Method = (typeof METHODS)[number]

/** As etapas de cada método. O caminho curto não tem. */
export const STAGES: Readonly<Record<Method, readonly string[]>> = {
  curto: [],
  camadas: [
    'preparar a cruz', 'finalizar a cruz', 'primeira camada', 'segunda camada',
    'cruz amarela', 'face amarela', 'finalizar as quinas', 'finalizar os meios',
  ],
  cfop: ['cruz branca', 'pares, F2L', 'face amarela, OLL', 'última camada, PLL'],
}

/** Uma lição: um objetivo pequeno, como encaixar uma peça. */
export interface Lesson {
  /** Posição nas etapas do método. */
  readonly stage: number
  readonly text: string
}

/** Um giro que sabe a que lição pertence. Sem lição, é um giro comum. */
export interface GuidedMove extends Move {
  readonly lesson?: Lesson
  /** Faz parte de uma sequência para decorar. */
  readonly formula?: boolean
  /** Centros que precisam estar em cima e na frente na hora do giro. Os giros que levam os centros sempre trazem os dois. */
  readonly grip?: { readonly up: Face; readonly front?: Face }
}
