import type { Face } from '../cube/geometry'
import { applyMove, type Turns } from '../cube/moves'
import { isSolved } from '../cube/state'
import { pieceKey } from '../guide/focus'
import { visualLesson, type GuidedMove, type Lesson } from '../guide/lesson'
import {
  BOTTOM_CORNERS, BOTTOM_EDGES, Hands, MIDDLE_EDGES, SIDES, TOP_CORNERS, TOP_EDGES, WHITE, YELLOW, merge, name, repeat, shortest, side,
} from './hands'

/*
 * Método de camadas para iniciantes, com as etapas, as fórmulas e as posições do
 * tutorial "Fórmulas Básicas" do CuboVelocidade, de Renan Cerpe:
 * https://cubovelocidade.com.br/tutorial/formulas-metodo-basico-resolver-montar-cubo-magico-3x3x3/
 */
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
const YELLOW_FACE: Readonly<Record<string, readonly [seen: string, place: string]>> = {
  URUF: ['Faltam duas quinas, em diagonal.', 'Segure com o amarelo de uma virado para você, à esquerda, e o da outra para a direita, atrás.'],
  UUBF: ['Faltam duas quinas vizinhas, com o amarelo em lados opostos.', 'Segure com elas à esquerda: um amarelo para você e o outro para trás.'],
  FUUF: ['Faltam duas quinas vizinhas, com o amarelo do mesmo lado.', 'Segure com os dois amarelos virados para você.'],
  RRLL: ['Faltam as quatro quinas, com os amarelos em pares opostos.', 'Segure com dois virados para a direita e dois para a esquerda.'],
  FBLL: ['Faltam as quatro quinas, e só um lado tem dois amarelos.', 'Segure com esses dois virados para a esquerda.'],
  RBLU: ['Só uma quina está certa: o desenho amarelo parece um peixe, e ela é a cabeça.', 'Segure com ela na frente, à esquerda.'],
  FRBU: ['Só uma quina está certa: o desenho amarelo parece um peixe, e ela é a cabeça.', 'Segure com ela na frente, à esquerda.'],
}

