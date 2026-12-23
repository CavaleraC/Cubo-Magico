import { FACES, centerIndex, type Face } from '../cube/geometry'
import { applyMove, parseMoves, type Move, type MoveBase } from '../cube/moves'
import { SOLVED } from '../cube/state'
import type { GuidedMove } from './lesson'

export const isRotation = ({ base }: Move) => base === 'x' || base === 'y' || base === 'z'

/**
 * Esforço de cada ação para quem segura o cubo. Virar o cubo custa mais que
 * girar qualquer face visível, e girar a de trás custa mais que virar o cubo:
 * ela não aparece para quem olha, então o giro seria feito às cegas.
 */
const TURN_COST: Record<Face, number> = { U: 1, R: 1, F: 1, L: 1.02, D: 1.05, B: 100 }
const REPOSITION: readonly (readonly [Move, number])[] = [
  ["y", 3], ["y'", 3], ['x', 3.2], ["x'", 3.2], ['y2', 4], ['x2', 4.5],
].map(([text, cost]) => [parseMoves(text as string)[0]!, cost as number])

/** Onde está cada face do cubo original, depois das viradas. */
interface Pose { readonly state: string; readonly place: Record<Face, Face> }
const poseOf = (state: string): Pose => ({
  state,
  place: Object.fromEntries(FACES.map((f) => [state[centerIndex(f)], f])) as Record<Face, Face>,
})

interface Route { readonly cost: number; readonly steps: readonly GuidedMove[]; readonly pose: Pose }

interface Regrip { readonly cost: number; readonly steps: readonly Move[]; readonly pose: Pose }
/** São só 24 posições, consultadas a cada giro: guarda o que já foi calculado. */
const regrips = new Map<string, readonly Regrip[]>()

/** As viradas mais simples que deixam o cubo na posição pedida; uma para cada frente possível. */
function regrip(pose: Pose, up: Face, front?: Face): readonly Regrip[] {
  const key = `${pose.state}${up}${front ?? ''}`
  const known = regrips.get(key)
  if (known) return known
  const best = new Map([[pose.state, { cost: 0, steps: [] as readonly Move[], pose }]])
  // Três viradas bastam para qualquer uma das 24 posições.
  for (let round = 0; round < 3; round++)
    for (const from of [...best.values()])
      for (const [rotation, price] of REPOSITION) {
        const next = poseOf(applyMove(from.pose.state, rotation))
        const cost = from.cost + price
        if (cost < (best.get(next.state)?.cost ?? Infinity)) best.set(next.state, { cost, steps: [...from.steps, rotation], pose: next })
      }
  const found = [...best.values()].filter(({ pose: { place } }) => place[up] === 'U' && (!front || place[front] === 'F'))
  regrips.set(key, found)
  return found
}

/** Os giros de face de uma lista de passos, escritos pela cor do centro: não dependem da posição na mão. */
export function physicalTurns(state: string, steps: readonly GuidedMove[]): GuidedMove[] {
  const turns: GuidedMove[] = []
  let held = state
  for (const step of steps) {
    if (isRotation(step)) held = applyMove(held, step)
    else turns.push({ ...step, base: held[centerIndex(step.base as Face)] as MoveBase })
  }
  return turns
}

export interface PlanOptions {
  /** Cubo como está na mão agora. Os giros da solução são escritos pela cor do centro. */
  readonly start?: string
  /** Face a evitar além da de trás: a que a câmera não consegue conferir. */
  readonly avoid?: Face | null
}

/**
 * Transforma a solução em passos fáceis de seguir: troca os giros da face de
 * trás por viradas do cubo inteiro, usando o menor número possível delas. Cada
 * giro já sai escrito para a posição em que o cubo estará naquele momento. Um
 * giro com `grip` só é feito com aqueles centros em cima e na frente; é o que
 * mantém as fórmulas inteiras, mesmo com giros que a câmera não vê.
 */
export function planSteps(solution: readonly GuidedMove[], { start = SOLVED, avoid = null }: PlanOptions = {}): GuidedMove[] {
  // Para virar o cubo só importam os centros.
  const centers = [...start].map((color, i) => (i % 9 === 4 ? color : '.')).join('')
  let routes: Route[] = [{ cost: 0, steps: [], pose: poseOf(centers) }]
  for (const [done, move] of solution.entries()) {
    // Entre planos iguais, vira o cubo o mais tarde possível: o giro que já dá para fazer vem antes.
    const haste = (solution.length - done) * 1e-4
    // Guarda só o melhor caminho até cada uma das 24 posições.
    const best = new Map<string, Route>()
    const consider = (route: Route) => {
      const base = route.pose.place[move.base as Face]
      // Dentro de uma fórmula a posição já está decidida, e a de trás vale como qualquer outra.
      const cost = route.cost + (move.formula ? 1 : base === avoid ? TURN_COST.B : TURN_COST[base])
      const known = best.get(route.pose.state)
      if (!known || cost < known.cost)
        best.set(route.pose.state, { cost, steps: [...route.steps, { ...move, base }], pose: route.pose })
    }
    const { grip, lesson } = move
    for (const route of routes) {
      if (grip) {
        for (const { cost, steps, pose } of regrip(route.pose, grip.up, grip.front))
          consider({ cost: route.cost + cost + (steps.length > 0 ? haste : 0), steps: [...route.steps, ...steps.map((s) => ({ ...s, lesson }))], pose })
        continue
      }
      consider(route)
      for (const [rotation, cost] of REPOSITION)
        consider({ cost: route.cost + cost + haste, steps: [...route.steps, rotation], pose: poseOf(applyMove(route.pose.state, rotation)) })
    }
    routes = [...best.values()]
  }
  return [...routes.reduce((a, b) => (b.cost < a.cost ? b : a)).steps]
}

export interface Progress {
  /** Número do giro atual, contando só giros de face. */
  readonly turn: number
  readonly total: number
}
export function progressAt(steps: readonly Move[], index: number): Progress {
  const turns = (list: readonly Move[]) => list.filter((m) => !isRotation(m)).length
  return { turn: turns(steps.slice(0, index)) + 1, total: turns(steps) }
}

/** Cores que orientam a pessoa: como segurar e, num giro, qual face mexer. */
export function centersAt(state: string, move: Move) {
  const held = isRotation(move) ? applyMove(state, move) : state
  const color = (face: Face) => held[centerIndex(face)] as Face
  return { front: color('F'), up: color('U'), turning: isRotation(move) ? null : color(move.base as Face) }
}
