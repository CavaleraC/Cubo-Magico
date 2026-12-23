import { CORNER_NAMES, CORNER_STICKERS, EDGE_NAMES, EDGE_STICKERS } from '../cube/cubies'
import { FACES, faceOfIndex, type Face } from '../cube/geometry'
import { applyMove, applyMoves, parseMoves, type Move, type Turns } from '../cube/moves'
import { isPossible } from '../cube/validate'

/** Quantos quartos de volta, em sentido horário, a face aparece girada na imagem. */
export type Turn = 0 | 1 | 2 | 3

/** Símbolo próprio para cada adesivo: revela para onde cada um vai numa rotação. */
const FIRST = 0x4e00
const encode = (indices: readonly number[]) => String.fromCharCode(...indices.map((i) => FIRST + i))
const decode = (labels: string) => [...labels].map((c) => c.charCodeAt(0) - FIRST)
const IDENTITY = Array.from({ length: 54 }, (_, i) => i)

/** Adesivo (na ordem padrão) que está em cada posição do cubo como ele está sendo segurado. */
export type Holding = readonly number[]

const turnCells = (cells: readonly number[]) => cells.map((_, i) => cells[(2 - (i % 3)) * 3 + Math.floor(i / 3)]!)

/** Adesivo visto em cada célula da imagem quando a face aparece girada. */
export const SEEN_CELLS: Record<Face, readonly (readonly number[])[]> = Object.fromEntries(FACES.map((face, f) => {
  const turns = [IDENTITY.slice(f * 9, f * 9 + 9)]
  for (let i = 0; i < 3; i++) turns.push(turnCells(turns[i]!))
  return [face, turns]
})) as unknown as Record<Face, readonly (readonly number[])[]>

export const rotateHolding = (holding: Holding, move: Move): Holding => decode(applyMove(encode(holding), move))

/** As 24 posições do cubo inteiro, indexadas pelo que a câmera vê na frente. */
const HOLDINGS = new Map<string, Holding>()
for (const tilt of ['', 'x', 'x2', "x'", 'z', "z'"])
  for (const spin of ['', 'z', 'z2', "z'"])
    for (const turn of ['', 'y', 'y2', "y'"]) {
      const holding = decode(applyMoves(encode(IDENTITY), parseMoves(`${tilt} ${turn} ${spin}`)))
      HOLDINGS.set(holding.slice(18, 27).join(), holding)
    }

/** Como o cubo está diante da câmera, se ela vê `face` com esse giro. */
export const holdingFor = (face: Face, turn: Turn): Holding => HOLDINGS.get(SEEN_CELLS[face][turn]!.join())!

/** Como está sendo segurado um cubo visto em `state`, pelos centros. */
export function holdingOf(state: string): Holding {
  for (const holding of HOLDINGS.values())
    if (FACES.every((_, f) => FACES[Math.floor(holding[f * 9 + 4]! / 9)] === state[f * 9 + 4])) return holding
  throw new Error('Os centros não formam um cubo.')
}

export const frontOf = (holding: Holding): { face: Face; turn: Turn } => {
  const face = faceOfIndex(holding[22]!)
  const key = holding.slice(18, 27).join()
  return { face, turn: SEEN_CELLS[face].findIndex((cells) => cells.join() === key) as Turn }
}

const HAND_TURNS = parseMoves("y y' x x' y2")
/** A virada mais simples que traz `face` para a frente da câmera. */
export function rotationTo(holding: Holding, face: Face): Move | null {
  if (faceOfIndex(holding[22]!) === face) return null
  return HAND_TURNS.find((move) => faceOfIndex(rotateHolding(holding, move)[22]!) === face)!
}

/** A câmera de frente para a pessoa vê o lado oposto do cubo. */
export const seenByUser = (holding: Holding, cameraFacesUser: boolean): Holding =>
  cameraFacesUser ? rotateHolding(holding, { base: 'y', turns: 2 as Turns }) : holding

/** Mostra um estado (na ordem padrão) como o cubo está sendo segurado. */
export const viewState = (state: string, holding: Holding) => holding.map((i) => state[i]).join('')