/** "vermelho e verde" vira "vermelha e verde", para concordar com a quina. */
const feminine = (text: string) => text.replace(/(vermelh|amarel|branc)o/g, '$1a')
/** A peça que está nesses adesivos. */
const pieceIn = (hands: Hands, stickers: readonly number[]) => pieceKey(hands.colors(stickers))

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
  if (turns) hands.turn('D', turns, visualLesson(1, {
    goal: 'Alinhe a cruz branca',
    find: 'Olhe a cruz branca, embaixo',
    seen: 'Ela já está montada, mas a camada de baixo está girada.',
    place: 'Gire a camada de baixo até os meios combinarem com os centros.',
    marks: SIDES.map((s) => ({ piece: pieceKey([WHITE, hands.center(s)]) })),
  }))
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
    /** Leva a peça para cima. Ensaia antes numa cópia, para saber em que lugar ela vai parar. */
    const carry = (color: Face, go: (h: Hands, lesson: Lesson) => void) => options.push((h) => {
      const piece = pieceKey([WHITE, color])
      const trial = h.copy()
      go(trial, { stage: 0, text: '' })
      const end = SIDES.find((_, i) => pieceIn(trial, TOP_EDGES[i]!) === piece)!
      go(h, visualLesson(0, {
        goal: `Leve o meio branco e ${name(color)} para cima`,
        find: `Encontre o meio branco e ${name(color)}`,
        place: 'Leve-o para junto do centro amarelo, no lugar marcado, com o branco para cima.',
        marks: [{ piece }],
        slots: [pieceKey([YELLOW, trial.center(end)])],
      }))
    })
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
      if (a === WHITE || b === WHITE) carry(a === WHITE ? b : a, (h, lesson) => lift(h, i, lesson))
      const [down, front] = hands.colors(BOTTOM_EDGES[i]!) as [Face, Face]
      if (down === WHITE && !isPlaced(hands, i)) carry(front, (h, lesson) => { clear(h, i, lesson); h.turn(s, 2, lesson) })
      if (front === WHITE) carry(down, (h, lesson) => { clear(h, i, lesson); h.turn(s, 1, lesson); lift(h, (i + 3) % 4, lesson) })
      const [top, outer] = hands.colors(TOP_EDGES[i]!) as [Face, Face]
      if (outer === WHITE) carry(top, (h, lesson) => { h.turn(s, 1, lesson); lift(h, i, lesson) })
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
      const piece = pieceKey([WHITE, color])
      const lesson = visualLesson(1, {
        goal: `Desça o meio branco e ${name(color)}`,
        find: `Encontre o meio branco e ${name(color)}`,
        place: `Alinhe o ${name(color)} do meio com o centro ${name(color)} e gire essa face meia-volta: o branco desce para o lugar marcado.`,
        marks: [{ piece }],
        slots: [piece],
      })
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
        const own = colors.filter((c) => c !== WHITE)
        const sides = name(h.center(side(home)), h.center(side(home + 1)))
        const piece = pieceKey(colors)
        const lesson = (hand: 'direita' | 'esquerda', white: string) => visualLesson(2, {
          goal: `Encaixe a quina branca, ${feminine(name(...own))}`,
          find: `Encontre a quina branca, ${feminine(name(...own))}`,
          place: `Deixe-a em cima do lugar marcado, na frente, à ${hand}.`,
          formula: `Com o branco para ${white}, esta fórmula encaixa a quina entre os centros ${sides}.`,
          marks: [{ piece }],
          slots: [piece],
        })
        // As cores estão na ordem cima, face `i`, face `i + 1`.
        const left = colors[1] === WHITE
        h.face(left ? home + 1 : home)
        if (left) h.formula(FORMULAS.cornerLeft, lesson('esquerda', 'a esquerda'), i - home)
        else if (colors[2] === WHITE) h.formula(FORMULAS.cornerRight, lesson('direita', 'a direita'), i - home)
        else h.formula(FORMULAS.cornerTop, lesson('direita', 'cima'), i - home)
      }]
    })
    if (options.length === 0) {
      const wrong = BOTTOM_CORNERS.findIndex((stickers) => !hands.fits(stickers))
      if (wrong < 0) return false
      hands.face(wrong)
      hands.formula(FORMULAS.cornerRight, visualLesson(2, {
        goal: 'Solte a quina branca presa',
        find: 'Encontre a quina branca presa embaixo',
        seen: 'Ela está na camada de baixo, mas fora do lugar ou virada.',
        place: 'Segure o cubo com ela na frente, à direita.',
        formula: 'Tire-a de lá com esta fórmula. Depois ela volta para o lugar certo.',
        marks: [{ piece: pieceIn(hands, BOTTOM_CORNERS[0]!) }],
      }))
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
        const piece = pieceKey([outer, top])
        const lesson = visualLesson(3, {
          goal: `Encaixe o meio ${name(outer, top)}`,
          find: `Encontre o meio ${name(outer, top)}`,
          place: `Alinhe-o em cima do centro ${name(outer)}, de frente para você.`,
          formula: `Ele vai para a ${toRight ? 'direita' : 'esquerda'}, no lugar marcado, junto do centro ${name(top)}.`,
          marks: [{ piece }],
          slots: [piece],
        })
        h.formula(FORMULAS[toRight ? 'middleRight' : 'middleLeft'], lesson, i - home)
      }]
    })
    if (options.length === 0) {
      const wrong = MIDDLE_EDGES.findIndex((stickers) => !hands.fits(stickers))
      if (wrong < 0) return false
      hands.face(wrong)
      hands.formula(FORMULAS.middleRight, visualLesson(3, {
        goal: 'Solte o meio preso',
        find: 'Encontre o meio preso na segunda camada',
        seen: 'Ele não tem amarelo, mas está fora do lugar ou virado.',
        place: 'Segure o cubo com ele entre a frente e a direita.',
        formula: 'Tire-o de lá com esta fórmula. Depois ele volta para o lugar certo.',
        marks: [{ piece: pieceIn(hands, MIDDLE_EDGES[0]!) }],
      }))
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
    const lesson = (seen: string, place: string, formula: string) => visualLesson(4, {
      goal: 'Forme a cruz amarela',
      find: 'Olhe o amarelo dos meios de cima',
      seen, place, formula,
      marks: TOP_EDGES.filter(([top]) => hands.state[top!] === YELLOW).map((edge) => ({ piece: pieceIn(hands, edge), color: YELLOW })),
    })
    /** Ponto e linha podem ser segurados do lado oposto, para o F não emendar com o giro anterior. */
    const flip = () => { if (hands.turns.at(-1)?.base === hands.center('F')) hands.face(2) }
    if (count === 0) {
      flip()
      hands.formula(FORMULAS.yellowCross, lesson('Em cima só há o ponto amarelo do centro.', 'Segure com o amarelo em cima. Qualquer lado serve de frente.', 'Esta fórmula transforma o ponto em um L.'))
    } else if (up[0] === up[2]) {
      // Linha: segura com ela deitada, da esquerda para a direita.
      hands.face(up[0] ? 1 : 0)
      flip()
      hands.formula(FORMULAS.yellowCross, lesson('O amarelo forma uma linha.', 'Segure com ela deitada, da esquerda para a direita.', 'Com a linha deitada, esta fórmula completa a cruz.'))
    } else {
      // "L": segura com as pontas atrás e à esquerda.
      hands.face(SIDES.findIndex((_, i) => up[(i + 2) % 4] && up[(i + 3) % 4]))
      // Um giro em cima leva o L para a mesma posição, segurando o cubo por outro lado.
      const seam = hands.turns.at(-1)?.base === hands.center('F')
      if (seam) hands.face(3)
      hands.formula(FORMULAS.yellowCross, lesson('O amarelo forma um L.', 'Deixe as pontas dele atrás e à esquerda.', 'Com o L assim, esta fórmula o transforma em uma linha.'), seam ? 1 : 0)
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
    const [found, place] = YELLOW_FACE[seen(0)]!
    hands.formula(FORMULAS.yellowFace, visualLesson(5, {
      goal: 'Deixe a face de cima toda amarela',
      find: 'Olhe o amarelo das quinas de cima',
      seen: found,
      place,
      formula: 'É sempre a mesma fórmula. Repita-a até todas as quinas ficarem com o amarelo para cima.',
      marks: TOP_CORNERS.map((corner) => ({ piece: pieceIn(hands, corner), color: YELLOW })),
    }))
    return true
  })
}

