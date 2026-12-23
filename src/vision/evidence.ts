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
/** Tom de cada cor da tabela, em graus, ou -1 se ela é apagada demais para ter um tom confiável. */
const hues = new Int16Array(1 << 15)
const keyOf = (r: number, g: number, b: number) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)

export function familyMap({ data, width, height }: Pixels): Uint8Array {
  const out = new Uint8Array(width * height)
  for (let p = 0, i = 0; p < out.length; p++, i += 4) {
    const key = keyOf(data[i]!, data[i + 1]!, data[i + 2]!)
    if (table[key] === 255) {
      const rgb = [((key >> 10) & 31) * 8 + 4, ((key >> 5) & 31) * 8 + 4, (key & 31) * 8 + 4] as const
      table[key] = familyOf(...rgb)
      const [l, a, bb] = rgbToLab(rgb)
      const chroma = Math.hypot(a, bb)
      hues[key] = chroma > 20 && chroma / (l + 16) > 0.38 ? ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360 : -1
    }
    out[p] = table[key]!
  }
  return out
}

export interface Evidence {
  /** Casas com uma só cor, e cor de adesivo. */
  readonly cells: number
  /** Quantas delas só valem se parte do adesivo estiver sob um reflexo. */
  readonly glared: number
  /** Quanto o tom muda dentro de cada casa, em graus. Num adesivo é um só, mesmo com sombra; numa roupa, varia. */
  readonly drift: number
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
  /**
   * Quanto a cor salta entre `p` e `q`, descontado o que já vinha mudando dos
   * dois lados, em `before` e `after`. Num adesivo a cor muda de uma vez, na
   * borda; numa roupa sob a luz, muda aos poucos por toda parte.
   */
  const jump = (before: number, p: number, q: number, after: number, stretch: number) => {
    if (p < 0 || q < 0) return 0
    let largest = 0
    for (let k = 0; k < 3; k++) {
      const from = data[p * 4 + k]!, to = data[q * 4 + k]!
      const sign = to < from ? -1 : 1
      const drift = before < 0 || after < 0 ? 0 : Math.min((from - data[before * 4 + k]!) * sign, (data[after * 4 + k]! - to) * sign)
      const size = (to - from) * sign - Math.max(0, drift) * stretch
      if (size > largest) largest = size
    }
    return largest
  }
  /** Quanto `middle` é mais claro, ou mais escuro, do que os dois lados. Num degradê, fica entre eles. */
  const ridge = (p: number, middle: number, q: number) => {
    if (p < 0 || middle < 0 || q < 0) return 0
    let largest = 0
    for (let k = 0; k < 3; k++) {
      const a = data[middle * 4 + k]! - data[p * 4 + k]!, b = data[middle * 4 + k]! - data[q * 4 + k]!
      if (a * b > 0) largest = Math.max(largest, Math.min(Math.abs(a), Math.abs(b)))
    }
    return largest
  }

  let cells = 0
  let glared = 0
  let drift = 0
  const tones: number[] = []
  let purity = 0
  let seen = 0
  const counts = [0, 0, 0, 0, 0, 0, 0]
  for (let r = -1; r <= 1; r++)
    for (let c = -1; c <= 1; c++) {
      counts.fill(0)
      tones.length = 0
      let n = 0
      for (const v of INSIDE) for (const u of INSIDE) {
        // O meio do centro pode ter um logotipo.
        if (c === 0 && r === 0 && u === 0 && v === 0) continue
        const p = index(c + u, r + v)
        counts[p < 0 ? NONE : families[p]!]!++
        const tone = p < 0 ? -1 : hues[keyOf(data[p * 4]!, data[p * 4 + 1]!, data[p * 4 + 2]!)]!
        if (tone >= 0) tones.push(tone)
        n++
      }
      // Os extremos podem ser ruído ou a beira do adesivo.
      tones.sort((a, b) => a - b)
      if (tones.length >= 4) {
        const span = tones[tones.length - 2]! - tones[1]!
        drift += Math.min(span, 360 - span) / 9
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
        const at = (d: number) => index(c + dc * d, r + dr * d)
        const d = jump(at(0.33), at(0.13), at(-0.13), at(-0.33), 1.3)
        sides[side]! += Math.min(1, d / 30) / 9
      })
      for (const line of [-0.5, 0.5])
        for (const across of [true, false]) {
          const at = (d: number) => (across ? index(line + d, s) : index(s, line + d))
          const [p, q] = [at(-0.16), at(0.16)]
          // Entre cores iguais, a emenda é um risco; entre cores diferentes, um salto.
          seams += Math.min(1, Math.max(jump(at(-0.36), p, q, at(0.36), 1.6) / 40, ridge(p, at(0), q) / 14)) / 36
        }
    }
  const outline = (sides[0]! + sides[1]! + sides[2]! + sides[3]!) / 4
  let different = 0
  for (let k = 1; k < 6; k++) if (seen & (1 << k)) different++
  return { cells, glared, drift, outline, weakest: Math.min(...sides), seams, families: different, total: purity / 9 + outline * 1.2 + seams * 0.8 }
}
