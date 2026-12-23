import { FACES, centerIndex, type Face } from '../cube/geometry'
import { applyMove, applyMoves, isInner, isRotation, movesCenters, parseMoves, splitInner, type Move, type MoveBase, type Turns } from '../cube/moves'
import { SOLVED } from '../cube/state'
import type { GuidedMove } from './lesson'

export { isRotation }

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

/**
 * O que uma lista de passos faz no cubo, escrito pela cor do centro: não depende
 * da posição na mão. As viradas ficam de fora, menos as de dentro de uma fórmula.
 * Estas, e os giros que levam os centros, mantêm a letra: só valem com o `grip` deles.
 */
export function physicalTurns(state: string, steps: readonly GuidedMove[]): GuidedMove[] {
  const turns: GuidedMove[] = []
  let held = state
  for (const step of steps) {
    if (!movesCenters(step)) turns.push({ ...step, base: held[centerIndex(step.base as Face)] as MoveBase })
    else {
      if (isInner(step) || step.formula) turns.push(step)
      held = applyMove(held, step)
    }
  }
  return turns
}

/** As faces que cada giro da lista mexe, pela cor do centro; as viradas não contam. M e S mexem duas. */
export function faceTurns(state: string, steps: readonly Move[]): Move[][] {
  const turns: Move[][] = []
  let held = state
  for (const step of steps) {
    if (!isRotation(step)) {
      const faces = isInner(step) ? splitInner(step).faces : [step]
      turns.push(faces.map(({ base, turns: n }) => ({ base: held[centerIndex(base as Face)] as MoveBase, turns: n })))
    }
    held = applyMove(held, step)
  }
  return turns
}

export interface PlanOptions {
  /** Cubo como está na mão agora. Os giros da solução são escritos pela cor do centro. */
  readonly start?: string
  /** Face a evitar além da de trás: a que a câmera não consegue conferir. */
  readonly avoid?: Face | null
  /** Face que a câmera vê. Um giro que não muda nada nela custa mais. */
  readonly sees?: Face | null
  /** Permite virar o cubo no meio de uma fórmula, para a câmera ver todos os giros. */
  readonly turning?: boolean
}

/** Mais que uma virada, para ela vir antes do giro quando isso o deixa à vista. */
const UNSEEN = 4

/**
 * Para cada giro, as faces (pela cor do centro) em que ele aparece: a imagem
 * muda, e de um jeito que não se confunde com o mesmo giro para o outro lado.
 * Com `surely`, trocar só vermelho por laranja não conta: em luz quente, são quase iguais.
 */
function telltales(solution: readonly GuidedMove[], start: string, surely: boolean): readonly ReadonlySet<Face>[] {
  let cube = start
  return solution.map((move) => {
    if (movesCenters(move)) {
      const { grip } = move
      if (grip) cube = applyMoves(cube, regrip(poseOf(centersOf(cube)), grip.up, grip.front)[0]!.steps)
      cube = applyMove(cube, move)
      return new Set<Face>()
    }
    const base = poseOf(cube).place[move.base as Face]
    const [now, ...turned] = [0, 1, 2, 3].map((turns) => (turns ? applyMove(cube, { base, turns: turns as Turns }) : cube))
    const done = turned[move.turns - 1]!
    const face = (state: string, f: Face) => {
      const letters = state.slice(centerIndex(f) - 4, centerIndex(f) + 5)
      return surely ? letters.replaceAll('L', 'R') : letters
    }
    const seen = new Set(FACES.filter((f) => [now!, ...turned].every((other) => other === done || face(other, f) !== face(done, f)))
      .map((f) => cube[centerIndex(f)] as Face))
    cube = done
    return seen
  })
}
/** Para virar o cubo só importam os centros. */
const centersOf = (state: string) => [...state].map((color, i) => (i % 9 === 4 ? color : '.')).join('')

/**
 * Transforma a solução em passos fáceis de seguir: troca os giros da face de
 * trás por viradas do cubo inteiro, usando o menor número possível delas. Cada
 * giro já sai escrito para a posição em que o cubo estará naquele momento. Um
 * giro com `grip` só é feito com aqueles centros em cima e na frente; é o que
 * mantém as fórmulas inteiras, mesmo com giros que a câmera não vê. Os que levam
 * os centros já vêm com a letra da mão, e o `grip` deles diz a posição.
 *
 * Com `turning`, a fórmula ainda começa na posição do tutorial, mas o cubo pode ser
 * virado no meio dela. As que têm giros que levam os centros continuam inteiras.
 */
export function planSteps(solution: readonly GuidedMove[], { start = SOLVED, avoid = null, sees = null, turning = false }: PlanOptions = {}): GuidedMove[] {
  const seen = sees && telltales(solution, start, turning)
  const whole = new Set(solution.filter(movesCenters).map((move) => move.lesson))
  let routes: Route[] = [{ cost: 0, steps: [], pose: poseOf(centersOf(start)) }]
  for (const [done, move] of solution.entries()) {
    // Entre planos iguais, vira o cubo o mais tarde possível: o giro que já dá para fazer vem antes.
    const haste = (solution.length - done) * 1e-4
    // Guarda só o melhor caminho até cada uma das 24 posições.
    const best = new Map<string, Route>()
    const loose = turning && move.formula && !whole.has(move.lesson)
    const fixed = move.formula && !loose
    const consider = (route: Route) => {
      const carries = movesCenters(move)
      const base = carries ? move.base : route.pose.place[move.base as Face]
      // Dentro de uma fórmula a posição já está decidida, e a de trás vale como qualquer outra.
      const cost = route.cost + (fixed ? 1 : base === avoid ? TURN_COST.B : TURN_COST[base as Face])
        + (seen && !fixed && !seen[done]!.has(route.pose.state[centerIndex(sees)] as Face) ? UNSEEN : 0)
      const pose = carries ? poseOf(applyMove(route.pose.state, move)) : route.pose
      const known = best.get(pose.state)
      if (!known || cost < known.cost)
        best.set(pose.state, { cost, steps: [...route.steps, { ...move, base }], pose })
    }
    const { grip, lesson } = move
    const held = (route: Route, front?: Face, aside = false) => regrip(route.pose, grip!.up, front).map(({ cost, steps, pose }): Route =>
      ({ cost: route.cost + cost + (steps.length > 0 ? haste : 0), steps: [...route.steps, ...steps.map((s) => ({ ...s, lesson, ...(aside && { aside }) }))], pose }))
    for (const route of routes) {
      if (grip) {
        // A lição diz como segurar o cubo no começo da fórmula: só depois disso ele pode virar.
        const ready = loose && move.written?.at !== 0 ? [route] : held(route, grip.front)
        for (const option of loose ? ready.flatMap((r) => held(r, undefined, true)) : ready) consider(option)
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

/** Cores que orientam a pessoa: como segurar e, num giro de uma face só, qual mexer. */
export function centersAt(state: string, move: Move) {
  const held = isRotation(move) ? applyMove(state, move) : state
  const color = (face: Face) => held[centerIndex(face)] as Face
  return { front: color('F'), up: color('U'), turning: movesCenters(move) ? null : color(move.base as Face) }
}
