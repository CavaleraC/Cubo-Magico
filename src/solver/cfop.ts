import { centerIndex, type Face } from '../cube/geometry'
import { FACE_TURNS, applyMove, applyMoves, invertMoves, isRotation, parseMoves, type Move, type Turns } from '../cube/moves'
import { SOLVED, isSolved } from '../cube/state'
import { pieceKey } from '../guide/focus'
import { visualLesson, type GuidedMove, type Lesson } from '../guide/lesson'
import { F2L, OLL, PLL, type Hand } from './formulas'
import {
  BOTTOM_CORNERS, BOTTOM_EDGES, Hands, MIDDLE_EDGES, SIDES, TOP_CORNERS, TOP_EDGES, WHITE, YELLOW, effort, merge, name, shortest,
} from './hands'

/*
 * CFOP, o método de quem resolve rápido: cruz, pares (F2L), face de cima (OLL) e
 * última camada (PLL). As fórmulas estão em formulas.ts, com a fonte.
 */

/** Cubo pronto, na posição do método: amarelo em cima. */
const READY = new Hands(SOLVED).state
/** A situação que uma fórmula resolve é o que ela deixa quando feita ao contrário. */
const before = (formula: string) => applyMoves(READY, invertMoves(parseMoves(formula)))

/** Trocar a face da frente custa mais que girar a camada de cima. */
const SPIN = 2
function cost(hands: Hands) {
  const fronts = hands.turns.flatMap(({ grip }) => (grip?.front && grip.up === YELLOW ? [grip.front] : []))
  return effort(hands) + SPIN * fronts.filter((f, i) => i > 0 && f !== fronts[i - 1]).length
}

// ---------- Etapa 1: cruz ----------

/** Posições em que o adesivo branco de um meio pode estar. */
const EDGE_SPOTS = [...TOP_EDGES, ...MIDDLE_EDGES, ...BOTTOM_EDGES].flat()
const SPOTS = EDGE_SPOTS.length
const CROSS_MOVES: readonly Move[] = FACE_TURNS.flatMap((base) => ([1, 2, 3] as Turns[]).map((turns) => ({ base, turns })))
const FAR = 127

interface CrossTable { readonly distance: Int8Array; readonly go: readonly (readonly number[])[] }
let crossTable: CrossTable | null = null

/** Uma cruz é onde estão os quatro adesivos brancos, na ordem das faces laterais. */
const encode = (spots: readonly number[]) => spots.reduce((code, spot) => code * SPOTS + spot, 0)
function decode(code: number) {
  const spots: number[] = []
  for (let i = 3; i >= 0; i--) { spots[i] = code % SPOTS; code = Math.floor(code / SPOTS) }
  return spots
}
const CROSS_DONE = encode(BOTTOM_EDGES.map(([white]) => EDGE_SPOTS.indexOf(white!)))

/** Quantos giros faltam para cada uma das 190.080 cruzes possíveis. Calculado uma vez, no primeiro uso. */
function crossDistances(): CrossTable {
  if (crossTable) return crossTable
  const label = (i: number) => String.fromCharCode(200 + i)
  const labels = Array.from({ length: 54 }, (_, i) => label(i)).join('')
  const go = CROSS_MOVES.map((move) => {
    const after = applyMove(labels, move)
    return EDGE_SPOTS.map((sticker) => EDGE_SPOTS.indexOf(after.indexOf(label(sticker))))
  })
  const distance = new Int8Array(SPOTS ** 4).fill(FAR)
  distance[CROSS_DONE] = 0
  let frontier = [CROSS_DONE]
  for (let depth = 1; frontier.length > 0; depth++) {
    const next: number[] = []
    for (const code of frontier) {
      const spots = decode(code)
      for (const to of go) {
        const reached = encode(spots.map((spot) => to[spot]!))
        if (distance[reached] !== FAR) continue
        distance[reached] = depth
        next.push(reached)
      }
    }
    frontier = next
  }
  return (crossTable = { distance, go })
}

