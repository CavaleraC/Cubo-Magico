import { describe, expect, it } from 'vitest'
import { applyMoves, formatMoves, parseMoves } from '../src/cube/moves'
import { randomState, seededRandom } from '../src/cube/scramble'
import { SOLVED, isSolved } from '../src/cube/state'
import { centersAt, isRotation, planSteps, progressAt } from '../src/guide/plan'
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
