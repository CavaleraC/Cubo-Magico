import { rgbToLab } from './color'
import type { Lattice, Point } from './detect'
import type { Pixels } from './sample'

/** Famílias de cor de um pixel. Vermelho e laranja contam juntos: aqui importa só se pode ser adesivo. */
export const NONE = 0, WARM = 1, YELLOW = 2, GREEN = 3, BLUE = 4, WHITE = 5
/** Claro, mas sem cor definida: pode ser o reflexo sobre um adesivo, ou pele. Sozinho não prova nada. */
export const PALE = 6

/** Até este tom, em graus, um adesivo vermelho sob a luz de uma janela pode chegar. */
const MAGENTA = 340
/** Abaixo deste tom, o vermelho só muda por causa do reflexo: a diferença conta menos. */
const PURE_RED = 32
const REFLECTED = 0.3

/** Pele, madeira e cabelo têm cor pouco pura ou são escuros; adesivos, não. */
function familyOf(r: number, g: number, b: number): number {
  const [l, a, bb] = rgbToLab([r, g, b])
  const chroma = Math.hypot(a, bb)
  const purity = chroma / (l + 16)
  const hue = ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360
  // Contra uma janela, o branco na sombra fica azulado.
  if (l > 48 && purity < (hue > 200 && hue < 330 ? 0.3 : 0.17)) return WHITE
  const pale = l > 58 ? PALE : NONE
  if (chroma < 16) return pale
  // A luz fria de uma janela puxa o vermelho para o magenta, abaixo de 0 grau.
  if (hue > MAGENTA || hue < 78) return purity > 0.62 ? WARM : pale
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

function fill(key: number) {
  const rgb = [((key >> 10) & 31) * 8 + 4, ((key >> 5) & 31) * 8 + 4, (key & 31) * 8 + 4] as const
  table[key] = familyOf(...rgb)
  const [l, a, bb] = rgbToLab(rgb)
  const chroma = Math.hypot(a, bb)
  const hue = ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360
  const past = hue > MAGENTA ? hue - 360 : hue
  const tone = past < PURE_RED ? PURE_RED - (PURE_RED - past) * REFLECTED : hue
  hues[key] = chroma > 20 && chroma / (l + 16) > 0.38 ? tone : -1
}

/** Posição, nas tabelas, da cor de um pixel. */
function entry(data: Pixels['data'], p: number) {
  const key = keyOf(data[p * 4]!, data[p * 4 + 1]!, data[p * 4 + 2]!)
  if (table[key] === 255) fill(key)
  return key
}

export function familyMap({ data, width, height }: Pixels): Uint8Array {
  const out = new Uint8Array(width * height)
  for (let p = 0; p < out.length; p++) out[p] = table[entry(data, p)]!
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

/** Quanto uma grade torta perde: pouco, só para a reta vencer quando a imagem aceita as duas. */
const SKEWED = 0.3
/** 0 num quadrado; cresce quando os lados diferem ou o canto deixa de ser reto. */
const skewOf = (right: Point, down: Point) => {
  const [a, b] = [Math.hypot(right.x, right.y), Math.hypot(down.x, down.y)]
  return Math.abs(right.x * down.x + right.y * down.y) / (a * b) + Math.abs(a - b) / Math.max(a, b)
}

const NOTHING: Evidence = { cells: 0, glared: 0, drift: 0, outline: 0, weakest: 0, seams: 0, families: 0, total: 0 }

/**
 * Mede quanto a imagem confirma que há uma face de cubo exatamente nesta grade.
 * Desiste assim que não der mais para chegar a `minimum` casas com cor de adesivo.
 */
export function weigh({ data, width, height }: Pixels, { center, right, down }: Lattice, minimum = 0): Evidence {
  const index = (c: number, r: number) => {
    const x = Math.round(center.x + c * right.x + r * down.x)
    const y = Math.round(center.y + c * right.y + r * down.y)
    return x < 0 || y < 0 || x >= width || y >= height ? -1 : y * width + x
  }
  /** Ponto na posição `along` de uma linha da face: deitada, com `upright`, ou em pé. */
  const cross = (upright: boolean, along: number, d: number) => (upright ? index(along, d) : index(d, along))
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
        const key = p < 0 ? -1 : entry(data, p)
        counts[key < 0 ? NONE : table[key]!]!++
        const tone = key < 0 ? -1 : hues[key]!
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
      const left = 8 - ((r + 1) * 3 + c + 1)
      if (cells + left < minimum) return NOTHING
    }

  const sides = [0, 0, 0, 0]
  let seams = 0
  for (let k = -1; k <= 1; k++)
    for (const t of ALONG) {
      const s = k + t
      // Sem criar listas nem funções aqui: este trecho roda milhares de vezes por busca.
      for (let side = 0; side < 4; side++) {
        const upright = side < 2
        const line = side % 2 === 0 ? -1.5 : 1.5
        const inward = side % 2 === 0 ? 1 : -1
        const d = jump(cross(upright, s, line + 0.33 * inward), cross(upright, s, line + 0.13 * inward),
          cross(upright, s, line - 0.13 * inward), cross(upright, s, line - 0.33 * inward), 1.3)
        sides[side]! += Math.min(1, d / 30) / 9
      }
      for (let side = 0; side < 4; side++) {
        const upright = side < 2
        const line = side % 2 === 0 ? -0.5 : 0.5
        const p = cross(upright, s, line - 0.16)
        const q = cross(upright, s, line + 0.16)
        // Entre cores iguais, a emenda é um risco; entre cores diferentes, um salto.
        const step = jump(cross(upright, s, line - 0.36), p, q, cross(upright, s, line + 0.36), 1.6) / 40
        seams += Math.min(1, Math.max(step, ridge(p, cross(upright, s, line), q) / 14)) / 36
      }
    }
  const outline = (sides[0]! + sides[1]! + sides[2]! + sides[3]!) / 4
  let different = 0
  for (let k = 1; k < 6; k++) if (seen & (1 << k)) different++
  return { cells, glared, drift, outline, weakest: Math.min(...sides), seams, families: different, total: purity / 9 + outline * 1.2 + seams * 0.8 - skewOf(right, down) * SKEWED }
}
