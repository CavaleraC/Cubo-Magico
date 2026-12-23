import { centerIndex, type Face } from '../cube/geometry'
import { FACE_TURNS, applyMoves, invertMove, type Move } from '../cube/moves'
import type { GuidedMove } from '../guide/lesson'
import { isRotation, physicalTurns, planSteps } from '../guide/plan'
import type { Player } from '../render3d/player'
import { holdingOf, rotateHolding } from '../scan/orientation'
import { recover, rotationsBetween, type Verdict } from './tracker'

/**
 * Passos para `turns` (escritos pela cor do centro) a partir de `state`. A
 * webcam vê o lado oposto ao da pessoa: um giro da face da frente não muda nada
 * do que ela enxerga, então é trocado por uma virada do cubo. Outros giros também
 * podem não mudar nada na face à vista; se uma virada próxima resolver, ela vem antes.
 * As fórmulas só são cortadas por viradas com `turning`: quem as decora precisa delas inteiras.
 */
export const plan = (state: string, turns: readonly GuidedMove[], cameraFacesUser: boolean | null, turning = false) =>
  planSteps(turns, { start: state, turning: turning && cameraFacesUser !== null, avoid: cameraFacesUser ? 'F' : null, sees: cameraFacesUser === null ? null : cameraFacesUser ? 'B' : 'F' })

/** Cor do centro que a câmera vê num cubo segurado assim. */
export const cameraCenter = (state: string, cameraFacesUser: boolean) =>
  state[centerIndex(cameraFacesUser ? 'B' : 'F')] as Face

const invertAll = (moves: readonly Move[]) => [...moves].reverse().map(invertMove)

/** Quantas viradas do cubo inteiro vêm antes do próximo giro. */
const leading = (steps: readonly Move[]) => {
  const end = steps.findIndex((step) => !isRotation(step))
  return end < 0 ? steps.length : end
}

/**
 * O cubo foi virado sem nenhum giro. As viradas seguidas viram uma só no
 * histórico, e uma virada pedida mantém o destino: quem passou do ponto ou foi
 * para o outro lado continua até lá, em vez de receber um plano novo a cada
 * posição do caminho.
 */
function turnedOver(player: Player, verdict: Extract<Verdict, { kind: 'follow' }>, cameraFacesUser: boolean, turning: boolean) {
  const { state, index } = player
  const steps = player.steps.slice(index)
  const { lesson, aside } = steps[0] ?? {}
  const label = (moves: readonly Move[]): GuidedMove[] => moves.map((move) => ({ ...move, ...(lesson && { lesson }), ...(aside && { aside }) }))
  let since = index
  while (since > 0 && isRotation(player.steps[since - 1]!) && player.steps[since - 1]!.lesson === lesson) since--
  const from = applyMoves(state, invertAll(player.steps.slice(since, index)))
  const history = label(rotationsBetween(holdingOf(from), verdict.holding))
  const moved = applyMoves(state, rotationsBetween(holdingOf(state), verdict.holding))
  const pending = leading(steps)
  const goal = steps.slice(0, pending).reduce(rotateHolding, holdingOf(state))
  const rest = pending > 0
    ? [...label(rotationsBetween(verdict.holding, goal)), ...steps.slice(pending)]
    : plan(moved, physicalTurns(state, steps), cameraFacesUser, turning)
  player.turnedOver(index - since, history, rotationsBetween(holdingOf(state), verdict.holding), rest)
}

/** Quantos passos vão até o fim do giro de número `done`. */
function after(steps: readonly Move[], done: number) {
  let length = 0
  for (let turns = 0; turns < done; length++) if (!isRotation(steps[length]!)) turns++
  return length
}

/**
 * Quantos passos do plano levam a `reached`, contando as viradas que vêm logo
 * depois do último giro feito. Zero se o plano não passa por lá.
 */
function planned(state: string, steps: readonly Move[], done: number, reached: string) {
  const from = after(steps, done)
  const to = from + leading(steps.slice(from))
  for (let length = Math.max(from, 1); length <= to; length++) if (applyMoves(state, steps.slice(0, length)) === reached) return length
  return 0
}

/** Leva a tela até onde o cubo real está e refaz os passos que faltam, se preciso. */
export function applyVerdict(player: Player, verdict: Extract<Verdict, { kind: 'follow' }>, cameraFacesUser: boolean, turning = false) {
  const { state, index } = player
  const steps = player.steps.slice(index)
  const turns = verdict.turns.map(({ base, turns: n }) => ({ base: FACE_TURNS.find((f) => state[centerIndex(f as Face)] === base)!, turns: n }))
  const executed = [...turns, ...rotationsBetween(holdingOf(state), verdict.holding)]
  const reached = applyMoves(state, executed)
  // Se o cubo está onde o plano passaria, foi o plano que a pessoa seguiu: avança até lá.
  const length = planned(state, steps, verdict.done, reached)
  if (length === 1) {
    player.next()
    return
  }
  if (length > 1 && turns.length > 0) {
    player.follow(steps.slice(0, length), steps.slice(length))
    return
  }
  if (turns.length === 0) {
    turnedOver(player, verdict, cameraFacesUser, turning)
    return
  }
  const remaining = physicalTurns(state, steps)
  const left = verdict.mistake ? recover(verdict.turns, remaining) : remaining.slice(after(remaining, verdict.done))
  // O que foi feito fora do previsto continua na lição em que aconteceu.
  const lesson = steps[0]?.lesson
  const history = lesson ? executed.map((move) => ({ ...move, lesson })) : executed
  player.follow(history, plan(reached, left, cameraFacesUser, turning))
}
