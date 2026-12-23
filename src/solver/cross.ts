import { applyMove, FACE_TURNS, type Move, type Turns } from '../cube/moves'
import { BOTTOM_EDGES, MIDDLE_EDGES, TOP_EDGES } from './hands'

/*
 * O caminho mais curto para levar meios brancos ao lugar. Só importa onde está
 * o adesivo branco de cada um: o outro lado da peça vai junto.
 */

/** Posições em que o adesivo branco de um meio pode estar. */
export const EDGE_SPOTS = [...TOP_EDGES, ...MIDDLE_EDGES, ...BOTTOM_EDGES].flat()
const SPOTS = EDGE_SPOTS.length
export const CROSS_MOVES: readonly Move[] = FACE_TURNS.flatMap((base) => ([1, 2, 3] as Turns[]).map((turns) => ({ base, turns })))
const FAR = 127

export const encode = (spots: readonly number[]) => spots.reduce((code, spot) => code * SPOTS + spot, 0)
/** O lugar do branco de cada meio na cruz pronta, na ordem das faces laterais. */
export const CROSS_HOME = BOTTOM_EDGES.map(([white]) => EDGE_SPOTS.indexOf(white!))

let table: readonly (readonly number[])[] | null = null
/** Para onde cada giro leva cada posição. */
export function crossMoves() {
  if (table) return table
  const label = (i: number) => String.fromCharCode(200 + i)
  const labels = Array.from({ length: 54 }, (_, i) => label(i)).join('')
  return (table = CROSS_MOVES.map((move) => {
    const after = applyMove(labels, move)
    return EDGE_SPOTS.map((sticker) => EDGE_SPOTS.indexOf(after.indexOf(label(sticker))))
  }))
}

const known = new Map<number, Int8Array>()
/** Quantos giros faltam, de cada arranjo de alguns meios, até todos estarem em `home`. Calculado uma vez, no primeiro uso. */
export function crossDistances(home: readonly number[]): Int8Array {
  // Com 24 posições, um código só não diz quantos meios são: o 1 na frente separa os casos.
  const key = SPOTS ** home.length + encode(home)
  const found = known.get(key)
  if (found) return found
  const go = crossMoves()
  const distance = new Int8Array(SPOTS ** home.length).fill(FAR)
  distance[encode(home)] = 0
  let frontier: (readonly number[])[] = [home]
  for (let depth = 1; frontier.length > 0; depth++) {
    const next: (readonly number[])[] = []
    for (const spots of frontier)
      for (const to of go) {
        const reached = spots.map((spot) => to[spot]!)
        const code = encode(reached)
        if (distance[code] !== FAR) continue
        distance[code] = depth
        next.push(reached)
      }
    frontier = next
  }
  known.set(key, distance)
  return distance
}
