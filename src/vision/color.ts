export type Rgb = readonly [number, number, number]
export type Lab = readonly [number, number, number]

const linear = (c: number) => (c <= 10.31475 ? c / 3294.6 : ((c / 255 + 0.055) / 1.055) ** 2.4)
const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116)

const encode = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

/** Menor canal em relação ao maior, em luz linear: perto de 0 num adesivo colorido, perto de 1 no branco. */
const WHITE_SHARE = 0.1
const NEARLY_WHITE = 0.55

/**
 * Um reflexo soma luz branca à cor do adesivo. Aqui essa parcela é descontada,
 * para um azul ou verde esbranquiçado voltar ao tom dele. Tons de pele, laranja
 * e amarelo ficam como estão: clareados, não dá para saber qual é qual.
 */
export function removeVeil(rgb: Rgb): Rgb {
  const light = rgb.map(linear)
  const [low, high] = [Math.min(...light), Math.max(...light)]
  if (low <= high * WHITE_SHARE || low > high * NEARLY_WHITE) return rgb
  const [, a, b] = rgbToLab(rgb)
  const hue = (Math.atan2(b, a) * 180) / Math.PI
  if (hue > 32 && hue < 118) return rgb
  const veil = (low - high * WHITE_SHARE) / (1 - WHITE_SHARE)
  return light.map((v) => encode(v - veil)) as unknown as Rgb
}

/** sRGB (0-255) para CIE Lab, com branco D65. */
export function rgbToLab([r8, g8, b8]: Rgb): Lab {
  const [r, g, b] = [linear(r8), linear(g8), linear(b8)]
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047)
  const y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b)
  const z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

export const deltaE = (p: Lab, q: Lab) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])

/** A luminosidade varia com sombra e posição da mão; pesa menos do que o tom. */
const LIGHTNESS_WEIGHT = 0.6
export const colorDistance = (p: Lab, q: Lab) =>
  Math.hypot((p[0] - q[0]) * LIGHTNESS_WEIGHT, p[1] - q[1], p[2] - q[2])

/**
 * Mais ou menos luz multiplica (L + 16, a, b) quase pelo mesmo fator, porque o
 * Lab é uma raiz cúbica da luz. Isso permite compensar a exposição de cada face.
 */
export const scaleLight = ([l, a, b]: Lab, k: number): Lab => [(l + 16) * k - 16, a * k, b * k]

/** Fator que melhor aproxima `sample` de `target`, em mínimos quadrados. */
export function lightFactor(pairs: readonly (readonly [sample: Lab, target: Lab])[], prior = 0): number {
  let xy = 0
  let xx = 0
  for (const [s, t] of pairs) {
    xy += (s[0] + 16) * (t[0] + 16) + s[1] * t[1] + s[2] * t[2]
    xx += (s[0] + 16) ** 2 + s[1] ** 2 + s[2] ** 2
  }
  const weight = pairs.length ? (xx / pairs.length) * prior : 1
  return Math.min(1.6, Math.max(0.6, (xy + weight) / (xx + weight)))
}

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((p, q) => p - q)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}
