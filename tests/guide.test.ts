import { describe, expect, it } from 'vitest'
import { applyMoves, formatMoves, parseMoves } from '../src/cube/moves'
import { randomState, seededRandom } from '../src/cube/scramble'
import { SOLVED, isSolved } from '../src/cube/state'
import { centersAt, faceTurns, isRotation, physicalTurns, planSteps, progressAt } from '../src/guide/plan'
import { plan } from '../src/track/follow'
import { solveCfop } from '../src/solver/cfop'
import { solveLayers } from '../src/solver/layers'
import { solve } from '../src/solver/solve'

describe('passos do guia', () => {
  it('resolvem 1.000 cubos sem usar a face de trás e com poucas viradas', () => {
    const random = seededRandom(41)
    let rotations = 0
    for (let i = 0; i < 1000; i++) {
      // Parte de qualquer posição na mão, como depois do escaneamento.
      const state = applyMoves(randomState(random), parseMoves(['', 'y', 'x', "z' y2", 'x2 y'][i % 5]!))
      const solution = solve(state)
      const steps = planSteps(solution)
      if (!isSolved(applyMoves(state, steps))) throw new Error(`Não resolveu ${state}`)
      expect(steps.filter((m) => !isRotation(m)).map((m) => m.turns)).toEqual(solution.map((m) => m.turns))
      expect(steps.some((m) => m.base === 'B')).toBe(false)
      expect(steps.some((m, k) => isRotation(m) && (k === steps.length - 1 || isRotation(steps[k + 1]!)))).toBe(false)
      rotations += steps.filter(isRotation).length
    }
    expect(rotations / 1000).toBeLessThan(3)
  })
  it('não vira o cubo quando não precisa', () => {
    expect(formatMoves(planSteps(parseMoves("R U2 F' L D")))).toBe("R U2 F' L D")
    expect(planSteps([])).toEqual([])
  })
  it('vira uma vez só e reescreve os giros seguintes', () => {
    const solution = parseMoves('B U B2 R')
    const steps = planSteps(solution)
    expect(steps.filter(isRotation)).toHaveLength(1)
    const back = applyMoves(SOLVED, parseMoves("R' B2 U' B'"))
    expect(isSolved(applyMoves(back, steps))).toBe(true)
  })
  it('com a câmera, a virada vem antes do giro que ela não veria', () => {
    // Caso real: com o verde para a câmera, girar a face de baixo não muda nada na imagem.
    const start = applyMoves(SOLVED, parseMoves("y2 U2 B2 D2"))
    const solution = parseMoves('D2 F2 U2')
    const seen = (sees: 'B' | null) => {
      const steps = planSteps(solution, { start, avoid: 'F', sees })
      expect(isSolved(applyMoves(start, steps))).toBe(true)
      let hidden = 0
      let held = start
      for (const step of steps) {
        const next = applyMoves(held, [step])
        if (!isRotation(step) && next.slice(45) === held.slice(45)) hidden++
        held = next
      }
      return { hidden, rotations: steps.filter(isRotation).length }
    }
    expect(seen(null).hidden).toBeGreaterThan(0)
    expect(seen('B').hidden).toBe(0)
    expect(seen('B').rotations).toBeLessThanOrEqual(seen(null).rotations + 1)
  })
  it.each([['camadas', solveLayers, 1, 1], ['cfop', solveCfop, 1.5, 0]] as const)('vira o cubo no meio das fórmulas para a câmera ver os giros: %s', (_, solver, limit, front) => {
    const random = seededRandom(43)
    const count = 60
    let [hidden, before, rotations] = [0, 0, 0]
    for (let i = 0; i < count; i++) {
      const start = randomState(random)
      const solution = solver(start)
      const whole = plan(start, solution, true)
      const steps = plan(start, solution, true, true)
      expect(isSolved(applyMoves(start, steps))).toBe(true)
      // As mesmas camadas, na mesma ordem: só a posição na mão muda.
      expect(faceTurns(start, steps)).toEqual(faceTurns(start, whole))
      // Quem passa a decorar no meio do caminho volta a ter a fórmula inteira.
      const half = Math.floor(steps.length / 2)
      const middle = applyMoves(start, steps.slice(0, half))
      const back = plan(middle, physicalTurns(middle, steps.slice(half)), true)
      expect(isSolved(applyMoves(middle, back))).toBe(true)
      const unseen = (list: typeof steps) => {
        let held = start
        return list.filter((step) => {
          const next = applyMoves(held, [step])
          const same = !isRotation(step) && next.slice(45) === held.slice(45)
          held = next
          return same
        }).length
      }
      for (const list of [whole, back]) for (const step of list) {
        expect(step.aside).toBeUndefined()
        if (step.written) expect(formatMoves([step])).toBe(step.written.formula.split(' ')[step.written.at])
      }
      hidden += unseen(steps)
      before += unseen(whole)
      rotations += steps.filter(isRotation).length
      // A fórmula começa como a lição manda segurar: as viradas a mais só vêm depois.
      steps.forEach((step, k) => {
        if (step.written?.at !== 0 || isRotation(step)) return
        let ready = k
        while (steps[ready - 1]?.aside) ready--
        const { up, front: facing } = centersAt(applyMoves(start, steps.slice(0, ready)), step)
        expect([up, facing]).toEqual([step.grip!.up, step.grip!.front])
      })
    }
    expect(hidden / count).toBeLessThan(limit)
    expect(before / count).toBeGreaterThan(3)
    expect(rotations / count).toBeLessThan(front ? 42 : 16)
  })
  it('conta só os giros no progresso', () => {
    const steps = parseMoves("R y U x' F")
    expect(steps.map((_, i) => progressAt(steps, i).turn)).toEqual([1, 2, 2, 3, 3])
    expect(progressAt(steps, 0).total).toBe(3)
  })
  it('informa as cores da posição certa', () => {
    const [turn, rotation] = parseMoves('R y')
    expect(centersAt(SOLVED, turn!)).toEqual({ front: 'F', up: 'U', turning: 'R' })
    // Numa virada, descreve como o cubo fica depois dela.
    expect(centersAt(SOLVED, rotation!)).toEqual({ front: 'R', up: 'U', turning: null })
  })
})
