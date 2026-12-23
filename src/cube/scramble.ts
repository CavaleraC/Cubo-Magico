import { buildState, parity } from './cubies'
import { FACE_TURNS, type Move, type Turns } from './moves'

export type Random = () => number

/** Gerador com semente, para que um teste que falhe possa ser repetido. */
export function seededRandom(seed: number): Random {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const below = (n: number, random: Random) => Math.floor(random() * n)

/** Embaralhamento por giros, sem repetir face nem fazer sequências como R L R. */
export function randomMoves(length = 25, random: Random = Math.random): Move[] {
  const moves: Move[] = []
  while (moves.length < length) {
    const base = FACE_TURNS[below(6, random)]!
    const axis = (b: string) => FACE_TURNS.indexOf(b as Move['base'] & (typeof FACE_TURNS)[number]) % 3
    const last = moves.at(-1)
    const previous = moves.at(-2)
    if (last?.base === base) continue
    if (previous?.base === base && last && axis(last.base) === axis(base)) continue
    moves.push({ base, turns: (1 + below(3, random)) as Turns })
  }
  return moves
}

function shuffled(n: number, random: Random): number[] {
  const a = Array.from({ length: n }, (_, i) => i)
  for (let i = n - 1; i > 0; i--) {
    const j = below(i + 1, random)
    ;[a[i], a[j]] = [a[j]!, a[i]!]
  }
  return a
}

/** Estado uniforme entre todos os 4,3 × 10^19 possíveis. */
export function randomState(random: Random = Math.random): string {
  const cp = shuffled(8, random)
  const ep = shuffled(12, random)
  if (parity(cp) !== parity(ep)) [ep[0], ep[1]] = [ep[1]!, ep[0]!]
  const orient = (n: number, mod: number) => {
    const o = Array.from({ length: n - 1 }, () => below(mod, random))
    const sum = o.reduce((s, v) => s + v, 0)
    return [...o, (mod - (sum % mod)) % mod]
  }
  const co = orient(8, 3)
  const eo = orient(12, 2)
  return buildState(
    cp.map((piece, i) => ({ piece, orientation: co[i]! })),
    ep.map((piece, i) => ({ piece, orientation: eo[i]! })),
  )
}