/** A cruz direto embaixo, com o menor número de giros. Entre iguais, a que menos obriga a virar o cubo. */
function cross(hands: Hands) {
  const { distance, go } = crossDistances()
  const start = encode(SIDES.map((s) => {
    const color = hands.center(s)
    const edge = [...TOP_EDGES, ...MIDDLE_EDGES, ...BOTTOM_EDGES].find((stickers) => {
      const colors = hands.colors(stickers)
      return colors.includes(WHITE) && colors.includes(color)
    })!
    return EDGE_SPOTS.indexOf(edge.find((i) => hands.state[i] === WHITE)!)
  }))
  if (start === CROSS_DONE) return
  /** Frente e trás ou direita e esquerda: passar de um par ao outro pede uma virada. */
  const axis = ({ base }: Move) => (base === 'F' || base === 'B' ? 1 : base === 'R' || base === 'L' ? 2 : 0)
  interface Path { readonly switches: number; readonly moves: readonly Move[] }
  const known = new Map<string, Path>()
  const best = (code: number, last: number): Path => {
    if (code === CROSS_DONE) return { switches: 0, moves: [] }
    const key = `${code} ${last}`
    const found = known.get(key)
    if (found) return found
    const spots = decode(code)
    let path: Path | null = null
    CROSS_MOVES.forEach((move, m) => {
      const reached = encode(spots.map((spot) => go[m]![spot]!))
      if (distance[reached]! >= distance[code]!) return
      const now = axis(move) || last
      const rest = best(reached, now)
      const switches = rest.switches + (last && now !== last ? 1 : 0)
      if (!path || switches < path.switches) path = { switches, moves: [move, ...rest.moves] }
    })
    known.set(key, path!)
    return path!
  }
  const { moves } = best(start, 0)
  const aligned = moves.length === 1 && moves[0]!.base === 'D'
  const slots = SIDES.map((face) => pieceKey([WHITE, hands.center(face)]))
  const lesson = visualLesson(0, {
    goal: 'Monte a cruz branca',
    find: 'Encontre os quatro meios brancos',
    seen: aligned ? 'Eles já formam a cruz, mas a camada de baixo está girada.' : 'São as peças de duas cores em que uma é o branco.',
    place: aligned
      ? 'Gire a camada de baixo até os meios combinarem com os centros.'
      : `Leve cada um para baixo, junto do centro da cor dele. ${moves.length === 1 ? 'Basta um giro' : `São ${moves.length} giros`}, sem fórmula: repare no caminho de cada meio.`,
    marks: slots.map((piece) => ({ piece })),
    slots,
  })
  for (const { base, turns } of moves) hands.turn(base as Face, turns, lesson)
}

// ---------- Etapa 2: pares ----------

const HANDS: readonly Hand[] = ['direita', 'esquerda']
/** Face lateral junto da qual fica o lugar do par, na frente: a direita ou a esquerda. */
const beside = (hand: Hand) => (hand === 'direita' ? 'R' : 'L')

/** Onde estão as peças do par da frente: o branco e a cor da frente na quina, e a cor da frente no meio. */
function pairSpots(hands: Hands, hand: Hand): readonly [white: number, front: number, edge: number] {
  const [front, other] = [hands.center('F'), hands.center(beside(hand))]
  const find = (pieces: readonly (readonly number[])[], colors: readonly Face[]) =>
    pieces.find((stickers) => { const own = hands.colors(stickers); return colors.every((c) => own.includes(c)) })!
  const at = (piece: readonly number[], color: Face) => piece.find((i) => hands.state[i] === color)!
  const corner = find([...TOP_CORNERS, ...BOTTOM_CORNERS], [WHITE, front, other])
  return [at(corner, WHITE), at(corner, front), at(find([...TOP_EDGES, ...MIDDLE_EDGES], [front, other]), front)]
}

const PAIR_CASES = Object.fromEntries(HANDS.map((hand) => [hand, new Map(F2L.flatMap(([formula, own], i) =>
  own === hand ? [[pairSpots(new Hands(before(formula)), hand).join(), { formula, number: i + 1 }] as const] : []))])) as
  unknown as Record<Hand, ReadonlyMap<string, { readonly formula: string; readonly number: number }>>

/** O par entre as faces laterais `i` e `i + 1` está no lugar. */
const paired = (hands: Hands, i: number) => hands.fits(BOTTOM_CORNERS[i]!) && hands.fits(MIDDLE_EDGES[i]!)

