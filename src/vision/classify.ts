import { FACES, centerIndex, faceOfIndex, type Face } from '../cube/geometry'
import { colorDistance, lightFactor, median, rgbToLab, scaleLight, type Lab } from './color'

export type ByFace<T> = Record<Face, T>
export const byFace = <T>(make: (face: Face) => T) => Object.fromEntries(FACES.map((f) => [f, make(f)])) as ByFace<T>

/**
 * Cores típicas vistas por uma câmera, com o esquema padrão (branco em cima,
 * verde na frente). Só servem de palpite antes da calibração: a classificação
 * final parte dos centros do cubo da pessoa.
 */
export const TYPICAL: ByFace<Lab> = {
  U: rgbToLab([200, 200, 200]), R: rgbToLab([215, 50, 32]), F: rgbToLab([20, 140, 70]),
  D: rgbToLab([225, 208, 80]), L: rgbToLab([250, 112, 35]), B: rgbToLab([20, 70, 160]),
}

/** Matiz em graus: na câmera, vermelho fica perto de 40 e laranja, de 52. */
const hueOf = ([, a, b]: Lab) => (Math.atan2(b, a) * 180) / Math.PI
/** Pureza da cor, que quase não muda com a luz. Adesivos ficam perto de 1; pele e madeira, abaixo de 0,6. */
const purity = ([l, a, b]: Lab) => Math.hypot(a, b) / (l + 16)
const MIN_PURITY = 0.65
const MIN_CHROMA = 40

/** Faixas em que o vermelho e o laranja podem aparecer, conforme a luz. */
const RED_HUES = [18, 48] as const
const ORANGE_HUES = [44, 72] as const
const MIN_SEPARATION = 7
/** Limites do tom que divide as duas cores. */
const DIVIDER = [40, 54] as const

/**
 * Ajusta o vermelho e o laranja típicos ao que já foi visto. A luz desloca os
 * dois juntos, mas o laranja sempre tem o matiz maior. Usa todos os adesivos,
 * e não um centro só, para uma leitura ruim não trocar as duas cores.
 */
export function calibrate(labs: readonly Lab[]): ByFace<Lab> {
  const warm = labs
    .filter((lab) => isWarm(lab) && purity(lab) > MIN_PURITY && hueOf(lab) > RED_HUES[0] && hueOf(lab) < ORANGE_HUES[1])
    .sort((p, q) => hueOf(p) - hueOf(q))
  const mean = (group: readonly Lab[]) => group.reduce((sum, lab) => sum + hueOf(lab), 0) / group.length
  // A divisão que deixa os dois grupos mais separados, sem dar peso a um adesivo isolado.
  let split = 0
  let best = 0
  for (let k = 2; k <= warm.length - 2; k++) {
    const score = k * (warm.length - k) * (mean(warm.slice(k)) - mean(warm.slice(0, k))) ** 2
    if (score > best) { best = score; split = k }
  }
  if (split === 0) return TYPICAL
  const middle = (group: readonly Lab[]) => [0, 1, 2].map((k) => median(group.map((lab) => lab[k]!))) as unknown as Lab
  const [red, orange] = [middle(warm.slice(0, split)), middle(warm.slice(split))]
  const plausible = hueOf(red) < RED_HUES[1] && hueOf(orange) > ORANGE_HUES[0] && hueOf(orange) - hueOf(red) > MIN_SEPARATION
  return plausible ? { ...TYPICAL, R: red, L: orange } : TYPICAL
}

/** Um dedo, a mão ou o fundo no lugar do adesivo: tom quente, mas sem cor pura. */
export const isSkin = (lab: Lab) => hueOf(lab) > 15 && hueOf(lab) < 80 && purity(lab) > 0.25 && purity(lab) < MIN_PURITY

/** Vermelho ou laranja, em qualquer luz: as duas cores que se confundem. */
export const isWarm = (lab: Lab) => Math.hypot(lab[1], lab[2]) > MIN_CHROMA && hueOf(lab) > 10 && hueOf(lab) < 80

/** Distância de tom, já descontada a diferença de iluminação. */
export const hueDistance = (sample: Lab, reference: Lab) =>
  colorDistance(scaleLight(sample, lightFactor([[sample, reference]])), reference)

/** Atribuição de custo mínimo (algoritmo húngaro). Devolve a coluna de cada linha. */
export function assign(cost: readonly (readonly number[])[]): number[] {
  const n = cost.length
  const u = Array<number>(n + 1).fill(0)
  const v = Array<number>(n + 1).fill(0)
  const rowOf = Array<number>(n + 1).fill(0)
  const way = Array<number>(n + 1).fill(0)
  for (let i = 1; i <= n; i++) {
    rowOf[0] = i
    let j0 = 0
    const best = Array<number>(n + 1).fill(Infinity)
    const used = Array<boolean>(n + 1).fill(false)
    do {
      used[j0] = true
      const i0 = rowOf[j0]!
      let delta = Infinity
      let j1 = 0
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue
        const reduced = cost[i0 - 1]![j - 1]! - u[i0]! - v[j]!
        if (reduced < best[j]!) { best[j] = reduced; way[j] = j0 }
        if (best[j]! < delta) { delta = best[j]!; j1 = j }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) { u[rowOf[j]!]! += delta; v[j]! -= delta }
        else best[j]! -= delta
      }
      j0 = j1
    } while (rowOf[j0] !== 0)
    do {
      const j1 = way[j0]!
      rowOf[j0] = rowOf[j1]!
      j0 = j1
    } while (j0)
  }
  const columns = Array<number>(n)
  for (let j = 1; j <= n; j++) columns[rowOf[j]! - 1] = j - 1
  return columns
}

