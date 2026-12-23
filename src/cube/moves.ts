import { STICKERS, stickerAt, type Vec3 } from './geometry'

export const FACE_TURNS = ['U', 'R', 'F', 'D', 'L', 'B'] as const
export const ROTATIONS = ['x', 'y', 'z'] as const
export type MoveBase = (typeof FACE_TURNS)[number] | (typeof ROTATIONS)[number]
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
for (const base of [...FACE_TURNS, ...ROTATIONS]) {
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
    const match = /^([URFDLBxyz])(2'?|'|’)?$/.exec(token)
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
