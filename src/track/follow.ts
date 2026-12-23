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
 * do que ela enxerga, então é trocado por uma virada do cubo.
 */
export const plan = (state: string, turns: readonly GuidedMove[], cameraFacesUser: boolean | null) =>
  planSteps(turns, { start: state, avoid: cameraFacesUser ? 'F' : null })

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
function turnedOver(player: Player, verdict: Extract<Verdict, { kind: 'follow' }>, cameraFacesUser: boolean) {
  const { state, index } = player
  const steps = player.steps.slice(index)
  const lesson = steps[0]?.lesson
  const label = (moves: readonly Move[]): GuidedMove[] => moves.map((move) => (lesson ? { ...move, lesson } : { ...move }))
  let since = index
  while (since > 0 && isRotation(player.steps[since - 1]!) && player.steps[since - 1]!.lesson === lesson) since--
  const from = applyMoves(state, invertAll(player.steps.slice(since, index)))
  const history = label(rotationsBetween(holdingOf(from), verdict.holding))
  const moved = applyMoves(state, rotationsBetween(holdingOf(state), verdict.holding))
  const pending = leading(steps)
  const goal = steps.slice(0, pending).reduce(rotateHolding, holdingOf(state))
  const rest = pending > 0
    ? [...label(rotationsBetween(verdict.holding, goal)), ...steps.slice(pending)]
    : plan(moved, physicalTurns(state, steps), cameraFacesUser)
  player.turnedOver(index - since, history, rotationsBetween(holdingOf(state), verdict.holding), rest)
}

/** Leva a tela até onde o cubo real está e refaz os passos que faltam, se preciso. */
export function applyVerdict(player: Player, verdict: Extract<Verdict, { kind: 'follow' }>, cameraFacesUser: boolean) {
  const { state, index } = player
  const steps = player.steps.slice(index)
  const turns = verdict.turns.map(({ base, turns: n }) => ({ base: FACE_TURNS.find((f) => state[centerIndex(f as Face)] === base)!, turns: n }))
  const executed = [...turns, ...rotationsBetween(holdingOf(state), verdict.holding)]
  const asPlanned = executed.length === 1 && executed[0]!.base === steps[0]?.base && executed[0]!.turns === steps[0].turns
  if (asPlanned) {
    player.next()
    return
  }
  if (turns.length === 0) {
    turnedOver(player, verdict, cameraFacesUser)
    return
  }
  const remaining = physicalTurns(state, steps)
  const left = verdict.mistake ? recover(verdict.turns[0]!, remaining) : remaining.slice(verdict.turns.length)
  // O que foi feito fora do previsto continua na lição em que aconteceu.
  const lesson = steps[0]?.lesson
  const history = lesson ? executed.map((move) => ({ ...move, lesson })) : executed
  player.follow(history, plan(applyMoves(state, executed), left, cameraFacesUser))
}
