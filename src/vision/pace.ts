/** Acima disto a leitura parou, com a aba escondida por exemplo; não é lentidão. */
const PAUSE = 1500
/** Quantos intervalos entram na conta. */
const RECENT = 8

/** O ritmo real dos quadros. Num celular lento, os prazos da leitura precisam acompanhá-lo. */
export class Pace {
  private last: number | null = null
  private readonly gaps: number[] = []

  /** Anota mais um quadro. Devolve o maior intervalo antes dele, em ms: uma falha isolada não é o ritmo. */
  tick(now: number) {
    const slowest = Math.max(0, ...this.gaps)
    const gap = this.last === null ? 0 : now - this.last
    this.last = now
    if (gap > 0 && gap < PAUSE) this.gaps.push(gap)
    if (this.gaps.length > RECENT) this.gaps.shift()
    return slowest
  }
}
