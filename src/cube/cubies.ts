import type { Face } from './geometry'

/** Adesivos de cada canto, em sentido horário, começando por U ou D. */
export const CORNER_STICKERS = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
] as const
export const CORNER_NAMES = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'] as const

/** Adesivos de cada meio; o primeiro é o de referência da orientação. */
export const EDGE_STICKERS = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
] as const
export const EDGE_NAMES = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'] as const

/** Peças em cada posição, com orientação. piece = -1 quando as cores não formam uma peça real. */
export interface Placed {
  readonly piece: number
  readonly orientation: number
}

export function readCorner(state: string, slot: number): Placed {
  const colors = CORNER_STICKERS[slot]!.map((i) => state[i]!)
  for (let o = 0; o < 3; o++) {
    const name = colors[o]! + colors[(o + 1) % 3]! + colors[(o + 2) % 3]!
    const piece = (CORNER_NAMES as readonly string[]).indexOf(name)
    if (piece >= 0) return { piece, orientation: o }
  }
  return { piece: -1, orientation: 0 }
}

export function readEdge(state: string, slot: number): Placed {
  const [a, b] = EDGE_STICKERS[slot]!.map((i) => state[i]!) as [string, string]
  const names = EDGE_NAMES as readonly string[]
  if (names.includes(a + b)) return { piece: names.indexOf(a + b), orientation: 0 }
  return { piece: names.indexOf(b + a), orientation: 1 }
}

export const readCorners = (state: string) => CORNER_NAMES.map((_, i) => readCorner(state, i))
export const readEdges = (state: string) => EDGE_NAMES.map((_, i) => readEdge(state, i))

/** Monta a string de 54 letras a partir das peças. O inverso de readCorners/readEdges. */
export function buildState(corners: readonly Placed[], edges: readonly Placed[]): string {
  const out: string[] = Array(54)
  ;(['U', 'R', 'F', 'D', 'L', 'B'] satisfies Face[]).forEach((f, i) => (out[i * 9 + 4] = f))
  corners.forEach(({ piece, orientation }, slot) =>
    CORNER_STICKERS[slot]!.forEach((_, k) => {
      out[CORNER_STICKERS[slot]![(k + orientation) % 3]!] = CORNER_NAMES[piece]![k]!
    }),
  )
  edges.forEach(({ piece, orientation }, slot) =>
    EDGE_STICKERS[slot]!.forEach((_, k) => {
      out[EDGE_STICKERS[slot]![(k + orientation) % 2]!] = EDGE_NAMES[piece]![k]!
    }),
  )
  return out.join('')
}

/** Paridade de uma permutação: 0 = par, 1 = ímpar. */
export function parity(perm: readonly number[]): 0 | 1 {
  let swaps = 0
  for (let i = 0; i < perm.length; i++)
    for (let j = i + 1; j < perm.length; j++) if (perm[i]! > perm[j]!) swaps++
  return (swaps % 2) as 0 | 1
}
