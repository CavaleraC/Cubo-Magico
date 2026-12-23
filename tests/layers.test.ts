import { describe, expect, it } from 'vitest'
import { centerIndex, type Face } from '../src/cube/geometry'
import { applyMove, applyMoves, formatMoves, parseMoves } from '../src/cube/moves'
import { randomMoves, randomState, seededRandom } from '../src/cube/scramble'
import { SOLVED, isSolved } from '../src/cube/state'
import { DEFAULT_COLOR_NAMES } from '../src/cube/validate'
import { STAGES as ALL_STAGES, type GuidedMove } from '../src/guide/lesson'
import { markedStickers, slotStickers } from '../src/guide/focus'
import { isRotation, physicalTurns, planSteps } from '../src/guide/plan'
import { solveLayers } from '../src/solver/layers'

const STAGES = ALL_STAGES.camadas
const HOLDS = ['', 'y', 'x', "z' y2", 'x2 y']
/** As do tutorial do CuboVelocidade, copiadas letra por letra. */
const FORMULAS = [
  "R U R'", "L' U' L", "R U2 R' U' R U R'", "U R U' R' U' F' U F", "U' L' U L U F U' F'",
  "F R U R' U' F'", "R U R' U R U2 R'", "R B' R F2 R' B R F2 R2", "F2 U L R' F2 L' R U F2", "F2 U' L R' F2 L' R U' F2",
]
/** Passos seguidos da mesma lição. */
function groups(steps: readonly GuidedMove[]) {
  const out: GuidedMove[][] = []
  for (const step of steps) {
    if (step.lesson && out.at(-1)?.[0]!.lesson === step.lesson) out.at(-1)!.push(step)
    else out.push([step])
  }
  return out
}
const cubes = (seed: number, count: number) => {
  const random = seededRandom(seed)
  return Array.from({ length: count }, (_, i) => applyMoves(randomState(random), parseMoves(HOLDS[i % 5]!)))
}

