import { CORNER_STICKERS, EDGE_STICKERS } from '../cube/cubies'
import { centerIndex, faceOfIndex, type Face } from '../cube/geometry'
import { applyMove, applyMoves, parseMoves, type MoveBase, type Turns } from '../cube/moves'
import { isSolved } from '../cube/state'
import { DEFAULT_COLOR_NAMES } from '../cube/validate'
import type { GuidedMove, Lesson } from '../guide/lesson'

/*
 * Método de camadas para iniciantes, com as etapas, as fórmulas e as posições do
 * tutorial "Fórmulas Básicas" do CuboVelocidade, de Renan Cerpe:
 * https://cubovelocidade.com.br/tutorial/formulas-metodo-basico-resolver-montar-cubo-magico-3x3x3/
 *
 * O amarelo fica sempre em cima e o branco
 * embaixo, então basta virar o cubo para os lados. As letras do estado são
 * cores: 'U' é branco e 'D' é amarelo, onde quer que estejam.
 */
const WHITE = 'U'
const YELLOW = 'D'
/** Faces laterais, na ordem em que passam pela frente com o giro y. */
const SIDES = ['F', 'R', 'B', 'L'] as const
const side = (i: number) => SIDES[((i % 4) + 4) % 4]!

/** Adesivos de uma peça, na ordem das faces pedidas. */
function pieceAt(faces: readonly Face[]): number[] {
  const all: readonly (readonly number[])[] = faces.length === 2 ? EDGE_STICKERS : CORNER_STICKERS
  const piece = all.find((stickers) => faces.every((f) => stickers.some((i) => faceOfIndex(i) === f)))!
  return faces.map((f) => piece.find((i) => faceOfIndex(i) === f)!)
}
const TOP_EDGES = SIDES.map((s) => pieceAt(['U', s]))
const TOP_CORNERS = SIDES.map((s, i) => pieceAt(['U', s, side(i + 1)]))
const BOTTOM_CORNERS = SIDES.map((s, i) => pieceAt(['D', s, side(i + 1)]))
const BOTTOM_EDGES = SIDES.map((s) => pieceAt(['D', s]))
const MIDDLE_EDGES = SIDES.map((s, i) => pieceAt([s, side(i + 1)]))

const FORMULAS = {
  cornerRight: "R U R'",
  cornerLeft: "L' U' L",
  cornerTop: "R U2 R' U' R U R'",
  middleRight: "U R U' R' U' F' U F",
  middleLeft: "U' L' U L U F U' F'",
  yellowCross: "F R U R' U' F'",
  yellowFace: "R U R' U R U2 R'",
  corners: "R B' R F2 R' B R F2 R2",
  edgesClockwise: "F2 U L R' F2 L' R U F2",
  edgesCounter: "F2 U' L R' F2 L' R U' F2",
} as const

/**
 * Como segurar o cubo em cada caso da face amarela, pelo lado para onde olha o
 * amarelo das quatro quinas de cima: frente-direita, trás-direita, trás-esquerda
 * e frente-esquerda. Toda situação possível é um destes casos, visto de algum lado.
 */
const YELLOW_FACE: Readonly<Record<string, string>> = {
  URUF: 'Faltam duas quinas, em diagonal. Segure com o amarelo de uma virado para você, à esquerda, e o da outra para a direita, atrás.',
  UUBF: 'Faltam duas quinas vizinhas, com o amarelo em lados opostos. Segure com elas à esquerda: um amarelo para você e o outro para trás.',
  FUUF: 'Faltam duas quinas vizinhas, com o amarelo do mesmo lado. Segure com os dois amarelos virados para você.',
  RRLL: 'Faltam as quatro quinas, com os amarelos em pares opostos. Segure com dois virados para a direita e dois para a esquerda.',
  FBLL: 'Faltam as quatro quinas, e só um lado tem dois amarelos. Segure com esses dois virados para a esquerda.',
  RBLU: 'Só uma quina está certa: o desenho amarelo parece um peixe, e ela é a cabeça. Segure com ela na frente, à esquerda.',
  FRBU: 'Só uma quina está certa: o desenho amarelo parece um peixe, e ela é a cabeça. Segure com ela na frente, à esquerda.',
}

/** O cubo na mão, com o amarelo em cima, e os giros feitos até aqui. */
class Hands {
  readonly turns: GuidedMove[] = []