const CORNER_PLACES = ['na frente, à direita', 'atrás, à direita', 'atrás, à esquerda', 'na frente, à esquerda']
const EDGE_PLACES = ['na frente', 'à direita', 'atrás', 'à esquerda']
const TOWARDS: Record<Face, string> = {
  U: 'para cima', D: 'para baixo', F: 'para a frente', B: 'para trás', R: 'para a direita', L: 'para a esquerda',
}
const facing = (sticker: number) => TOWARDS[(['U', 'R', 'F', 'D', 'L', 'B'] as const)[Math.floor(sticker / 9)]!]

function describePair(hands: Hands, hand: Hand) {
  const [white, , edge] = pairSpots(hands, hand)
  const above = TOP_CORNERS.findIndex((stickers) => stickers.includes(white))
  const corner = above >= 0 ? `quina em cima, ${CORNER_PLACES[above]}, com o branco ${facing(white)}`
    : facing(white) === TOWARDS.D ? 'quina já no lugar' : `quina no lugar dela, mas com o branco ${facing(white)}`
  const top = TOP_EDGES.findIndex((stickers) => stickers.includes(edge))
  const middle = top >= 0 ? `meio em cima, ${EDGE_PLACES[top]}, com o ${name(hands.state[TOP_EDGES[top]![0]!] as Face)} para cima`
    : facing(edge) === TOWARDS.F ? 'meio já no lugar' : 'meio no lugar dele, mas virado'
  return `${corner}; ${middle}`
}

/** Vira o cubo até o lugar `i` ficar na frente, do lado da mão pedida. */
const hold = (hands: Hands, i: number, hand: Hand) => hands.face(hand === 'direita' ? i : i + 1)

type Option = (hands: Hands) => void
/** As fórmulas que encaixam de uma vez algum dos pares que faltam. */
function pairOptions(hands: Hands): Option[] {
  return SIDES.flatMap((_, i) => (paired(hands, i) ? [] : HANDS.flatMap((hand) => [0, 1, 2, 3].flatMap((setup): Option[] => {
    const view = new Hands(hands.state)
    hold(view, i, hand)
    if (setup > 0) view.state = applyMove(view.state, { base: 'U', turns: setup as Turns })
    const found = PAIR_CASES[hand].get(pairSpots(view, hand).join())
    if (!found) return []
    const pair = name(view.center('F'), view.center(beside(hand)))
    const pieces = [[WHITE, view.center('F'), view.center(beside(hand))], [view.center('F'), view.center(beside(hand))]].map(pieceKey)
    const lesson = visualLesson(1, {
      goal: `Encaixe o par ${pair}`,
      find: `Encontre o par ${pair}`,
      place: `O par entra na frente, à ${hand}. Deixe assim: ${describePair(view, hand)}.`,
      formula: `É o caso ${found.number} do F2L. A fórmula junta as duas peças e as encaixa nos lugares marcados.`,
      marks: pieces.map((piece) => ({ piece })),
      slots: pieces,
    })
    return [(h) => { hold(h, i, hand); h.formula(found.formula, lesson, setup) }]
  }))))
}

/** Tira de um lugar as peças de outro par, com o começo das fórmulas mais simples. */
const releaseOptions = (hands: Hands): Option[] => SIDES.flatMap((_, i) => (paired(hands, i) ? [] : HANDS.flatMap((hand) => [0, 1, 2, 3].map((setup): Option => {
  const view = new Hands(hands.state)
  hold(view, i, hand)
  const place = hand === 'direita' ? 0 : 3
  const lesson = visualLesson(1, {
    goal: 'Solte as peças presas',
    find: 'Encontre as peças presas',
    seen: 'Nenhum par pode entrar ainda: há peças no lugar de outras.',
    place: `Segure o cubo com as peças em destaque na frente, à ${hand}.`,
    formula: 'Tire-as de lá com esta fórmula. Depois cada uma entra com o par dela.',
    marks: [BOTTOM_CORNERS[place]!, MIDDLE_EDGES[place]!].map((stickers) => ({ piece: pieceKey(view.colors(stickers)) })),
  })
  return (h) => { hold(h, i, hand); h.formula(F2L[hand === 'direita' ? 0 : 1]![0], lesson, setup) }
}))))

