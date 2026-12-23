import { applyMove, invertMove, type Move } from '../cube/moves'
import type { GuidedMove } from '../guide/lesson'
import { easeInOut, easeOut } from './easing'
import type { CubeModel } from './model'

/** Demonstração lenta, para acompanhar com o olhar; confirmação rápida, para não fazer esperar. */
const DEMO_DELAY = 450
const DEMO_QUARTER = 800
const DEMO_HALF = 1150
const DEMO_HOLD = 550
const COMMIT = 260

const durationOf = (move: Move) => (move.turns === 2 ? DEMO_HALF : DEMO_QUARTER)

type Animation =
  | { kind: 'commit'; from: number; start: number | null; slow: Move | null }
  | { kind: 'demo'; move: Move; delay: number; start: number | null; turning: boolean }

export interface PlayerOptions {
  /** Chamado quando o passo atual muda. */
  onStep?: () => void
  /** Move a seta para o próximo giro, ou a esconde. */
  onArrow?: (move: Move | null) => void
  /** A demonstração terminou e o modelo voltou à posição anterior ao giro. */
  onRewind?: () => void
  /** Enquanto for verdadeiro, o passo atual espera sem seta nem demonstração. */
  waiting?: () => boolean
  /** Há algo a desenhar: o dono deve chamar `tick` a cada quadro. */
  onWake?: () => void
  /** Sem demonstração automática e sem giro animado ao avançar. */
  reducedMotion?: () => boolean
}

/**
 * Conduz o modelo passo a passo. `state` e `index` mudam na hora do comando; a
 * animação só alcança esse estado. Assim qualquer comando pode interromper outro.
 */
export class Player {
  steps: readonly GuidedMove[] = []
  index = 0
  state: string
  private animation: Animation | null = null
  private progress = 0

  constructor(private readonly model: CubeModel, private readonly options: PlayerOptions = {}) {
    this.state = model.readState()
  }

  get current(): GuidedMove | null {
    return this.steps[this.index] ?? null
  }

  /** Mostra um estado novo, sem animação. */
  load(state: string) {
    this.settle()
    this.model.setState(state)
    this.state = state
    this.setSteps([])
  }

  get busy() {
    return this.animation !== null
  }

  /** Repinta o cubo parado, por exemplo com cores recém-lidas. Não interrompe uma animação. */
  repaint(state: string): boolean {
    if (this.animation) return false
    this.model.setState(state)
    this.state = state
    this.options.onWake?.()
    return true
  }

  /** Define os passos a partir do estado atual. */
  setSteps(steps: readonly GuidedMove[]) {
    if (this.animation?.kind === 'demo') this.settle()
    this.steps = steps
    this.index = 0
    this.options.onStep?.()
    if (!this.animation) this.presentStep()
  }

  /**
   * O cubo real mudou: registra os passos que ele fez e segue com `plan`. Só o
   * último é animado; o histórico continua valendo para voltar.
   */
  follow(executed: readonly GuidedMove[], plan: readonly GuidedMove[]) {
    this.settle()
    this.steps = [...this.steps.slice(0, this.index), ...executed, ...plan]
    this.index += executed.length
    executed.forEach((move, i) => {
      this.model.beginTurn(move)
      if (i === executed.length - 1) return this.commit(move)
      this.model.endTurn()
      this.state = applyMove(this.state, move)
    })
    this.options.onStep?.()
    if (executed.length === 0) this.presentStep()
  }

  /**
   * O cubo inteiro foi virado: `history` substitui as últimas `undone` viradas
   * do histórico, e `moves` é o que falta animar a partir da posição na tela.
   */
  turnedOver(undone: number, history: readonly GuidedMove[], moves: readonly Move[], plan: readonly GuidedMove[]) {
    this.follow(moves, plan)
    const done = this.steps.slice(0, this.index - moves.length - undone)
    this.steps = [...done, ...history, ...plan]
    this.index = done.length + history.length
    this.options.onStep?.()
  }

  next(): boolean {
    const move = this.current
    if (!move) return false
    // Uma demonstração já em curso continua de onde está e vira a confirmação.
    const turning = this.animation?.kind === 'demo' && this.animation.turning
    if (!turning) {
      this.settle()
      this.model.beginTurn(move)
    }
    this.commit(move)
    this.index++
    this.options.onStep?.()
    return true
  }

  previous(): boolean {
    if (this.index === 0) return false
    this.settle()
    this.index--
    const undo = invertMove(this.steps[this.index]!)
    this.model.beginTurn(undo)
    this.commit(undo)
    this.options.onStep?.()
    return true
  }

  /** Repete a demonstração do passo atual. */
  replay() {
    this.settle()
    if (this.current) this.demonstrate(0)
  }

  /** Um giro avulso; descarta a lista de passos. `slow` o apresenta com calma, com a seta. */
  turn(move: Move, slow = false) {
    this.settle()
    this.steps = []
    this.index = 0
    this.model.beginTurn(move)
    this.commit(move, slow)
    this.options.onStep?.()
  }

  /** Avança a animação. Devolve se ainda há movimento. */
  tick(now: number): boolean {
    const animation = this.animation
    if (!animation) return false
    animation.start ??= now
    const elapsed = now - animation.start

    if (animation.kind === 'commit') {
      const { slow } = animation
      const t = Math.min(slow ? (elapsed - DEMO_DELAY) / durationOf(slow) : elapsed / COMMIT, 1)
      this.setProgress(animation.from + (1 - animation.from) * (slow ? easeInOut : easeOut)(t))
      if (t === 1) {
        this.settle()
        this.presentStep()
      }
      return this.animation !== null
    }

    const turned = elapsed - animation.delay
    if (turned < 0) return true
    if (!animation.turning) {
      this.model.beginTurn(animation.move)
      animation.turning = true
    }
    const duration = durationOf(animation.move)
    this.setProgress(easeInOut(Math.min(turned / duration, 1)))
    if (turned >= duration + DEMO_HOLD) {
      this.settle()
      this.options.onRewind?.()
    }
    return this.animation !== null
  }

  /** Leva a animação ao fim de uma vez: conclui o giro ou desfaz a demonstração. */
  settle() {
    const animation = this.animation
    if (!animation) return
    this.animation = null
    this.progress = 0
    if (animation.kind === 'commit') this.model.endTurn()
    else this.model.cancelTurn()
  }

  /** Conclui, a partir de onde estiver, o giro já iniciado no modelo. */
  private commit(move: Move, slow = false) {
    this.state = applyMove(this.state, move)
    this.options.onArrow?.(slow ? move : null)
    this.animation = { kind: 'commit', from: this.progress, start: null, slow: slow ? move : null }
    if (this.options.reducedMotion?.()) {
      this.settle()
      this.presentStep()
    }
    this.options.onWake?.()
  }

  /** Mostra o passo atual, com a seta e a demonstração, depois de uma espera. */
  present() {
    if (this.animation?.kind === 'commit') return
    this.settle()
    this.presentStep()
  }

  private presentStep() {
    const waiting = this.options.waiting?.() ?? false
    this.options.onArrow?.(waiting ? null : this.current)
    if (this.current && !waiting && !this.options.reducedMotion?.()) this.demonstrate(DEMO_DELAY)
    this.options.onWake?.()
  }

  private demonstrate(delay: number) {
    this.animation = { kind: 'demo', move: this.current!, delay, start: null, turning: false }
    this.options.onWake?.()
  }

  private setProgress(progress: number) {
    this.progress = progress
    this.model.setTurnProgress(progress)
  }
}