  constructor(public state: string) {
    for (const way of ['', 'x', 'x2', "x'", 'z', "z'"]) {
      const held = applyMoves(state, parseMoves(way))
      if (held[centerIndex('U')] === YELLOW) { this.state = held; return }
    }
  }

  center(face: Face) {
    return this.state[centerIndex(face)] as Face
  }
  /** Cores de uma peça. */
  colors(stickers: readonly number[]) {
    return stickers.map((i) => this.state[i] as Face)
  }
  /** A peça combina com os centros de todas as faces em que está. */
  fits(stickers: readonly number[]) {
    return stickers.every((i) => this.state[i] === this.center(faceOfIndex(i)))
  }

  /** Vira o cubo até a face lateral `i` ficar na frente. A virada em si é planejada depois. */
  face(i: number) {
    const turns = ((i % 4) + 4) % 4
    if (turns > 0) this.state = applyMove(this.state, { base: 'y', turns: turns as Turns })
  }

  turn(base: Face, turns: number, lesson: Lesson, extra: Partial<GuidedMove> = {}) {
    const amount = ((turns % 4) + 4) % 4
    if (amount === 0) return
    const move = { base: this.center(base) as MoveBase, turns: amount as Turns }
    this.turns.push({ ...move, lesson, grip: { up: YELLOW }, ...extra })
    this.state = applyMove(this.state, { base, turns: amount as Turns })
  }
  /** Prepara a camada de cima já na posição da fórmula, e faz a fórmula. */
  formula(name: keyof typeof FORMULAS, lesson: Lesson, setup = 0) {
    const grip = { up: YELLOW, front: this.center('F') } as const
    this.turn('U', setup, lesson, { grip })
    // Presa do começo ao fim: a fórmula sai sempre como está escrita, sem viradas no meio.
    for (const { base, turns } of parseMoves(FORMULAS[name])) this.turn(base as Face, turns, lesson, { formula: true, grip })
  }

  copy() {
    const copy = new Hands(this.state)
    copy.turns.push(...this.turns)
    return copy
  }
}

