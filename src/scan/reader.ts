import { deltaE } from '../vision/color'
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

/**
 * Junta quadros seguidos até ter certeza de uma face. O cubo pode se mover:
 * o que precisa se manter são as cores, não a posição.
 */
export class LiveReader {
  private history: FaceReading[] = []
  private since = 0
  private lastSeen = -Infinity

  reset() {
    this.history = []
  }

  get progress() {
    return this.history.length ? Math.min((this.lastSeen - this.since) / LIMITS.hold, 1) : 0
  }

  /** Recebe a leitura de um quadro, ou null se o cubo não foi achado. Devolve a face quando ela se confirma. */
  update(reading: FaceReading | null, now: number): readonly Sample[] | null {
    if (now - this.lastSeen > PATIENCE) this.reset()
    if (!reading || reading.samples.some((s) => s.spread > LIMITS.spread)) return null
    const anchor = this.history[0]
    if (!anchor || reading.samples.some((s, i) => deltaE(s.lab, anchor.samples[i]!.lab) > LIMITS.change)) {
      this.history = [reading]
      this.since = now
    } else this.history.push(reading)
    this.lastSeen = now
    if (now - this.since < LIMITS.hold || this.history.length < LIMITS.frames) return null
    const samples = combineReadings(this.history)
    this.reset()
    return samples
  }
}
