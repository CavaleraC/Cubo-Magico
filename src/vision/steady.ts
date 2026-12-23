import { continues, detectFast, type Detection, type Lattice, type Point } from './detect'
import { Pace } from './pace'
import type { Pixels } from './sample'

/** Por quanto tempo a última posição ajuda a achar o cubo de novo. */
const MEMORY = 2500
/**
 * Perto da última posição, uma imagem pior basta. Mas só por este tempo desde a
 * última vez em que ela convenceu sozinha: senão, uma roupa seguraria o contorno para sempre.
 */
const UNSURE = 4000
/** De quanto em quanto tempo a imagem toda é conferida, mesmo com um cubo à vista. */
const LOOK_AROUND = 400
/** O contorno resiste a falhas mais curtas do que isto. */
const HOLD = 400
/** Duas detecções seguidas precisam chegar dentro deste tempo. */
const CONFIRM_WITHIN = 400
/**
 * Num celular lento, procurar na imagem toda leva mais que os prazos acima, e
 * eles venceriam antes do quadro seguinte. Os prazos valem ao menos estes tantos quadros.
 */
const FRAMES = 2.5
/** Olhar em volta ocupa no máximo um quadro em cada tantos. */
const LOOK_EVERY = 6

export interface Sighting {
  /** A face vista neste quadro, já confirmada, para ler as cores. */
  readonly detection: Detection | null
  /** Onde desenhar o contorno: sem tremer nem piscar. */
  readonly outline: Lattice | null
}

/** Dá continuidade às detecções: um quadro isolado não faz o contorno surgir, sumir nem pular. */
export class SteadyFinder {
  private shown: { lattice: Lattice; at: number } | null = null
  private sureAt = -Infinity
  private lookedAround = -Infinity
  private candidate: { lattice: Lattice; at: number } | null = null
  private thorough = false
  private readonly pace = new Pace()

  constructor(private readonly detect: typeof detectFast = detectFast) {}

  reset() {
    this.shown = null
    this.candidate = null
    this.sureAt = this.lookedAround = -Infinity
  }

  update(pixels: Pixels, now: number): Sighting {
    const { shown, candidate } = this
    const slowest = this.pace.tick(now)
    const within = (limit: number) => Math.max(limit, slowest * FRAMES)
    const confirmable = candidate !== null && now - candidate.at < within(CONFIRM_WITHIN)
    const last = shown && now - shown.at < within(MEMORY) && now - this.sureAt < UNSURE ? shown.lattice : null
    // Um cubo visto em outro lugar precisa aparecer de novo no quadro seguinte.
    const wide = confirmable || now - this.lookedAround >= Math.max(LOOK_AROUND, slowest * LOOK_EVERY)
    if (wide) this.lookedAround = now
    // A busca minuciosa é cara e só serve a um cubo distante: um quadro sim, outro não, e nunca com o cubo já à vista.
    this.thorough = !this.thorough && !(shown && now - shown.at < within(HOLD))
    const detection = this.detect(pixels, last, wide, this.thorough)
    if (detection?.sure) this.sureAt = now
    const visible = shown !== null && now - shown.at < within(HOLD)
    const outline = visible ? shown.lattice : null
    if (!detection) return { detection: null, outline }

    const { lattice } = detection
    if (visible && continues(lattice, shown.lattice)) {
      this.candidate = null
      this.shown = { lattice: glide(shown.lattice, lattice), at: now }
      return { detection, outline: this.shown.lattice }
    }
    const confirmed = confirmable && continues(lattice, candidate.lattice)
    this.candidate = { lattice, at: now }
    if (!confirmed) return { detection: null, outline }
    this.candidate = null
    this.shown = { lattice, at: now }
    return { detection, outline: lattice }
  }
}

/** Parado, o contorno filtra o tremor; em movimento, acompanha sem atraso. */
function glide(from: Lattice, to: Lattice): Lattice {
  const pitch = Math.hypot(to.right.x, to.right.y)
  const moved = Math.hypot(to.center.x - from.center.x, to.center.y - from.center.y) / pitch
  const weight = Math.min(1, 0.2 + moved * 3)
  const mix = (p: Point, q: Point) => ({ x: p.x + (q.x - p.x) * weight, y: p.y + (q.y - p.y) * weight })
  return { center: mix(from.center, to.center), right: mix(from.right, to.right), down: mix(from.down, to.down) }
}