describe('método de camadas', () => {
  it('resolve 1.000 cubos, com etapas em ordem, a cruz com o branco em cima e o resto com o amarelo', () => {
    let total = 0
    for (const state of cubes(51, 1000)) {
      const steps = planSteps(solveLayers(state), { start: state })
      if (!isSolved(applyMoves(state, steps))) throw new Error(`Não resolveu ${state}`)
      let held = state
      let stage = 0
      for (const step of steps) {
        expect(step.lesson!.stage).toBeGreaterThanOrEqual(stage)
        stage = step.lesson!.stage
        if (!isRotation(step)) expect(held[centerIndex('U')]).toBe(stage === 0 ? 'U' : 'D')
        held = applyMove(held, step)
      }
      expect(steps.some((m) => m.base === 'B' && !m.formula)).toBe(false)
      total += steps.filter((m) => !isRotation(m)).length
    }
    expect(total / 1000).toBeLessThan(120)
  })

  it('continua da etapa em que o cubo está, mesmo com a camada de baixo girada', () => {
    for (const state of cubes(53, 150)) {
      const steps = planSteps(solveLayers(state), { start: state })
      for (let stage = 1; stage < STAGES.length; stage++) {
        const cut = steps.findIndex((m) => m.lesson!.stage >= stage)
        if (cut < 0) continue
        const stopped = applyMoves(state, steps.slice(0, cut))
        const rest = solveLayers(stopped)
        expect(rest[0]!.lesson!.stage).toBeGreaterThanOrEqual(stage)
        // Só a cruz e a primeira camada podem girar inteiras sem desmanchar outra coisa.
        if (stage !== 1 && stage !== 2) continue
        const white = stage === 1 ? 'U' : 'D'
        const turned = applyMoves(stopped, parseMoves(white + ['', '2', "'"][cut % 3]!))
        const [first, ...others] = solveLayers(turned)
        expect(first).toMatchObject({ base: 'U', lesson: { stage: 0 } })
        expect(others.every((m) => m.lesson!.stage >= stage)).toBe(true)
        expect(isSolved(applyMoves(turned, planSteps([first!, ...others], { start: turned })))).toBe(true)
      }
    }
  })

  it('mostra as fórmulas sempre escritas do mesmo jeito', () => {
    const used = new Set<string>()
    for (const [n, state] of cubes(52, 300).entries())
      for (const group of groups(planSteps(solveLayers(state), { start: state, avoid: n % 2 ? 'F' : null }))) {
        const formula = group.filter((m) => m.formula)
        if (formula.length === 0) continue
        // As viradas vêm antes: no meio da fórmula não há nenhuma.
        const from = group.findIndex((m) => m.formula)
        if (group.slice(from).some(isRotation)) throw new Error(`${formatMoves(group)} | ${group[0]!.lesson!.text}`)
        const text = formatMoves(formula)
        if (!FORMULAS.includes(text)) throw new Error(`Fórmula diferente: ${text}`)
        used.add(text)
      }
    expect(used.size).toBe(FORMULAS.length)
  })

  it('cada etapa termina com o que ela promete, e nada antes se perde', () => {
    const isHome = (s: string, stickers: readonly number[]) => stickers.every((i) => s[i] === s[Math.floor(i / 9) * 9 + 4])
    for (const state of cubes(53, 300)) {
      const steps = planSteps(solveLayers(state), { start: state })
      let held = state
      const reached: string[] = []
      steps.forEach((step, i) => {
        held = applyMove(held, step)
        const next = steps[i + 1]?.lesson?.stage ?? STAGES.length
        for (let s = reached.length; s < next; s++) reached.push(held)
      })
      const crossOnTop = [1, 3, 5, 7, 10, 19, 37, 46]
      const whiteCross = [28, 30, 32, 34, 25, 16, 43, 52]
      const firstLayer = [...whiteCross, 27, 29, 33, 35, 24, 26, 15, 17, 42, 44, 51, 53]
      const twoLayers = [...firstLayer, 21, 23, 12, 14, 39, 41, 48, 50]
      expect(isHome(reached[0]!, crossOnTop)).toBe(true)
      expect(isHome(reached[1]!, firstLayer)).toBe(true)
      expect(isHome(reached[2]!, twoLayers)).toBe(true)
      expect(isHome(reached[3]!, [...twoLayers, 1, 3, 5, 7])).toBe(true)
      const yellowFace = [...twoLayers, 0, 1, 2, 3, 5, 6, 7, 8]
      expect(isHome(reached[4]!, yellowFace)).toBe(true)
      expect(isHome(reached[5]!, [...yellowFace, 9, 11, 18, 20, 36, 38, 45, 47])).toBe(true)
      expect(isSolved(reached[6]!)).toBe(true)
    }
  })

  it('os textos descrevem o que está no cubo na hora da fórmula', () => {
    const seen = new Set<string>()
    for (const state of cubes(54, 400)) {
      let held = state
      const names = (i: number) => DEFAULT_COLOR_NAMES[held[i] as Face]
      for (const group of groups(planSteps(solveLayers(state), { start: state }))) {
        for (const [i, step] of group.entries()) {
          if (step.formula && !group[i - 1]?.formula) {
            const { text } = step.lesson!
            const check = (key: string, ok: boolean) => {
              seen.add(key)
              if (!ok) throw new Error(`${text}\n${held}`)
            }
            const yellow = (...at: number[]) => at.every((k) => held[k] === 'D')
            const home = (...at: number[]) => at.every((k) => held[k] === held[Math.floor(k / 9) * 9 + 4])
            if (text.includes('branco para cima,')) check('cima', held[8] === 'U' && text.includes(names(22)) && text.includes(names(13)))
            else if (text.includes('branco para a direita')) check('direita', held[9] === 'U' && home(20) && text.includes(names(13)))
            else if (text.includes('branco para a esquerda')) check('esquerda', held[38] === 'U' && home(18) && text.includes(names(40)))
            else if (text.includes('vai para a direita')) check('meio direita', home(19) && held[7] === held[13] && text.includes(names(22)))
            else if (text.includes('vai para a esquerda')) check('meio esquerda', home(19) && held[7] === held[40] && text.includes(names(22)))
            else if (text.includes('só há o ponto')) check('ponto', [1, 3, 5, 7].every((k) => held[k] !== 'D'))
            else if (text.includes('forma uma linha')) check('linha', yellow(3, 5))
            else if (text.includes('um L')) check('L', yellow(1, 3))
            else if (text.includes('em diagonal')) check('diagonal', yellow(8, 0, 18, 11))
            else if (text.includes('lados opostos')) check('vizinhas opostas', yellow(8, 2, 18, 47))
            else if (text.includes('do mesmo lado')) check('vizinhas juntas', yellow(0, 2, 18, 20))
            else if (text.includes('pares opostos')) check('quatro em pares', yellow(9, 11, 36, 38))
            else if (text.includes('só um lado tem')) check('quatro', yellow(36, 38, 20, 45))
            else if (text.includes('peixe')) check(held[20] === 'D' ? 'peixe' : 'peixe contrário', yellow(6) && (yellow(20, 11, 47) || yellow(9, 45, 36)))
            else if (text.includes('Este lado tem')) check('par', held[18] === held[20])
            else if (text.includes('Nenhum lado')) check('sem par', [[18, 20], [9, 11], [45, 47], [36, 38]].every(([a, b]) => held[a!] !== held[b!]))
            else if (text.includes('ir para a esquerda')) check('horário', home(45, 46, 47) && held[19] === held[40])
            else if (text.includes('ir para a direita')) check('anti-horário', home(45, 46, 47) && held[19] === held[13])
            else if (text.includes('Nenhuma face')) check('nenhuma pronta', [19, 10, 46, 37].every((k) => !home(k)))
            else if (/Tire-[ao]/.test(text)) seen.add('tirar')
            else throw new Error(`Texto sem conferência: ${text}`)
          }
          held = applyMove(held, step)
        }
      }
    }
    expect(seen.size).toBe(21)
  })

  it('cada lição destaca peças que existem, e a peça termina no lugar marcado', () => {
    const yellowUp = (s: string) => [1, 3, 5, 7].filter((k) => s[k] === 'D')
    for (const state of cubes(59, 300)) {
      let held = state
      const all = groups(planSteps(solveLayers(state), { start: state }))
      for (const [n, group] of all.entries()) {
        const { visual, text } = group[0]!.lesson!
        expect(visual).toBeDefined()
        const { marks, slots, formula } = visual!
        const start = markedStickers(held, marks)
        expect(start.length).toBeGreaterThanOrEqual(marks.length)
        expect(group.some((m) => m.formula)).toBe(formula !== undefined)
        const before = applyMoves(held, group.slice(0, group.findIndex((m) => m.formula)))
        held = applyMoves(held, group)
        if (slots) {
          const pieces = markedStickers(held, marks)
          if ([...pieces].sort().join() !== slots.flatMap((slot) => slotStickers(held, slot)).sort().join()) throw new Error(`Não chegou ao lugar: ${text}`)
        }
        // O que o texto promete sobre a fórmula.
        if (text.includes('o ponto em um L')) expect(yellowUp(held).length === 2 && !(held[1] === held[7] || held[3] === held[5])).toBe(true)
        if (text.includes('em uma linha')) expect([[1, 7], [3, 5]].some(([a, b]) => held[a!] === 'D' && held[b!] === 'D')).toBe(true)
        if (text.includes('completa a cruz')) expect(yellowUp(held)).toHaveLength(4)
        const paired = [[18, 20], [9, 11], [45, 47], [36, 38]].filter(([a, b]) => held[a!] === held[b!]).length
        if (text.includes('na ordem certa.') && formula) expect(paired).toBe(4)
        if (text.includes('fica com o par')) expect(paired).toBe(1)
        if (text.includes('uma face fica pronta')) expect(before).not.toBe(held)
        // Uma lição por peça: a mesma busca não aparece duas vezes seguidas.
        if (slots && all[n + 1]) expect(all[n + 1]![0]!.lesson!.visual!.find === visual!.find && all[n + 1]![0]!.lesson!.stage === group[0]!.lesson!.stage).toBe(false)
      }
    }
  })

  it('monta a cruz direto na face branca, um meio por vez, sem perder os anteriores', () => {
    const isHome = (s: string, [a, b]: readonly number[]) => s[a!] === 'U' && s[b!] === s[Math.floor(b! / 9) * 9 + 4]
    let turns = 0
    for (const state of cubes(60, 300)) {
      let held = state
      let placed: string[] = []
      for (const group of groups(planSteps(solveLayers(state), { start: state }))) {
        if (group[0]!.lesson!.stage > 0) break
        const own = group.filter((m) => !isRotation(m)).length
        expect(own).toBeLessThanOrEqual(6)
        turns += own
        held = applyMoves(held, group)
        const now = [[7, 19], [5, 10], [1, 46], [3, 37]].filter((edge) => isHome(held, edge)).map(([, b]) => held[b!]!)
        expect(placed.every((color) => now.includes(color))).toBe(true)
        expect(now.length).toBeGreaterThan(placed.length)
        placed = now
      }
      expect(placed).toHaveLength(4)
    }
    expect(turns / 300).toBeLessThan(12)
  })

  it('com a webcam, resolve sem giros escondidos fora das fórmulas', () => {
    let rotations = 0
    for (const state of cubes(55, 300)) {
      const steps = planSteps(solveLayers(state), { start: state, avoid: 'F' })
      expect(isSolved(applyMoves(state, steps))).toBe(true)
      expect(steps.some((m) => (m.base === 'B' || m.base === 'F') && !m.formula)).toBe(false)
      rotations += steps.filter(isRotation).length
    }
    expect(rotations / 300).toBeLessThan(20)
  })

  it('refazer o plano no meio do caminho conserva lições e resolve', () => {
    const random = seededRandom(56)
    for (const state of cubes(57, 100)) {
      const steps = planSteps(solveLayers(state), { start: state })
      const at = Math.floor(random() * steps.length)
      const middle = applyMoves(state, steps.slice(0, at))
      const turned = applyMoves(middle, parseMoves(HOLDS[Math.floor(random() * 5)]!))
      const left = physicalTurns(middle, steps.slice(at))
      const again = planSteps(left, { start: turned, avoid: 'F' })
      expect(isSolved(applyMoves(turned, again))).toBe(true)
      expect(new Set(again.map((m) => m.lesson)).size).toBe(new Set(left.map((m) => m.lesson)).size)
    }
  })

  it('aceita cubos resolvidos e quase resolvidos', () => {
    expect(solveLayers(SOLVED)).toEqual([])
    const random = seededRandom(58)
    for (let i = 0; i < 300; i++) {
      const state = applyMoves(applyMoves(SOLVED, randomMoves(i % 4, random)), parseMoves(HOLDS[i % 5]!))
      expect(isSolved(applyMoves(state, planSteps(solveLayers(state), { start: state })))).toBe(true)
    }
  })
})
