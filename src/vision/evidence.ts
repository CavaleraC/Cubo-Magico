import { rgbToLab } from './color'
import type { Lattice } from './detect'
import type { Pixels } from './sample'

/** Famílias de cor de um pixel. Vermelho e laranja contam juntos: aqui importa só se pode ser adesivo. */
export const NONE = 0, WARM = 1, YELLOW = 2, GREEN = 3, BLUE = 4, WHITE = 5
/** Claro, mas sem cor definida: pode ser o reflexo sobre um adesivo, ou pele. Sozinho não prova nada. */
export const PALE = 6

/** Pele, madeira e cabelo têm cor pouco pura ou são escuros; adesivos, não. */
function familyOf(r: number, g: number, b: number): number {
  const [l, a, bb] = rgbToLab([r, g, b])
  const chroma = Math.hypot(a, bb)
  const purity = chroma / (l + 16)
  const hue = ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360
  if (l > 48 && purity < 0.17) return WHITE
  const pale = l > 58 ? PALE : NONE
  if (chroma < 16) return pale
  if (hue > 15 && hue < 78) return purity > 0.68 ? WARM : pale
  if (hue >= 78 && hue < 118) return purity > 0.38 ? YELLOW : pale
  if (hue >= 118 && hue < 200) return purity > 0.22 ? GREEN : pale
  if (hue >= 225 && hue < 310) return purity > 0.35 ? BLUE : pale
  return pale
}

/** Tabela por cor, preenchida conforme o uso: a conta em Lab é cara para cada pixel. */
const table = new Uint8Array(1 << 15).fill(255)

export function familyMap({ data, width, height }: Pixels): Uint8Array {
  const out = new Uint8Array(width * height)
  for (let p = 0, i = 0; p < out.length; p++, i += 4) {
    const r = data[i]! >> 3, g = data[i + 1]! >> 3, b = data[i + 2]! >> 3
    const key = (r << 10) | (g << 5) | b
    if (table[key] === 255) table[key] = familyOf(r * 8 + 4, g * 8 + 4, b * 8 + 4)
    out[p] = table[key]!
  }
  return out
}

export interface Evidence {
  /** Casas com uma só cor, e cor de adesivo. */
  readonly cells: number
  /** Quantas delas só valem se parte do adesivo estiver sob um reflexo. */
  readonly glared: number
  /** Quanto do contorno da face aparece na imagem, de 0 a 1. */
  readonly outline: number
  /** O lado do contorno que menos aparece. */
  readonly weakest: number
  /** Quanto das divisões entre as peças aparece, de 0 a 1. */
  readonly seams: number
  readonly families: number
  readonly total: number
}

/** Fração do adesivo que precisa mostrar a cor para o resto poder ser reflexo. */
const GLARED = 0.3
const INSIDE = [-0.27, 0, 0.27]
const ALONG = [-0.25, 0, 0.25]

/** Mede quanto a imagem confirma que há uma face de cubo exatamente nesta grade. */
export function weigh({ data, width, height }: Pixels, families: Uint8Array, { center, right, down }: Lattice): Evidence {
  const index = (c: number, r: number) => {
    const x = Math.round(center.x + c * right.x + r * down.x)
    const y = Math.round(center.y + c * right.y + r * down.y)
    return x < 0 || y < 0 || x >= width || y >= height ? -1 : y * width + x
  }
  const difference = (p: number, q: number) => {
    if (p < 0 || q < 0) return 0
    const i = p * 4, j = q * 4
    return Math.max(Math.abs(data[i]! - data[j]!), Math.abs(data[i + 1]! - data[j + 1]!), Math.abs(data[i + 2]! - data[j + 2]!))
  }

  let cells = 0
  let glared = 0
  let purity = 0
  let seen = 0
  const counts = [0, 0, 0, 0, 0, 0, 0]
  for (let r = -1; r <= 1; r++)
    for (let c = -1; c <= 1; c++) {
      counts.fill(0)
      let n = 0
      for (const v of INSIDE) for (const u of INSIDE) {
        // O meio do centro pode ter um logotipo.
        if (c === 0 && r === 0 && u === 0 && v === 0) continue
        const p = index(c + u, r + v)
        counts[p < 0 ? NONE : families[p]!]!++
        n++
      }
      let best = 1
      for (let k = 2; k < 6; k++) if (counts[k]! > counts[best]!) best = k
      // Um reflexo deixa parte do adesivo esbranquiçada, e o resto na cor certa.
      let colored = 1
      for (let k = 2; k < 5; k++) if (counts[k]! > counts[colored]!) colored = k
      const tinted = counts[colored]! >= n * GLARED
      if (tinted) best = colored
      const own = counts[best]! / n
      const share = (counts[best]! + (tinted ? counts[WHITE]! + counts[PALE]! : 0)) / n
      purity += own * 0.5 + share * 0.5
      if (share >= 0.7) {
        cells++
        seen |= 1 << best
        if (own < 0.7) glared++
      }
    }

  const sides = [0, 0, 0, 0]
  let seams = 0
  for (let k = -1; k <= 1; k++)
    for (const t of ALONG) {
      const s = k + t
      const edges = [[s, -1.5, 0, 1], [s, 1.5, 0, -1], [-1.5, s, 1, 0], [1.5, s, -1, 0]] as const
      edges.forEach(([c, r, dc, dr], side) => {
        const d = difference(index(c + dc * 0.13, r + dr * 0.13), index(c - dc * 0.13, r - dr * 0.13))
        sides[side]! += Math.min(1, d / 30) / 9
      })
      for (const line of [-0.5, 0.5])
        for (const across of [true, false]) {
          const at = (d: number) => (across ? index(line + d, s) : index(s, line + d))
          const middle = at(0)
          // Emenda da mesma cor: um risco mais claro ou escuro que os dois lados.
          const step = difference(at(-0.16), at(0.16))
          const ridge = Math.min(difference(middle, at(-0.16)), difference(middle, at(0.16)))
          seams += Math.min(1, Math.max(step / 40, ridge / 14)) / 36
        }
    }
  const outline = (sides[0]! + sides[1]! + sides[2]! + sides[3]!) / 4
  let different = 0
  for (let k = 1; k < 6; k++) if (seen & (1 << k)) different++
  return { cells, glared, outline, weakest: Math.min(...sides), seams, families: different, total: purity / 9 + outline * 1.2 + seams * 0.8 }
}
