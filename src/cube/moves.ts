import { STICKERS, stickerAt, type Vec3 } from './geometry'

export const FACE_TURNS = ['U', 'R', 'F', 'D', 'L', 'B'] as const
export const ROTATIONS = ['x', 'y', 'z'] as const
/** Giros que levam a camada do meio, e com ela os centros: duas camadas juntas (Rw, Fw) ou só a do meio (M, S). */
export const INNER_TURNS = ['Rw', 'Fw', 'M', 'S'] as const
export type InnerTurn = (typeof INNER_TURNS)[number]
export type MoveBase = (typeof FACE_TURNS)[number] | (typeof ROTATIONS)[number] | InnerTurn
/** 1 = 90° horário, 2 = 180°, 3 = 90° anti-horário (visto de fora da face). */
export type Turns = 1 | 2 | 3

export interface Move {
  readonly base: MoveBase
  readonly turns: Turns
}

interface MoveGeometry {
  /** Eixo: 0 = x, 1 = y, 2 = z. */
  readonly axis: 0 | 1 | 2
  /** Camadas que giram, como coordenadas nesse eixo. */
  readonly layers: readonly number[]
  /** Sinal do ângulo de um giro horário em torno do eixo positivo. */
  readonly sign: 1 | -1
}

export const MOVE_GEOMETRY: Record<MoveBase, MoveGeometry> = {
  R: { axis: 0, layers: [1], sign: -1 },
  L: { axis: 0, layers: [-1], sign: 1 },
  U: { axis: 1, layers: [1], sign: -1 },
  D: { axis: 1, layers: [-1], sign: 1 },
  F: { axis: 2, layers: [1], sign: -1 },
  B: { axis: 2, layers: [-1], sign: 1 },
  Rw: { axis: 0, layers: [0, 1], sign: -1 },
  Fw: { axis: 2, layers: [0, 1], sign: -1 },
  // Seguem o sentido da esquerda e o da frente.
  M: { axis: 0, layers: [0], sign: 1 },
  S: { axis: 2, layers: [0], sign: -1 },
  x: { axis: 0, layers: [-1, 0, 1], sign: -1 },
  y: { axis: 1, layers: [-1, 0, 1], sign: -1 },
  z: { axis: 2, layers: [-1, 0, 1], sign: -1 },
}

/** Gira +90° (regra da mão direita) em torno de um eixo. */
function rotate90([x, y, z]: Vec3, axis: 0 | 1 | 2): Vec3 {
  // `0 - n` evita -0, que quebraria a comparação das chaves.
  if (axis === 0) return [x, 0 - z, y]
  if (axis === 1) return [z, y, 0 - x]
  return [0 - y, x, z]
}

/** perm[destino] = origem */
type Permutation = readonly number[]

function quarterTurn(base: MoveBase): Permutation {
  const { axis, layers, sign } = MOVE_GEOMETRY[base]
  const perm = STICKERS.map((s) => s.index)
  for (const s of STICKERS) {
    if (!layers.includes(s.pos[axis])) continue
    let { pos, normal } = s
    for (let i = 0; i < (sign === 1 ? 1 : 3); i++) {
      pos = rotate90(pos, axis)
      normal = rotate90(normal, axis)
    }
    perm[stickerAt(pos, normal)] = s.index
  }
  return perm
}

const PERMUTATIONS = new Map<string, Permutation>()
for (const base of [...FACE_TURNS, ...INNER_TURNS, ...ROTATIONS]) {
  const one = quarterTurn(base)
  const two = one.map((i) => one[i]!)
  const three = two.map((i) => one[i]!)
  PERMUTATIONS.set(`${base}1`, one).set(`${base}2`, two).set(`${base}3`, three)
}

export function applyMove(state: string, { base, turns }: Move): string {
  return PERMUTATIONS.get(`${base}${turns}`)!.map((i) => state[i]).join('')
}

export const applyMoves = (state: string, moves: readonly Move[]) => moves.reduce(applyMove, state)

export function parseMoves(text: string): Move[] {
  return text.trim().split(/\s+/).filter(Boolean).map((token) => {
    const match = /^(Rw|Fw|[URFDLBMSxyz])(2'?|'|’)?$/.exec(token)
    if (!match) throw new Error(`Movimento desconhecido: "${token}"`)
    const suffix = match[2]
    const turns: Turns = !suffix ? 1 : suffix.startsWith('2') ? 2 : 3
    return { base: match[1] as MoveBase, turns }
  })
}

export const formatMove = ({ base, turns }: Move) => base + (turns === 1 ? '' : turns === 2 ? '2' : "'")
export const formatMoves = (moves: readonly Move[]) => moves.map(formatMove).join(' ')

export const invertMove = ({ base, turns }: Move): Move => ({ base, turns: (4 - turns) as Turns })
export const invertMoves = (moves: readonly Move[]) => moves.map(invertMove).reverse()

export const isRotation = ({ base }: Move) => base === 'x' || base === 'y' || base === 'z'
export const isInner = ({ base }: Move) => (INNER_TURNS as readonly string[]).includes(base)
/** Depois dele, outra cor está em cima ou na frente. */
export const movesCenters = (move: Move) => isRotation(move) || isInner(move)

/**
 * O mesmo giro visto pelos centros, que não saem do lugar entre si: as faces que
 * giraram e quanto o cubo inteiro virou. Rw, por exemplo, é L com o cubo virado em x.
 */
export function splitInner({ base, turns }: Move): { readonly faces: readonly Move[]; readonly rotation: Move } {
  const back = (4 - turns) as Turns
  switch (base) {
    case 'Rw': return { faces: [{ base: 'L', turns }], rotation: { base: 'x', turns } }
    case 'Fw': return { faces: [{ base: 'B', turns }], rotation: { base: 'z', turns } }
    case 'M': return { faces: [{ base: 'L', turns: back }, { base: 'R', turns }], rotation: { base: 'x', turns: back } }
    case 'S': return { faces: [{ base: 'F', turns: back }, { base: 'B', turns }], rotation: { base: 'z', turns } }
    default: throw new Error(`${base} não leva a camada do meio.`)
  }
}