const apply = (hands: Hands, option: Option) => {
  const copy = hands.copy()
  option(copy)
  return copy
}
const cheapest = (options: readonly Hands[]) => options.reduce((a, b) => (cost(b) < cost(a) ? b : a))

/** Quantas maneiras de soltar peças vale a pena seguir até o fim. */
const RELEASES = 3
/** Experimenta os pares em todas as ordens e devolve a mais curta. */
function allPairs(hands: Hands, releases = 0): Hands {
  if (SIDES.every((_, i) => paired(hands, i))) return hands
  const options = pairOptions(hands)
  if (options.length > 0) return cheapest(options.map((option) => allPairs(apply(hands, option), releases)))
  if (releases > 4) throw new Error('Os pares do F2L não avançaram.')
  const released = releaseOptions(hands).map((option) => apply(hands, option))
  /** Compara pelo primeiro par que cada uma permite. */
  const ranked = released.map((h) => {
    const next = pairOptions(h)
    return { h, value: next.length > 0 ? cost(cheapest(next.map((option) => apply(h, option)))) : Infinity }
  }).sort((a, b) => a.value - b.value)
  return cheapest(ranked.slice(0, RELEASES).map(({ h }) => allPairs(h, releases + 1)))
}

const pairs = (hands: Hands) => hands.become(allPairs(hands))

// ---------- Etapas 3 e 4: última camada ----------

const TOP_FACE = [0, 1, 2, 3, 4, 5, 6, 7, 8]
/** Adesivos de cima das faces laterais, em volta do cubo. */
const RIM = SIDES.flatMap((_, i) => [TOP_CORNERS[(i + 3) % 4]![2]!, TOP_EDGES[i]![1]!, TOP_CORNERS[i]![1]!])

const orientation = (state: string) => [...TOP_FACE, ...RIM].map((i) => (state[i] === YELLOW ? 1 : 0)).join('')
/** Como as cores se seguem em volta do cubo. Girar a camada de cima no fim não muda isto. */
function permutation(hands: Hands) {
  const order = SIDES.map((s) => hands.center(s))
  const place = (i: number) => order.indexOf(hands.state[i] as Face)
  return RIM.map((i) => (place(i) - place(RIM[0]!) + 4) % 4).join('')
}

interface LastLayerCase { readonly formula: string; readonly name: string; readonly number: number; readonly state: string }
const casesOf = (list: typeof OLL, key: (state: string) => string): ReadonlyMap<string, LastLayerCase> =>
  new Map(list.map(([formula, title], i) => { const state = before(formula); return [key(state), { formula, name: title, number: i + 1, state }] }))
const OLL_CASES = casesOf(OLL, orientation)
const PLL_CASES = casesOf(PLL, (state) => permutation(new Hands(state)))
const PERMUTED = permutation(new Hands(READY))

/** O desenho dos meios amarelos em cima, do jeito que o cubo está na mão. */
function drawing(state: string) {
  const [front, right, back, left] = TOP_EDGES.map(([top]) => state[top!] === YELLOW)
  if (front && right && back && left) return 'A cruz amarela já está pronta'
  if (left && right) return 'O amarelo forma uma linha deitada'
  if (front && back) return 'O amarelo forma uma linha em pé'
  if (!front && !right && !back && !left) return 'Dos meios, nenhum está com o amarelo para cima'
  return `O amarelo forma um L, com as pontas ${back ? 'atrás' : 'na frente'} e à ${left ? 'esquerda' : 'direita'}`
}

/** O que troca de lugar num caso de PLL. */
function moving({ state }: LastLayerCase) {
  const colors = SIDES.map((s) => state[centerIndex(s)])
  /** Se as peças seguem a ordem das cores em volta do cubo, nem que falte girar a camada de cima. */
  const inOrder = (pieces: readonly (readonly number[])[]) =>
    new Set(pieces.map((piece, i) => (colors.indexOf(state[piece[1]!]) - i + 4) % 4)).size === 1
  if (inOrder(TOP_CORNERS)) return 'As quinas já combinam entre si: só os meios trocam de lugar'
  if (inOrder(TOP_EDGES)) return 'Os meios já combinam entre si: só as quinas trocam de lugar'
  return 'Quinas e meios trocam de lugar'
}

