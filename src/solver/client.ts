import type { GuidedMove, Method } from '../guide/lesson'
import type { SolveRequest, SolveResponse } from './worker'

interface Pending { resolve(moves: GuidedMove[]): void; reject(error: Error): void }

/** Solver em segundo plano. Crie um só e reutilize. */
export class SolverClient {
  private readonly worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  private readonly pending = new Map<number, Pending>()
  private nextId = 1
  private failure: Error | null = null

  constructor() {
    this.worker.addEventListener('message', ({ data }: MessageEvent<SolveResponse>) => {
      const request = this.pending.get(data.id)
      if (!request) return
      this.pending.delete(data.id)
      if ('moves' in data) request.resolve(data.moves)
      else request.reject(new Error(data.error))
    })
    this.worker.addEventListener('error', (event) => this.fail(event.message || 'O solver parou de funcionar.'))
  }

  /** Giros que resolvem o cubo, escritos pela cor do centro da face. */
  solve(state: string, method: Method): Promise<GuidedMove[]> {
    if (this.failure) return Promise.reject(this.failure)
    const request: SolveRequest = { id: this.nextId++, state, method }
    return new Promise((resolve, reject) => {
      this.pending.set(request.id, { resolve, reject })
      this.worker.postMessage(request)
    })
  }

  dispose() {
    this.fail('O solver foi encerrado.')
    this.worker.terminate()
  }

  private fail(message: string) {
    this.failure = new Error(message)
    for (const { reject } of this.pending.values()) reject(this.failure)
    this.pending.clear()
  }
}
