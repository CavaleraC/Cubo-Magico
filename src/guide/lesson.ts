import type { Face } from '../cube/geometry'
import type { Move } from '../cube/moves'
import { pieceKey, type Mark } from './focus'

/** Como resolver: o caminho curto que o computador acha, ou um dos métodos que as pessoas usam. */
export const METHODS = ['curto', 'camadas', 'cfop'] as const
export type Method = (typeof METHODS)[number]

/** Uma etapa do método, com o que a abertura dela conta. */
export interface Stage {
  readonly name: string
  /** O que muda no cubo até o fim da etapa. */
  readonly goal: string
  /** Por que o método faz assim. */
  readonly why: string
  /** Dito ao terminar. */
  readonly done: string
  /** As peças de que a etapa cuida. */
  readonly marks: readonly Mark[]
}

const SIDES = ['F', 'R', 'B', 'L'] as const
/** Nas letras do estado, 'U' é o branco e 'D' é o amarelo. */
const edges = (color: string): Mark[] => SIDES.map((s) => ({ piece: pieceKey([color, s]) }))
const corners = (color: string): Mark[] => SIDES.map((s, i) => ({ piece: pieceKey([color, s, SIDES[(i + 1) % 4]!]) }))
const middles: readonly Mark[] = SIDES.map((s, i) => ({ piece: pieceKey([s, SIDES[(i + 1) % 4]!]) }))

/** As etapas de cada método. O caminho curto não tem. */
export const STAGES: Readonly<Record<Method, readonly Stage[]>> = {
  curto: [],
  camadas: [
    {
      name: 'cruz branca', done: 'A cruz branca está pronta.', marks: edges('U'),
      goal: 'Com o branco em cima, vamos montar a cruz na face branca: os quatro meios brancos em volta do centro branco.',
      why: 'Um meio só está no lugar quando as duas cores dele combinam com os centros. Por isso cada um vai para o lado da cor dele, e não para qualquer ponta da cruz.',
    },
    {
      name: 'primeira camada', done: 'A primeira camada está pronta.', marks: corners('U'),
      goal: 'Agora o branco fica embaixo. As quatro quinas brancas vão descer e completar essa camada.',
      why: 'A fórmula abre espaço, encaixa a quina e devolve o que tirou do lugar. A cruz se desmancha no meio do caminho e volta no fim.',
    },
    {
      name: 'segunda camada', done: 'Duas camadas estão prontas.', marks: middles,
      goal: 'Quatro meios sem amarelo vão completar a camada do meio.',
      why: 'Os meios com amarelo são da última camada e ficam para depois. A fórmula junta o meio com uma quina branca e encaixa os dois de uma vez.',
    },
    {
      name: 'cruz amarela', done: 'A cruz amarela está pronta.', marks: edges('D'),
      goal: 'Os quatro meios de cima vão ficar com o amarelo para cima. As quinas ainda não importam.',
      why: 'Uma só fórmula leva do ponto ao L, do L à linha e da linha à cruz. O desenho diz quantas vezes ela ainda é necessária.',
    },
    {
      name: 'face amarela', done: 'A face amarela está pronta.', marks: corners('D'),
      goal: 'As quinas de cima também vão ficar com o amarelo para cima.',
      why: 'A fórmula vira três quinas e deixa uma parada. Por isso ela pode precisar ser repetida, com o cubo em outra posição.',
    },
    {
      name: 'finalizar as quinas', done: 'As quinas estão no lugar.', marks: corners('D'),
      goal: 'A face amarela está certa, mas falta combinar os lados. Começamos pelas quinas.',
      why: 'Duas quinas da mesma cor no mesmo lado já estão na ordem entre si. Esse par mostra por onde segurar o cubo.',
    },
    {
      name: 'finalizar os meios', done: 'O cubo está pronto.', marks: edges('D'),
      goal: 'Só faltam os meios de cima. Eles trocam de lugar entre si, e o cubo fica pronto.',
      why: 'A fórmula troca três meios e deixa um parado. Por isso a face que já está pronta fica para trás.',
    },
  ],
  cfop: [
    {
      name: 'cruz branca', done: 'A cruz branca está pronta.', marks: edges('U'),
      goal: 'Os quatro meios brancos vão direto para baixo, cada um do lado da cor dele.',
      why: 'Com a cruz já embaixo, não é preciso virar o cubo de cabeça para baixo depois. Com treino, dá para planejar todos os giros antes de começar.',
    },
    {
      name: 'pares, F2L', done: 'Duas camadas estão prontas.', marks: [...corners('U'), ...middles],
      goal: 'Cada quina branca vai entrar junto com o meio que fica acima dela. São quatro pares.',
      why: 'No método de camadas, a quina e o meio entram separados. Aqui uma fórmula curta encaixa os dois de uma vez.',
    },
    {
      name: 'face amarela, OLL', done: 'A face amarela está pronta.', marks: [...edges('D'), ...corners('D')],
      goal: 'Uma só fórmula vai deixar a face de cima toda amarela.',
      why: 'São 57 desenhos possíveis, cada um com a sua fórmula. O que se treina é reconhecer o desenho.',
    },
    {
      name: 'última camada, PLL', done: 'O cubo está pronto.', marks: [...edges('D'), ...corners('D')],
      goal: 'Uma só fórmula vai levar as peças de cima para o lugar, e o cubo fica pronto.',
      why: 'São 21 casos. As cores dos lados mostram quais peças já combinam entre si e quais precisam trocar.',
    },
  ],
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
  /** Os lugares para onde as peças vão. */
  readonly slots?: readonly string[]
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
  /** A fórmula como está no tutorial, e que giro dela é este. A letra do giro muda se o cubo for virado no meio. */
  readonly written?: { readonly formula: string; readonly at: number }
  /** Virada que não é da fórmula: vem no meio dela só para a câmera ver o giro seguinte. */
  readonly aside?: boolean
  /** Centros que precisam estar em cima e na frente na hora do giro. Os giros que levam os centros sempre trazem os dois. */
  readonly grip?: { readonly up: Face; readonly front?: Face }
}
