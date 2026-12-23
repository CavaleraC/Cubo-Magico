import { deltaE } from '../vision/color'
import { Pace } from '../vision/pace'
import { combineReadings, type FaceReading, type Sample } from '../vision/sample'

/** Limites da leitura ao vivo. Ajustáveis pelo modo de depuração. */
export const LIMITS = {
  /** Variação máxima dentro de um adesivo (dedo, reflexo ou borrão). */
  spread: 9,
  /** Diferença máxima de cor entre quadros para ser a mesma face. */
  change: 12,
  /** Tempo de leitura até aceitar a face, em ms. */
  hold: 300,
  /** Quadros mínimos nesse tempo. */
  frames: 4,
}
/** Falhas curtas de detecção não reiniciam a leitura. */
const PATIENCE = 250
/** Num celular lento, um quadro demora mais que isso: a espera vale ao menos estes tantos quadros. */
const PATIENT_FRAMES = 1.5
/** Acima deste intervalo entre quadros, em ms, três bastam: as cores já se mantiveram por mais tempo. */
const SLOW = 150
const SLOW_FRAMES = 3

/**
 * Junta quadros seguidos até ter certeza de uma face. O cubo pode se mover:
 * o que precisa se manter são as cores, não a posição.
 */
export class LiveReader {
  private history: FaceReading[] = []
  private since = 0
  private lastSeen = -Infinity
  private readonly pace = new Pace()

  reset() {
    this.history = []
  }

  get progress() {
    return this.history.length ? Math.min((this.lastSeen - this.since) / LIMITS.hold, 1) : 0
  }

  /** Recebe a leitura de um quadro, ou null se o cubo não foi achado. Devolve a face quando ela se confirma. */
  update(reading: FaceReading | null, now: number): readonly Sample[] | null {
    const slowest = this.pace.tick(now)
    if (now - this.lastSeen > Math.max(PATIENCE, slowest * PATIENT_FRAMES)) this.reset()
    if (!reading || reading.samples.some((s) => s.spread > LIMITS.spread)) return null
    const anchor = this.history[0]
    if (!anchor || reading.samples.some((s, i) => deltaE(s.lab, anchor.samples[i]!.lab) > LIMITS.change)) {
      this.history = [reading]
      this.since = now
    } else this.history.push(reading)
    this.lastSeen = now
    if (now - this.since < LIMITS.hold || this.history.length < (slowest > SLOW ? Math.min(SLOW_FRAMES, LIMITS.frames) : LIMITS.frames)) return null
    const samples = combineReadings(this.history)
    this.reset()
    return samples
  }
}
