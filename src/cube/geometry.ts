/**
 * Geometria dos 54 adesivos. É a base de tudo: os movimentos, as rotações do
 * cubo inteiro e o modelo 3D derivam destas posições.
 *
 * Eixos: +x = direita, +y = cima, +z = frente (na direção de quem segura).
 * Índices na ordem de Kociemba: U 0-8, R 9-17, F 18-26, D 27-35, L 36-44, B 45-53.
 */
export const FACES = ['U', 'R', 'F', 'D', 'L', 'B'] as const
export type Face = (typeof FACES)[number]
export type Vec3 = readonly [number, number, number]

export interface Sticker {
  readonly index: number
  readonly face: Face
  readonly row: number
  readonly col: number
  /** Posição da pecinha, com coordenadas em {-1, 0, 1}. */
  readonly pos: Vec3
  readonly normal: Vec3
}

export const NORMALS: Record<Face, Vec3> = {
  U: [0, 1, 0],
  R: [1, 0, 0],
  F: [0, 0, 1],
  D: [0, -1, 0],
  L: [-1, 0, 0],
  B: [0, 0, -1],
}

export const OPPOSITE: Record<Face, Face> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' }

function position(face: Face, r: number, c: number): Vec3 {
  switch (face) {
    case 'U': return [c - 1, 1, r - 1]
    case 'R': return [1, 1 - r, 1 - c]
    case 'F': return [c - 1, 1 - r, 1]
    case 'D': return [c - 1, -1, 1 - r]
    case 'L': return [-1, 1 - r, c - 1]
    case 'B': return [1 - c, 1 - r, -1]
  }
}

export const STICKERS: readonly Sticker[] = FACES.flatMap((face, f) =>
  Array.from({ length: 9 }, (_, i): Sticker => {
    const row = Math.floor(i / 3)
    const col = i % 3
    return { index: f * 9 + i, face, row, col, pos: position(face, row, col), normal: NORMALS[face] }
  }),
)

const key = (pos: Vec3, normal: Vec3) => `${pos.join()}|${normal.join()}`
const BY_KEY = new Map(STICKERS.map((s) => [key(s.pos, s.normal), s.index]))

export function stickerAt(pos: Vec3, normal: Vec3): number {
  const index = BY_KEY.get(key(pos, normal))
  if (index === undefined) throw new Error(`Não há adesivo em ${key(pos, normal)}`)
  return index
}

export const centerIndex = (face: Face) => FACES.indexOf(face) * 9 + 4
export const faceOfIndex = (index: number) => FACES[Math.floor(index / 9)]!