/** Cada jeito de segurar o cubo e girar a camada de cima em que uma fórmula serve. */
function lastLayerOptions(hands: Hands, find: (view: Hands) => LastLayerCase | undefined, lessonFor: (found: LastLayerCase, view: Hands) => Lesson): Option[] {
  return [0, 1, 2, 3].flatMap((front) => [0, 1, 2, 3].flatMap((setup): Option[] => {
    const view = new Hands(hands.state)
    view.face(front)
    if (setup > 0) view.state = applyMove(view.state, { base: 'U', turns: setup as Turns })
    const found = find(view)
    if (!found) return []
    const lesson = lessonFor(found, view)
    return [(h) => { h.face(front); h.formula(found.formula, lesson, setup) }]
  }))
}

/** PLL e o ajuste final da camada de cima. */
function permute(hands: Hands) {
  const align = (h: Hands) => {
    const marks = TOP_CORNERS.map((stickers) => ({ piece: pieceKey(h.colors(stickers)) }))
    const corner = h.state[TOP_CORNERS[0]![1]!]
    h.turn('U', -SIDES.findIndex((s) => h.center(s) === corner), visualLesson(3, {
      goal: 'Alinhe a camada de cima',
      find: 'Olhe a camada de cima',
      seen: 'As peças já estão na ordem certa.',
      place: 'Gire a camada de cima até as cores combinarem com os centros.',
      marks,
    }))
  }
  if (permutation(hands) === PERMUTED) { align(hands); return }
  const options = lastLayerOptions(hands, (view) => PLL_CASES.get(permutation(view)), (found, view) => visualLesson(3, {
    goal: 'Leve as últimas peças para o lugar',
    find: 'Olhe as cores dos lados, em cima',
    seen: `PLL ${found.number}, caso ${found.name}. ${moving(found)}.`,
    place: 'Deixe o cubo como na tela: a fórmula depende do lado que fica na frente.',
    formula: 'A fórmula troca as peças em destaque de lugar, sem mexer no que já está pronto.',
    marks: [...TOP_CORNERS, ...TOP_EDGES].filter((stickers) => stickers.some((i) => found.state[i] !== READY[i]))
      .map((stickers) => ({ piece: pieceKey(view.colors(stickers)) })),
  }))
  shortest(hands, options.map((option) => (h) => { option(h); align(h) }), cost)
}

/** OLL seguido do PLL: a forma de segurar no primeiro muda o que falta no segundo. */
function lastLayer(hands: Hands) {
  if (orientation(hands.state) === orientation(READY)) { permute(hands); return }
  const options = lastLayerOptions(hands, (view) => OLL_CASES.get(orientation(view.state)), (found, view) => visualLesson(2, {
    goal: 'Deixe a face de cima toda amarela',
    find: 'Olhe o desenho amarelo em cima',
    seen: `OLL ${found.number}, caso ${found.name}.`,
    place: `Deixe o desenho como na tela. ${drawing(view.state)}.`,
    formula: 'Esta fórmula vira de uma vez todas as peças que faltam.',
    marks: [...TOP_CORNERS, ...TOP_EDGES].map((stickers) => ({ piece: pieceKey(view.colors(stickers)), color: YELLOW })),
  }))
  shortest(hands, options.map((option) => (h) => { option(h); permute(h) }), cost)
}

/** Resolve pelo CFOP. Os giros saem escritos pela cor do centro, cada um com a sua lição. */
export function solveCfop(state: string): GuidedMove[] {
  if (isSolved(state)) return []
  const hands = new Hands(state)
  for (const stage of [cross, pairs, lastLayer]) stage(hands)
  if (!isSolved(hands.state)) throw new Error('O CFOP devolveu uma solução incorreta.')
  const turns = merge(hands.turns)
  // A virada que fecha uma fórmula só serve para continuar: com o cubo pronto, não é preciso.
  while (turns.length > 0 && isRotation(turns.at(-1)!)) turns.pop()
  return turns
}