export interface Layout {
  readonly state: string
  readonly turns: Record<Face, Turn>
}
export interface Assembly {
  /** Todas as peças existem e o cubo pode ser resolvido. */
  readonly possible: boolean
  /**
   * Cubos diferentes que explicam as mesmas fotos, do mais próximo dos giros
   * supostos ao mais distante. Quase sempre é um só; cubos pouco embaralhados
   * podem ter vários. Se nada encaixa, traz só o melhor palpite.
   */
  readonly layouts: readonly [Layout, ...Layout[]]
}

const code = (letter: string) => FACES.indexOf(letter as Face)
const CORNER_PIECE = new Int8Array(216).fill(-1)
CORNER_NAMES.forEach((name, piece) => {
  const [a, b, c] = [...name].map(code) as [number, number, number]
  for (const [p, q, r] of [[a, b, c], [b, c, a], [c, a, b]] as const) CORNER_PIECE[p * 36 + q * 6 + r] = piece
})
const EDGE_PIECE = new Int8Array(36).fill(-1)
EDGE_NAMES.forEach((name, piece) => {
  const [a, b] = [...name].map(code) as [number, number]
  EDGE_PIECE[a * 6 + b] = EDGE_PIECE[b * 6 + a] = piece
})

/**
 * Descobre como cada face estava girada quando foi lida. As peças reais só se
 * encaixam de um jeito, então basta testar as 4^6 combinações e ficar com a que
 * forma mais peças verdadeiras. `seen` traz as letras de cada face como aparecem
 * na imagem; `assumed` desempata.
 */
export function assemble(seen: Record<Face, readonly string[]>, assumed: Record<Face, Turn>): Assembly {
  const painted = FACES.map((face) =>
    SEEN_CELLS[face].map((cells) => {
      const colors = new Uint8Array(54)
      cells.forEach((sticker, i) => { colors[sticker] = code(seen[face][i]!) })
      return colors
    }))
  const read = (turns: readonly number[], sticker: number) => {
    const f = Math.floor(sticker / 9)
    return painted[f]![turns[f]!]![sticker]!
  }
  const stateOf = (turns: readonly number[]) => IDENTITY.map((i) => FACES[read(turns, i)]).join('')
  const effort = (turns: readonly number[]) => turns.reduce((sum, turn, f) => {
    const difference = Math.abs(turn - assumed[FACES[f]!])
    return sum + Math.min(difference, 4 - difference)
  }, 0)

  let fewest = Infinity
  let candidates: number[][] = []
  for (let combination = 0; combination < 4096; combination++) {
    const turns = [0, 2, 4, 6, 8, 10].map((shift) => (combination >> shift) & 3)
    let wrong = 0
    let corners = 0
    let edges = 0
    for (const [a, b, c] of CORNER_STICKERS) {
      const piece = CORNER_PIECE[read(turns, a) * 36 + read(turns, b) * 6 + read(turns, c)]!
      if (piece < 0 || corners & (1 << piece)) wrong++
      else corners |= 1 << piece
    }
    for (const [a, b] of EDGE_STICKERS) {
      const piece = EDGE_PIECE[read(turns, a) * 6 + read(turns, b)]!
      if (piece < 0 || edges & (1 << piece)) wrong++
      else edges |= 1 << piece
      if (wrong > fewest) break
    }
    if (wrong > fewest) continue
    if (wrong < fewest) { fewest = wrong; candidates = [] }
    candidates.push(turns)
  }

  candidates.sort((p, q) => effort(p) - effort(q))
  const layout = (turns: readonly number[]): Layout => ({
    state: stateOf(turns),
    turns: Object.fromEntries(FACES.map((f, i) => [f, turns[i]])) as Record<Face, Turn>,
  })
  const distinct = new Map<string, Layout>()
  if (fewest === 0)
    for (const turns of candidates) {
      const option = layout(turns)
      if (!distinct.has(option.state) && isPossible(option.state)) distinct.set(option.state, option)
    }
  const [first, ...others] = distinct.values()
  return { possible: first !== undefined, layouts: [first ?? layout(candidates[0]!), ...others] }
}
