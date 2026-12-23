import { CORNER_STICKERS, EDGE_STICKERS } from '../cube/cubies'
import { FACES, STICKERS, centerIndex, faceOfIndex, type Face, type Vec3 } from '../cube/geometry'

/*
 * O que uma lição manda olhar. As peças são chamadas pelas cores, e os lugares
 * pelas cores dos centros em volta: assim valem em qualquer posição do cubo.
 */

/** Uma peça ou um lugar, pelas cores, sem importar a ordem. */
export const pieceKey = (colors: readonly string[]) => [...colors].sort().join('')

/** Uma peça em destaque, ou só o adesivo de uma cor dela. */
export interface Mark {
  readonly piece: string
  readonly color?: Face
}

const PIECES: readonly (readonly number[])[] = [...EDGE_STICKERS, ...CORNER_STICKERS]
const pieceOf = (state: string, key: string) =>
  PIECES.find((stickers) => pieceKey(stickers.map((i) => state[i]!)) === key) ?? []

/** Onde estão agora os adesivos em destaque. */
export const markedStickers = (state: string, marks: readonly Mark[]) =>
  marks.flatMap(({ piece, color }) => pieceOf(state, piece).filter((i) => !color || state[i] === color))

/** Os adesivos do lugar que fica entre os centros dessas cores. */
export function slotStickers(state: string, slot: string): readonly number[] {
  const faces = [...slot].map((color) => FACES.find((f) => state[centerIndex(f)] === color))
  return PIECES.find((stickers) => stickers.length === faces.length && stickers.every((i) => faces.includes(faceOfIndex(i)))) ?? []
}

const PLACES: readonly (readonly [Face, string])[] = [
  ['U', 'em cima'], ['D', 'embaixo'], ['F', 'na frente'], ['B', 'atrás'], ['R', 'à direita'], ['L', 'à esquerda'],
]
/** Onde uma peça está para quem segura o cubo. Ex.: "em cima, atrás, à direita". */
export function describePlace(state: string, piece: string) {
  const faces = pieceOf(state, piece).map(faceOfIndex)
  return PLACES.filter(([face]) => faces.includes(face)).map(([, text]) => text).join(', ')
}

/** De onde se olha o cubo. A frente em destaque, com um pouco da direita e de cima: como ele está na mão. */
export const RIGHT_VIEW: Vec3 = [0.62, 0.6, 1]
export const LEFT_VIEW: Vec3 = [-0.62, 0.6, 1]
/** Para acompanhar os giros, a frente continua sendo a frente. */
const FRONT_VIEWS = [RIGHT_VIEW, LEFT_VIEW]
/** Para achar uma peça vale dar a volta no cubo. As mais próximas da visão comum vêm primeiro. */
const ALL_VIEWS: readonly Vec3[] = [
  ...FRONT_VIEWS, [0.62, -0.6, 1], [-0.62, -0.6, 1], [0.62, 0.6, -1], [-0.62, 0.6, -1], [0.62, -0.6, -1], [-0.62, -0.6, -1],
]

/** A visão que mostra mais desses adesivos; entre iguais, a primeira. */
export function viewFor(stickers: readonly number[], around = false): Vec3 {
  const shown = (view: Vec3) => stickers.filter((i) => STICKERS[i]!.normal.reduce((sum, n, axis) => sum + n * view[axis]!, 0) > 0).length
  return (around ? ALL_VIEWS : FRONT_VIEWS).reduce((a, b) => (shown(b) > shown(a) ? b : a))
}
