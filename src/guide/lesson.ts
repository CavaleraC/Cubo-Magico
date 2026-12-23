import type { Face } from '../cube/geometry'
import type { Move } from '../cube/moves'
import type { Mark } from './focus'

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

/** A lição em momentos: encontrar a peça ou o desenho, posicionar o cubo e fazer a fórmula. */
export interface Visual {
  /** O que a lição consegue. Ex.: "Encaixe a quina branca, vermelha e verde". */
  readonly goal: string
  /** O que procurar no cubo. */
  readonly find: string
  /** O que se vê lá. Sem isto, a tela diz onde a peça está. */
  readonly seen?: string
  readonly place: string
  /** O que a fórmula faz. Sem fórmula, a lição acaba ao posicionar. */
  readonly formula?: string
  readonly marks: readonly Mark[]
  /** O lugar para onde a peça vai. */
  readonly slot?: string
}

/** Uma lição: um objetivo pequeno, como encaixar uma peça. */
export interface Lesson {
  /** Posição nas etapas do método. */
  readonly stage: number
  readonly text: string
  readonly visual?: Visual
}

/** Uma lição em momentos; o texto corrido junta o que eles dizem. */
export const visualLesson = (stage: number, visual: Visual): Lesson =>
  ({ stage, visual, text: [visual.seen, visual.place, visual.formula].filter(Boolean).join(' ') })

/** Um giro que sabe a que lição pertence. Sem lição, é um giro comum. */
export interface GuidedMove extends Move {
  readonly lesson?: Lesson
  /** Faz parte de uma sequência para decorar. */
  readonly formula?: boolean
  /** Centros que precisam estar em cima e na frente na hora do giro. Os giros que levam os centros sempre trazem os dois. */
  readonly grip?: { readonly up: Face; readonly front?: Face }
}