export interface Classification {
  readonly state: string
  /** 0 = pode ser outra cor, 1 = sem dúvida. */
  readonly confidence: readonly number[]
  readonly distances: readonly ByFace<number>[]
  /** Cor de referência de cada grupo, na iluminação média. */
  readonly references: ByFace<Lab>
  /** Compensação de luz aplicada a cada face. */
  readonly light: ByFace<number>
}

export const LOW_CONFIDENCE = 0.4

/**
 * Separa os 54 adesivos em seis grupos de nove. Parte das cores dos centros e
 * alterna três passos até estabilizar: distribuir os adesivos com o menor custo
 * total, estimar a luz de cada face e recalcular a cor típica de cada grupo.
 */
export function classify(labs: readonly Lab[]): Classification {
  if (labs.length !== 54) throw new Error('A classificação precisa dos 54 adesivos.')
  const free = labs.map((_, i) => i).filter((i) => i % 9 !== 4)
  let light = byFace(() => 1)
  let references = byFace((f) => labs[centerIndex(f)]!)
  let letters: Face[] = labs.map((_, i) => faceOfIndex(i))
  const lit = (i: number) => scaleLight(labs[i]!, light[faceOfIndex(i)])

  for (let round = 0; round < 15; round++) {
    const costs = free.map((i) => {
      const d = byFace((f) => colorDistance(lit(i), references[f]) ** 2)
      return FACES.flatMap((f) => Array<number>(8).fill(d[f]))
    })
    const next = labs.map((_, i) => faceOfIndex(i))
    assign(costs).forEach((column, k) => { next[free[k]!] = FACES[Math.floor(column / 8)]! })
    const settled = round > 0 && next.every((f, i) => f === letters[i])
    letters = next
    if (settled) break

    // O fator parte de 1 e só se afasta dele quando a face inteira concorda.
    const factors = byFace((face) =>
      lightFactor(labs.flatMap((lab, i) => (faceOfIndex(i) === face ? [[lab, references[letters[i]!]] as const] : [])), 0.3))
    const average = FACES.reduce((s, f) => s + factors[f], 0) / 6
    light = byFace((f) => factors[f] / average)
    references = byFace((f) => {
      const members = letters.flatMap((l, i) => (l === f ? [lit(i)] : []))
      return [0, 1, 2].map((k) => median(members.map((m) => m[k]!))) as unknown as Lab
    })
  }

  const distances = labs.map((_, i) => byFace((f) => colorDistance(lit(i), references[f])))
  const confidence = distances.map((d, i) => {
    const own = d[letters[i]!]
    const other = Math.min(...FACES.filter((f) => f !== letters[i]).map((f) => d[f]))
    return Math.max(0, (other - own) / (other + 1e-6))
  })
  return { state: letters.join(''), confidence, distances, references, light }
}

/** Palpite para um adesivo isolado, enquanto faltam faces. */
export function guess(sample: Lab, palette: ByFace<Lab>): Face {
  const distance = (f: Face) => hueDistance(sample, palette[f])
  const nearest = FACES.reduce((best, f) => (distance(f) < distance(best) ? f : best))
  if (nearest !== 'R' && nearest !== 'L') return nearest
  // Entre vermelho e laranja só o tom conta: o brilho muda com a luz e confunde os dois.
  const divider = (hueOf(palette.R) + hueOf(palette.L)) / 2
  return hueOf(sample) < Math.min(DIVIDER[1], Math.max(DIVIDER[0], divider)) ? 'R' : 'L'
}

function arrangements<T>(items: readonly T[], length: number): T[][] {
  if (length === 0) return [[]]
  return items.flatMap((item, i) => arrangements(items.filter((_, j) => j !== i), length - 1).map((rest) => [item, ...rest]))
}
const COLOR_ORDERS = Array.from({ length: 7 }, (_, n) => arrangements(FACES, n))

/**
 * Descobre que cor cada centro tem, comparando todos em conjunto e sem repetir
 * nenhuma. As cores são nomeadas pela face que ocupam no esquema padrão
 * (U = branco, R = vermelho, F = verde, D = amarelo, L = laranja, B = azul).
 */
export function nameColors(centers: readonly Lab[], expected: ByFace<Lab> = TYPICAL): Face[] {
  const cost = centers.map((lab) => byFace((color) => hueDistance(lab, expected[color])))
  let best = COLOR_ORDERS[centers.length]![0]!
  let lowest = Infinity
  for (const order of COLOR_ORDERS[centers.length]!) {
    const total = order.reduce((sum, color, i) => sum + cost[i]![color], 0)
    if (total < lowest) { lowest = total; best = order }
  }
  return best
}