const name = (...colors: Face[]) => {
  const names = colors.map((c) => DEFAULT_COLOR_NAMES[c])
  return names.length < 2 ? names[0]! : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`
}

/** Repete `step` até ele dizer que acabou. O limite só existe para um erro nosso não travar a página. */
function repeat(step: () => boolean) {
  for (let i = 0; i < 24; i++) if (!step()) return
  throw new Error('O método de camadas não avançou.')
}

/** Girar a mesma face duas vezes seguidas, no fim de uma lição e no começo da outra, parece um erro. */
const SEAM = 4
const effort = ({ turns }: Hands) => turns.length + SEAM * turns.filter((m, i) => m.base === turns[i - 1]?.base).length

/** Faz cada opção numa cópia e fica com a mais simples. */
function shortest(hands: Hands, options: readonly ((copy: Hands) => void)[]) {
  const results = options.map((option) => {
    const copy = hands.copy()
    option(copy)
    return copy
  })
  const best = results.reduce((a, b) => (effort(b) < effort(a) ? b : a))
  hands.state = best.state
  hands.turns.splice(0, hands.turns.length, ...best.turns)
}

const isPetal = (hands: Hands, i: number) => hands.state[TOP_EDGES[i]![0]!] === WHITE

/** O meio branco da face `i` já está na cruz, embaixo e junto do centro da sua cor. */
const isPlaced = (hands: Hands, i: number) => hands.fits(BOTTOM_EDGES[i]!)

/**
 * A cruz já está montada, mas a camada de baixo ficou girada: basta voltá-la,
 * sem desmanchar o que a pessoa fez.
 */
function alignCross(hands: Hands) {
  const turns = [1, 2, 3].find((n) => {
    const turned = new Hands(applyMove(hands.state, { base: 'D', turns: n as Turns }))
    return SIDES.every((_, i) => isPlaced(turned, i))
  })
  if (turns) hands.turn('D', turns, { stage: 1, text: 'A cruz branca já está montada. Gire a camada de baixo até os meios combinarem com os centros.' })
}

/**
 * Etapa 1: meios brancos em volta do centro amarelo. Os que já estão no lugar,
 * embaixo, ficam lá: quem chega com a cruz pronta passa direto por aqui.
 */
function daisy(hands: Hands) {
  repeat(() => {
    const ready = SIDES.flatMap((_, i) => [isPetal(hands, i), isPlaced(hands, i)]).filter(Boolean).length
    if (ready === 4) return false
    const options: ((copy: Hands) => void)[] = []
    const lessonFor = (color: Face): Lesson =>
      ({ stage: 0, text: `Leve o meio branco e ${name(color)} para junto do centro amarelo, com o branco para cima.` })
    /** Gira a camada de cima até não haver pétala sobre a face `i`, para não desmanchá-la. */
    const clear = (h: Hands, i: number, lesson: Lesson) => {
      // Um giro U leva a face da direita para a da frente.
      const free = [0, 1, 3, 2].find((u) => !isPetal(h, (i + u) % 4))!
      h.turn('U', free, lesson)
    }
    /** Meio na camada do meio: gira a face em que o branco não está. */
    const lift = (h: Hands, slot: number, lesson: Lesson) => {
      const whiteFirst = h.state[MIDDLE_EDGES[slot]![0]!] === WHITE
      // A peça fica entre as faces `slot` e `slot + 1`.
      const turning = whiteFirst ? slot + 1 : slot
      clear(h, turning % 4, lesson)
      h.turn(side(turning), whiteFirst ? 1 : 3, lesson)
    }
    SIDES.forEach((s, i) => {
      const [a, b] = hands.colors(MIDDLE_EDGES[i]!) as [Face, Face]
      if (a === WHITE || b === WHITE) options.push((h) => lift(h, i, lessonFor(a === WHITE ? b : a)))
      const [down, front] = hands.colors(BOTTOM_EDGES[i]!) as [Face, Face]
      if (down === WHITE && !isPlaced(hands, i)) options.push((h) => { clear(h, i, lessonFor(front)); h.turn(s, 2, lessonFor(front)) })
      if (front === WHITE) options.push((h) => { clear(h, i, lessonFor(down)); h.turn(s, 1, lessonFor(down)); lift(h, (i + 3) % 4, lessonFor(down)) })
      const [top, outer] = hands.colors(TOP_EDGES[i]!) as [Face, Face]
      if (outer === WHITE) options.push((h) => { h.turn(s, 1, lessonFor(top)); lift(h, i, lessonFor(top)) })
    })
    shortest(hands, options)
    return true
  })
}

/** Etapa 2: cada pétala desce para o lado do branco, sobre o centro da sua cor. */
function whiteCross(hands: Hands) {
  repeat(() => {
    const petals = SIDES.map((_, i) => i).filter((i) => isPetal(hands, i))
    if (petals.length === 0) return false
    shortest(hands, petals.map((i) => (h) => {
      const color = h.state[TOP_EDGES[i]![1]!] as Face
      const home = SIDES.findIndex((s) => h.center(s) === color)
      const lesson = { stage: 1, text: `Alinhe a cor ${name(color)} do meio com o centro ${name(color)} e gire essa face meia-volta, para o branco descer.` }
      h.turn('U', i - home, lesson)
      h.turn(side(home), 2, lesson)
    }))
    return true
  })
}

/** Etapa 3: as quinas brancas descem para o lugar delas, entre os centros das suas cores. */
function firstLayer(hands: Hands) {
  repeat(() => {
    const options = TOP_CORNERS.flatMap((stickers, i) => {
      const colors = hands.colors(stickers)
      if (!colors.includes(WHITE)) return []
      return [(h: Hands) => {
        const home = SIDES.findIndex((s, k) => colors.includes(h.center(s)) && colors.includes(h.center(side(k + 1))))
        const piece = name(h.center(side(home)), h.center(side(home + 1)))
        const lesson = (text: string): Lesson =>
          ({ stage: 2, text: `Quina branca, ${piece}: deixe-a em cima do lugar dela, na frente, ${text} Faça a fórmula sublinhada.` })
        // As cores estão na ordem cima, face `i`, face `i + 1`.
        const left = colors[1] === WHITE
        h.face(left ? home + 1 : home)
        if (left) h.formula('cornerLeft', lesson('à esquerda, com o branco para a esquerda.'), i - home)
        else if (colors[2] === WHITE) h.formula('cornerRight', lesson('à direita, com o branco para a direita.'), i - home)
        else h.formula('cornerTop', lesson('à direita, com o branco para cima.'), i - home)
      }]
    })
    if (options.length === 0) {
      const wrong = BOTTOM_CORNERS.findIndex((stickers) => !hands.fits(stickers))
      if (wrong < 0) return false
      hands.face(wrong)
      hands.formula('cornerRight', { stage: 2, text: 'A quina branca de baixo, à direita, está fora do lugar ou virada. Tire-a de lá com a fórmula sublinhada.' })
      return true
    }
    shortest(hands, options)
    return true
  })
}

/** Etapa 4: meios sem amarelo descem para a camada do meio. */
function secondLayer(hands: Hands) {
  repeat(() => {
    const options = TOP_EDGES.flatMap((stickers, i) => {
      const [top, outer] = hands.colors(stickers) as [Face, Face]
      if (top === YELLOW || outer === YELLOW) return []
      return [(h: Hands) => {
        const home = SIDES.findIndex((s) => h.center(s) === outer)
        h.face(home)
        const toRight = h.center('R') === top
        const lesson: Lesson = {
          stage: 3,
          text: `Meio ${name(outer, top)}: alinhe-o em cima do centro ${name(outer)}, de frente para você. `
            + `Ele vai para a ${toRight ? 'direita' : 'esquerda'}, junto do centro ${name(top)}. Faça a fórmula sublinhada.`,
        }
        h.formula(toRight ? 'middleRight' : 'middleLeft', lesson, i - home)
      }]
    })
    if (options.length === 0) {
      const wrong = MIDDLE_EDGES.findIndex((stickers) => !hands.fits(stickers))
      if (wrong < 0) return false
      hands.face(wrong)
      hands.formula('middleRight', { stage: 3, text: 'O meio entre a frente e a direita está fora do lugar ou virado. Tire-o de lá com a fórmula sublinhada.' })
      return true
    }
    shortest(hands, options)
    return true
  })
}

/** Etapa 5: quatro meios amarelos para cima. */
function yellowCross(hands: Hands) {
  repeat(() => {
    const up = SIDES.map((_, i) => hands.state[TOP_EDGES[i]![0]!] === YELLOW)
    const count = up.filter(Boolean).length
    if (count === 4) return false
    const again = 'Faça a fórmula sublinhada.'
    /** Ponto e linha podem ser segurados do lado oposto, para o F não emendar com o giro anterior. */
    const flip = () => { if (hands.turns.at(-1)?.base === hands.center('F')) hands.face(2) }
    if (count === 0) {
      flip()
      hands.formula('yellowCross', { stage: 4, text: `Em cima só há o ponto amarelo do centro. ${again}` })
    } else if (up[0] === up[2]) {
      // Linha: segura com ela deitada, da esquerda para a direita.
      hands.face(up[0] ? 1 : 0)
      flip()
      hands.formula('yellowCross', { stage: 4, text: `O amarelo forma uma linha. Segure com ela deitada, da esquerda para a direita. ${again}` })
    } else {
      // "L": segura com as pontas atrás e à esquerda.
      hands.face(SIDES.findIndex((_, i) => up[(i + 2) % 4] && up[(i + 3) % 4]))
      // Um giro em cima leva o L para a mesma posição, segurando o cubo por outro lado.
      const seam = hands.turns.at(-1)?.base === hands.center('F')
      if (seam) hands.face(3)
      hands.formula('yellowCross', { stage: 4, text: `O amarelo forma um L. Deixe as pontas dele atrás e à esquerda. ${again}` }, seam ? 1 : 0)
    }
    return true
  })
}

/** Etapa 6: as quinas amarelas viram para cima, repetindo uma só fórmula. */
function yellowFace(hands: Hands) {
  repeat(() => {
    /** Para onde olha o amarelo de cada quina, segurando o cubo com a face `front` na frente. */
    const seen = (front: number) => SIDES.map((_, i) => {
      const at = TOP_CORNERS[(front + i) % 4]!.findIndex((sticker) => hands.state[sticker] === YELLOW)
      return at === 0 ? 'U' : side(i + at - 1)
    }).join('')
    if (seen(0) === 'UUUU') return false
    const front = SIDES.findIndex((_, i) => YELLOW_FACE[seen(i)])
    hands.face(front)
    hands.formula('yellowFace', { stage: 5, text: `${YELLOW_FACE[seen(0)]} Faça a fórmula sublinhada.` })
    return true
  })
}

/** Quinas da mesma cor em cima da face lateral `i`. */
const matching = ({ state }: Hands, i: number) => state[TOP_CORNERS[i]![1]!] === state[TOP_CORNERS[(i + 3) % 4]![2]!]

/** Etapa 7: cada quina amarela vai para o lugar dela. */
function lastCorners(hands: Hands) {
  const pair = 'Este lado tem duas quinas da mesma cor. Segure com ele de frente para você e faça a fórmula sublinhada.'
  const finish = (h: Hands) => repeat(() => {
    const pairs = SIDES.map((_, i) => i).filter((i) => matching(h, i))
    if (pairs.length === 4) return false
    h.face(pairs[0] ?? 0)
    h.formula('corners', { stage: 6, text: pair })
    return true
  })
  if (SIDES.some((_, i) => matching(hands, i))) finish(hands)
  else {
    // Qualquer posição serve: fica com a que deixa o caminho mais simples.
    shortest(hands, [0, 1, 2, 3].map((front) => (h) => {
      h.face(front)
      h.formula('corners', { stage: 6, text: 'Nenhum lado tem duas quinas da mesma cor. Faça a fórmula sublinhada em qualquer posição, para um lado ficar com o par.' })
      finish(h)
    }))
  }
  const corner = hands.state[TOP_CORNERS[0]![1]!]
  hands.turn('U', -SIDES.findIndex((s) => hands.center(s) === corner), { stage: 6, text: 'Gire a camada de cima até as quinas combinarem com os centros.' })
}

/** Etapa 8: os últimos meios trocam de lugar entre si. */
function lastEdges(hands: Hands) {
  const fits = (h: Hands, i: number) => h.fits(TOP_EDGES[i]!)
  const finish = (h: Hands) => {
    const done = SIDES.findIndex((_, i) => fits(h, i))
    if (SIDES.every((_, i) => fits(h, i))) return
    h.face(done + 2)
    const clockwise = h.state[TOP_EDGES[0]![1]!] === h.center('L')
    const color = name(h.center(clockwise ? 'L' : 'R'))
    h.formula(clockwise ? 'edgesClockwise' : 'edgesCounter', {
      stage: 7,
      text: `Segure com a face pronta para trás. O meio ${color}, à sua frente, precisa ir para a ${clockwise ? 'esquerda' : 'direita'}. Faça a fórmula sublinhada.`,
    })
  }
  if (SIDES.some((_, i) => fits(hands, i))) finish(hands)
  else {
    shortest(hands, [0, 1, 2, 3].flatMap((front) => (['edgesClockwise', 'edgesCounter'] as const).map((formula) => (h: Hands) => {
      h.face(front)
      h.formula(formula, { stage: 7, text: 'Nenhuma face está pronta. Faça a fórmula sublinhada em qualquer posição, para uma delas ficar.' })
      finish(h)
    })))
  }
}

/**
 * Junta giros seguidos da mesma face, na emenda entre duas lições. As fórmulas
 * ficam sempre inteiras, mesmo quando o começo de uma desfaz o fim da outra:
 * encurtadas, ninguém as reconheceria.
 */
function merge(turns: readonly GuidedMove[]): GuidedMove[] {
  const out: GuidedMove[] = []
  for (const move of turns) {
    const last = out.at(-1)
    if (last?.base !== move.base || last.formula || move.formula) { out.push(move); continue }
    out.pop()
    const sum = (last.turns + move.turns) % 4
    if (sum > 0) out.push({ ...move, turns: sum as Turns })
  }
  return out
}

/** Resolve por camadas. Os giros saem escritos pela cor do centro, cada um com a sua lição. */
export function solveLayers(state: string): GuidedMove[] {
  if (isSolved(state)) return []
  const hands = new Hands(state)
  for (const stage of [alignCross, daisy, whiteCross, firstLayer, secondLayer, yellowCross, yellowFace, lastCorners, lastEdges]) stage(hands)
  if (!isSolved(hands.state)) throw new Error('O método de camadas devolveu uma solução incorreta.')
  return merge(hands.turns)
}
