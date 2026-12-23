import type { Vec3 } from '../cube/geometry'
import type { GuidedMove, Method } from '../guide/lesson'
import type { Help } from '../guide/practice'
import type { CubeModel } from '../render3d/model'
import type { Player } from '../render3d/player'
import type { ScanSession } from '../scan/session'

export type ScreenName = 'scan' | 'review' | 'guide'

/** O que as telas compartilham. */
export interface App {
  readonly model: CubeModel
  readonly player: Player
  readonly solver: { solve(state: string, method: Method): Promise<GuidedMove[]> }
  session: ScanSession
  method: Method
  /** Quanto o guia entrega nas lições com fórmula. */
  help: Help
  cameraFacesUser: boolean
  screen: ScreenName
  /** Inverte o modelo 3D da esquerda para a direita, para combinar com o vídeo espelhado. */
  setMirrored(mirrored: boolean): void
  /** Vira a visão do modelo 3D, sem virar o cubo. */
  look(direction: Vec3): void
  /** Troca de tela; só mostra e esconde. */
  show(screen: ScreenName): void
}