/** Quinas da mesma cor em cima da face lateral `i`. */
const matching = ({ state }: Hands, i: number) => state[TOP_CORNERS[i]![1]!] === state[TOP_CORNERS[(i + 3) % 4]![2]!]

/** Etapa 7: cada quina amarela vai para o lugar dela. */
function lastCorners(hands: Hands) {
  const goal = 'Leve as quinas amarelas para o lugar'
  const all = (h: Hands) => TOP_CORNERS.map((corner) => ({ piece: pieceIn(h, corner) }))
  const finish = (h: Hands) => repeat(() => {
    const pairs = SIDES.map((_, i) => i).filter((i) => matching(h, i))
    if (pairs.length === 4) return false
    h.face(pairs[0] ?? 0)
    const color = h.state[TOP_CORNERS[0]![1]!] as Face
    h.formula(FORMULAS.corners, visualLesson(6, {
      goal,
      find: 'Procure um lado com duas quinas da mesma cor',
      seen: `Este lado tem duas quinas da mesma cor: ${name(color)}.`,
      place: 'Segure com ele de frente para você.',
      formula: 'Com o par na frente, esta fórmula deixa todas as quinas na ordem certa.',
      marks: [TOP_CORNERS[0]!, TOP_CORNERS[3]!].map((corner) => ({ piece: pieceIn(h, corner), color })),
    }))
    return true
  })
  if (SIDES.some((_, i) => matching(hands, i))) finish(hands)
  else {
    // Qualquer posição serve: fica com a que deixa o caminho mais simples.
    shortest(hands, [0, 1, 2, 3].map((front) => (h) => {
      h.face(front)
      h.formula(FORMULAS.corners, visualLesson(6, {
        goal,
        find: 'Procure um lado com duas quinas da mesma cor',
        seen: 'Nenhum lado tem duas quinas da mesma cor.',
        place: 'Segure com o amarelo em cima. Qualquer lado serve de frente.',
        formula: 'Depois desta fórmula, um lado fica com o par.',
        marks: all(h),
      }))
      finish(h)
    }))
  }
  const corner = hands.state[TOP_CORNERS[0]![1]!]
  hands.turn('U', -SIDES.findIndex((s) => hands.center(s) === corner), visualLesson(6, {
    goal: 'Alinhe a camada de cima',
    find: 'Olhe as quinas de cima',
    seen: 'Elas já estão na ordem certa.',
    place: 'Gire a camada de cima até as quinas combinarem com os centros.',
    marks: all(hands),
  }))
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
    const piece = pieceIn(h, TOP_EDGES[0]!)
    h.formula(FORMULAS[clockwise ? 'edgesClockwise' : 'edgesCounter'], visualLesson(7, {
      goal: 'Leve os últimos meios para o lugar',
      find: 'Procure uma face já pronta',
      seen: `Uma face está pronta. Na oposta, o meio ${color} está fora do lugar.`,
      place: 'Segure com a face pronta para trás.',
      formula: `O meio ${color}, à sua frente, precisa ir para a ${clockwise ? 'esquerda' : 'direita'}: esta fórmula leva os três de uma vez.`,
      marks: [{ piece }],
      slots: [piece],
    }))
  }
  if (SIDES.some((_, i) => fits(hands, i))) finish(hands)
  else {
    shortest(hands, [0, 1, 2, 3].flatMap((front) => (['edgesClockwise', 'edgesCounter'] as const).map((formula) => (h: Hands) => {
      h.face(front)
      h.formula(FORMULAS[formula], visualLesson(7, {
        goal: 'Leve os últimos meios para o lugar',
        find: 'Procure uma face já pronta',
        seen: 'Nenhuma face está pronta.',
        place: 'Segure com o amarelo em cima. Qualquer lado serve de frente.',
        formula: 'Depois desta fórmula, uma face fica pronta.',
        marks: TOP_EDGES.map((edge) => ({ piece: pieceIn(h, edge) })),
      }))
      finish(h)
    })))
  }
}

/** Resolve por camadas. Os giros saem escritos pela cor do centro, cada um com a sua lição. */
export function solveLayers(state: string): GuidedMove[] {
  if (isSolved(state)) return []
  const hands = new Hands(state)
  for (const stage of [alignCross, daisy, whiteCross, firstLayer, secondLayer, yellowCross, yellowFace, lastCorners, lastEdges]) stage(hands)
  if (!isSolved(hands.state)) throw new Error('O método de camadas devolveu uma solução incorreta.')
  return merge(hands.turns)
}
