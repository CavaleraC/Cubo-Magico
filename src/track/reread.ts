import type { Face } from '../cube/geometry'
import { ScanSession } from '../scan/session'
import type { Sample } from '../vision/sample'
import type { Verdict } from './tracker'

/**
 * Releitura do cubo durante o guia. Um avanço por engano separa a tela do cubo
 * real, e daí em diante nenhum giro simples explica o que se vê. Quando duas
 * faces diferentes não batem, o cubo é lido de novo ali mesmo, sem recomeçar.
 */
export class Reread {
  private readonly strangers = new Set<Face>()
  /** Existe enquanto as faces estão sendo relidas. */
  session: ScanSession | null = null

  /** Recebe cada conclusão do acompanhamento. Devolve se a releitura começou agora. */
  notice(verdict: Verdict, stranger: Face | null, samples: readonly Sample[]): boolean {
    if (verdict.kind === 'follow') this.strangers.clear()
    if (stranger) this.strangers.add(stranger)
    // Uma face só pode ser reflexo, dedo ou algo do cenário.
    if (verdict.kind !== 'lost' || !stranger || this.strangers.size < 2) return false
    this.strangers.clear()
    this.session = new ScanSession()
    this.session.observe(samples)
    return true
  }

  stop() {
    this.session = null
    this.strangers.clear()
  }
}
