import { formatMoves } from '../cube/moves'
import type { GuidedMove, Lesson } from './lesson'

/** Quanto o guia entrega: cada giro, tudo menos a fórmula, ou só o objetivo. */
export const HELPS = ['guiado', 'dicas', 'memoria'] as const
export type Help = (typeof HELPS)[number]

/** Este passo fica por conta da pessoa? As partes sem fórmula são sempre guiadas: nelas não há o que decorar. */
export const isHidden = (step: GuidedMove, help: Help) =>
  help !== 'guiado' && step.lesson?.visual?.formula !== undefined && (help === 'memoria' || step.formula === true)

/** Quantos passos seguidos, a partir do primeiro, a pessoa faz sozinha. Não passa da lição. */
export function hiddenRun(steps: readonly GuidedMove[], help: Help): number {
  const end = steps.findIndex((step) => step.lesson !== steps[0]?.lesson || !isHidden(step, help))
  return end < 0 ? steps.length : end
}

/**
 * Quantos passos a câmera pode encontrar já feitos. Numa lição de fórmula são todos os
 * que faltam nela: quem sabe a fórmula emenda também os giros que a preparam.
 */
export function lessonRun(steps: readonly GuidedMove[], help: Help): number {
  const lesson = steps[0]?.lesson
  if (help === 'guiado' || !lesson?.visual?.formula) return 0
  const end = steps.findIndex((step) => step.lesson !== lesson)
  return end < 0 ? steps.length : end
}

/** Como a pessoa fez uma fórmula, do melhor ao que mais pede treino. */
export const OUTCOMES = ['sozinho', 'guiado', 'dica', 'erro'] as const
export type Outcome = (typeof OUTCOMES)[number]

/** Uma fórmula no resumo, com todas as vezes em que apareceu. */
export interface Practiced {
  readonly formula: string
  /** Nome da etapa em que ela serve. */
  readonly stage: string
  readonly times: number
  /** Em quantas a pessoa não pediu ajuda nem errou. */
  readonly alone: number
  readonly outcome: Outcome
}

interface Entry { formula: string; stage: string; outcome: Outcome; finished: boolean }

/** Anota como cada fórmula saiu, para o resumo do fim. */
export class PracticeLog {
  private readonly entries = new Map<Lesson, Entry>()

  /** Uma lição começou. Sem fórmula, não há o que anotar. */
  meet(lesson: Lesson, steps: readonly GuidedMove[], stage: string) {
    const own = steps.filter((step) => step.lesson === lesson)
    const from = own.findIndex((step) => step.formula)
    if (from < 0 || this.entries.has(lesson)) return
    this.entries.set(lesson, { formula: own[from]!.written?.formula ?? formatMoves(own.slice(from)), stage, outcome: 'sozinho', finished: false })
  }

  /** Só piora: uma dica não some porque o giro seguinte saiu sem ajuda. Rever uma lição pronta não conta. */
  mark(lesson: Lesson, outcome: Outcome) {
    const entry = this.entries.get(lesson)
    if (entry && !entry.finished && OUTCOMES.indexOf(outcome) > OUTCOMES.indexOf(entry.outcome)) entry.outcome = outcome
  }

  finish(lesson: Lesson) {
    const entry = this.entries.get(lesson)
    if (entry) entry.finished = true
  }

  /** Cada fórmula uma vez, na ordem em que apareceu. Vale o pior resultado dela. */
  summary(): Practiced[] {
    const found = new Map<string, Practiced>()
    for (const { formula, stage, outcome, finished } of this.entries.values()) {
      // Uma lição abandonada só conta se foi por um erro.
      if (!finished && outcome !== 'erro') continue
      const old = found.get(formula)
      const alone = outcome === 'sozinho' ? 1 : 0
      found.set(formula, old
        ? { ...old, times: old.times + 1, alone: old.alone + alone, outcome: OUTCOMES.indexOf(outcome) > OUTCOMES.indexOf(old.outcome) ? outcome : old.outcome }
        : { formula, stage, times: 1, alone, outcome })
    }
    return [...found.values()]
  }
}
