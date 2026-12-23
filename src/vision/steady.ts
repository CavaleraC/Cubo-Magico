import { continues, detectFace, type Detection, type Lattice, type Point } from './detect'
import type { Pixels } from './sample'

/** Por quanto tempo a última posição ajuda a achar o cubo de novo. */
const MEMORY = 2500
/** O contorno resiste a falhas mais curtas do que isto. */
const HOLD = 400
/** Duas detecções seguidas precisam chegar dentro deste tempo. */
const CONFIRM_WITHIN = 400

export interface Sighting {
  /** A face vista neste quadro, já confirmada, para ler as cores. */
  readonly detection: Detection | null
  /** Onde desenhar o contorno: sem tremer nem piscar. */
  readonly outline: Lattice | null
}

/** Dá continuidade às detecções: um quadro isolado não faz o contorno surgir, sumir nem pular. */
export class SteadyFinder {
  private shown: { lattice: Lattice; at: number } | null = null
  private candidate: { lattice: Lattice; at: number } | null = null

  constructor(private readonly detect: typeof detectFace = detectFace) {}

  reset() {
    this.shown = null
    this.candidate = null
  }

  update(pixels: Pixels, now: number): Sighting {
    const { shown, candidate } = this
    const detection = this.detect(pixels, shown && now - shown.at < MEMORY ? shown.lattice : null)
    const visible = shown !== null && now - shown.at < HOLD
    const outline = visible ? shown.lattice : null
    if (!detection) return { detection: null, outline }

    const { lattice } = detection
    if (visible && continues(lattice, shown.lattice)) {
      this.candidate = null
      this.shown = { lattice: glide(shown.lattice, lattice), at: now }
      return { detection, outline: this.shown.lattice }
    }
    const confirmed = candidate && now - candidate.at < CONFIRM_WITHIN && continues(lattice, candidate.lattice)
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
