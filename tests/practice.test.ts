import { describe, expect, it } from 'vitest'
import { randomState, seededRandom } from '../src/cube/scramble'
import type { GuidedMove, Lesson } from '../src/guide/lesson'
import { isRotation, planSteps } from '../src/guide/plan'
import { HELPS, PracticeLog, hiddenRun, isHidden, lessonRun } from '../src/guide/practice'
import { solveCfop } from '../src/solver/cfop'
import { solveLayers } from '../src/solver/layers'

const random = seededRandom(171)
const solutions = Array.from({ length: 60 }, (_, i) => {
  const state = randomState(random)
  return planSteps((i % 2 ? solveCfop : solveLayers)(state), { start: state, avoid: i % 3 ? 'F' : null })
})
const groups = (steps: readonly GuidedMove[]) => [...new Set(steps.map((m) => m.lesson!))].map((lesson) => steps.filter((m) => m.lesson === lesson))

describe('níveis de ajuda', () => {
  it('guiado não esconde nada; os outros só escondem lições com fórmula', () => {
    for (const steps of solutions) for (const step of steps) {
      const formula = step.lesson!.visual!.formula !== undefined
      expect(isHidden(step, 'guiado')).toBe(false)
      expect(isHidden(step, 'dicas')).toBe(step.formula === true)
      expect(isHidden(step, 'memoria')).toBe(formula)
    }
  })
  it('a parte escondida leva até o fim da lição e nunca passa dela', () => {
    for (const steps of solutions) for (const group of groups(steps)) {
      const at = steps.indexOf(group[0]!)
      const left = steps.slice(at)
      if (!group[0]!.lesson!.visual!.formula) {
        for (const help of HELPS) expect([hiddenRun(left, help), lessonRun(left, help)]).toEqual([0, 0])
        continue
      }
      expect(hiddenRun(left, 'memoria')).toBe(group.length)
      expect(lessonRun(left, 'dicas')).toBe(group.length)
      expect(lessonRun(left, 'guiado')).toBe(0)
      const from = group.findIndex((m) => m.formula)
      const run = hiddenRun(steps.slice(at + from), 'dicas')
      // Depois da fórmula, no máximo sobra virar o cubo.
      expect(group.slice(from + run).every(isRotation)).toBe(true)
    }
    expect(hiddenRun([], 'memoria')).toBe(0)
    expect(lessonRun([], 'memoria')).toBe(0)
  })
})

describe('resumo da prática', () => {
  const lesson = (): Lesson => ({ stage: 0, text: '' })
  const steps = (own: Lesson, bases = 'RU'): GuidedMove[] => [{ base: 'y', turns: 1, lesson: own }, ...[...bases].map((base) => ({ base, turns: 1, lesson: own, formula: true }) as GuidedMove)]
  it('junta as repetições de uma fórmula e guarda o pior resultado', () => {
    const log = new PracticeLog()
    const [a, b, c] = [lesson(), lesson(), lesson()]
    for (const own of [a, b]) log.meet(own, steps(own), 'pares')
    log.meet(c, steps(c, 'FR'), 'pares')
    log.mark(b, 'erro')
    log.mark(b, 'dica')
    for (const own of [a, b, c]) log.finish(own)
    expect(log.summary()).toEqual([
      { formula: 'R U', stage: 'pares', times: 2, alone: 1, outcome: 'erro' },
      { formula: 'F R', stage: 'pares', times: 1, alone: 1, outcome: 'sozinho' },
    ])
  })
  it('ignora lições sem fórmula ou abandonadas, mas não uma abandonada por erro', () => {
    const log = new PracticeLog()
    const [plain, left, wrong] = [lesson(), lesson(), lesson()]
    log.meet(plain, [{ base: 'U', turns: 1, lesson: plain }], 'cruz')
    log.finish(plain)
    log.meet(left, steps(left, 'L'), 'pares')
    log.meet(wrong, steps(wrong, 'D'), 'pares')
    log.mark(wrong, 'erro')
    expect(log.summary().map(({ formula }) => formula)).toEqual(['D'])
  })
  it('rever uma lição pronta não muda o resultado', () => {
    const log = new PracticeLog()
    const own = lesson()
    log.meet(own, steps(own), 'pares')
    log.finish(own)
    log.mark(own, 'dica')
    expect(log.summary()[0]!.outcome).toBe('sozinho')
  })
})
