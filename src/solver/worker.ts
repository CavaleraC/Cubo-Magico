import type { GuidedMove, Method } from '../guide/lesson'
import { physicalTurns } from '../guide/plan'
import { solveCfop } from './cfop'
import { solveLayers } from './layers'
import { initSolver, solve } from './solve'

export interface SolveRequest { readonly id: number; readonly state: string; readonly method: Method }
export type SolveResponse =
  | { readonly id: number; readonly moves: GuidedMove[] }
  | { readonly id: number; readonly error: string }

const post = (message: SolveResponse) => self.postMessage(message)

const SOLVERS: Record<Method, (state: string) => GuidedMove[]> = {
  curto: (state) => physicalTurns(state, solve(state)),
  camadas: solveLayers,
  cfop: solveCfop,
}

self.addEventListener('message', ({ data }: MessageEvent<SolveRequest>) => {
  try {
    post({ id: data.id, moves: SOLVERS[data.method](data.state) })
  } catch (error) {
    post({ id: data.id, error: error instanceof Error ? error.message : String(error) })
  }
})

initSolver()
