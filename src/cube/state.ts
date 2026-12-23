import { FACES, centerIndex, type Face } from './geometry'

/**
 * O estado é uma string de 54 letras: em cada posição, a face cujo centro tem
 * aquela cor. '?' marca um adesivo ainda não lido.
 */
export const SOLVED = FACES.map((f) => f.repeat(9)).join('')
export const UNKNOWN = '?'

/** Verdadeiro se cada face tem uma cor só, em qualquer posição do cubo inteiro. */
export const isSolved = (state: string) =>
  FACES.every((_, f) => {
    const face = state.slice(f * 9, f * 9 + 9)
    return face[0] !== UNKNOWN && face === face[0]!.repeat(9)
  })

/**
 * Renomeia as cores para que cada centro volte a ter a letra da face em que está.
 * Necessário depois de girar o cubo inteiro (x, y, z).
 */
export function normalize(state: string): string {
  const names = new Map<string, Face>(FACES.map((f) => [state[centerIndex(f)]!, f]))
  if (names.size !== 6 || names.has(UNKNOWN)) throw new Error('Os seis centros precisam ter cores diferentes.')
  return [...state].map((c) => names.get(c) ?? UNKNOWN).join('')
}
