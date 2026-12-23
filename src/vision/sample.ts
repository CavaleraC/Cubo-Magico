import { median, removeVeil, rgbToLab, type Lab, type Rgb } from './color'

/** Leitura de um adesivo. */
export interface Sample {
  readonly rgb: Rgb
  readonly lab: Lab
  /** Quanto a cor varia dentro da região lida (0 = uniforme, escala 0-100). */
  readonly spread: number
  /** Fração de pixels descartados por causa de um reflexo. */
  readonly glare: number
}

/** Leitura de uma face, na ordem natural: linha por linha, vista de fora. */
export interface FaceReading {
  readonly samples: readonly Sample[]
}

export interface Pixels {
  readonly data: Uint8ClampedArray | Uint8Array
  readonly width: number
  readonly height: number
}

export const makeSample = (rgb: Rgb, spread = 0, glare = 0): Sample => ({ rgb, lab: rgbToLab(rgb), spread, glare })

const CLIPPED = 250
/** Meia largura da região lida em cada adesivo, em fração da célula. */
const REGION = 0.27
/** No centro da face lê-se um anel, para desviar de um logotipo impresso. */
const CENTER_RING = [0.2, 0.34] as const

/** Um ponto com menos saturação que isto, em relação aos mais puros, está sob um reflexo. */
const SAME_BODY = 0.82
/** Abaixo desta saturação não há cor para proteger: é branco, pele ou sombra. */
const COLORED = 0.42
/** Área mínima com a cor verdadeira. No centro, um logotipo colorido não pode passar por ela. */
const BODY_AREA = 0.18
const CENTER_BODY_AREA = 0.35

const saturation = (p: Rgb) => 1 - Math.min(...p) / Math.max(1, ...p)
const brightness = (p: Rgb) => p[0] + p[1] + p[2]

/**
 * Os pontos que mostram a cor do adesivo. Um reflexo mistura branco à cor, e
 * num cubo liso pode cobrir mais da metade da peça: a média ou a mediana de
 * tudo sairia esbranquiçada. Os pontos mais puros são os que escaparam dele.
 */
function withoutGlare(all: readonly Rgb[], minimum: number): readonly Rgb[] {
  const levels = all.map(saturation).sort((a, b) => b - a)
  const pure = levels[Math.floor(levels.length * minimum * 0.5)]!
  if (pure < COLORED) return all
  const body = all.filter((p) => saturation(p) >= pure * SAME_BODY)
  if (body.length < all.length * minimum || body.length > all.length * 0.95) return all
  const rest = all.filter((p) => saturation(p) < pure * SAME_BODY)
  // Reflexo só clareia. Se o resto é mais escuro, é sombra, emenda ou um dedo.
  return median(rest.map(brightness)) > median(body.map(brightness)) ? body : all
}

function sampleCell({ data, width, height }: Pixels, row: number, col: number): Sample {
  const cell = [width / 3, height / 3] as const
  const isCenter = row === 1 && col === 1
  const reach = isCenter ? CENTER_RING[1] : REGION
  const cx = (col + 0.5) * cell[0]
  const cy = (row + 0.5) * cell[1]
  const all: [number, number, number][] = []
  for (let y = Math.ceil(cy - reach * cell[1]); y < cy + reach * cell[1]; y++)
    for (let x = Math.ceil(cx - reach * cell[0]); x < cx + reach * cell[0]; x++) {
      if (isCenter && Math.max(Math.abs(x - cx) / cell[0], Math.abs(y - cy) / cell[1]) < CENTER_RING[0]) continue
      const i = (y * width + x) * 4
      all.push([data[i]!, data[i + 1]!, data[i + 2]!])
    }
  // Um reflexo estoura parte do adesivo. Se sobrar área suficiente, só ela conta.
  const open = all.filter((p) => Math.min(...p) < CLIPPED)
  const used = withoutGlare(open.length >= all.length * 0.25 ? open : all, isCenter ? CENTER_BODY_AREA : BODY_AREA)
  const channel = (k: number) => median(used.map((p) => p[k]!))
  const rgb: Rgb = [channel(0), channel(1), channel(2)]
  const deviation = median(used.map((p) => Math.max(...p.map((v, k) => Math.abs(v - rgb[k]!)))))
  return makeSample(removeVeil(rgb), (deviation / 255) * 100, 1 - used.length / all.length)
}

/** Lê os 9 adesivos de uma imagem quadrada que contém só a grade, sem espelhar. */
export function readFace(pixels: Pixels): FaceReading {
  return {
    samples: Array.from({ length: 9 }, (_, i) => sampleCell(pixels, Math.floor(i / 3), i % 3)),
  }
}

/** Junta várias leituras seguidas pela mediana de cada adesivo. */
export function combineReadings(readings: readonly FaceReading[]): readonly Sample[] {
  return Array.from({ length: 9 }, (_, i) => {
    const samples = readings.map((r) => r.samples[i]!)
    const channel = (k: number) => median(samples.map((s) => s.rgb[k]!))
    return makeSample([channel(0), channel(1), channel(2)], median(samples.map((s) => s.spread)), median(samples.map((s) => s.glare)))
  })
}
