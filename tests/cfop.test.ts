import { describe, expect, it } from 'vitest'
import type { Face } from '../src/cube/geometry'
import {
  INNER_TURNS, applyMove, applyMoves, formatMove, formatMoves, invertMoves, isInner, parseMoves, splitInner, type Move, type Turns,
} from '../src/cube/moves'
import { randomMoves, randomState, seededRandom } from '../src/cube/scramble'
import { SOLVED, isSolved } from '../src/cube/state'
import { DEFAULT_COLOR_NAMES } from '../src/cube/validate'
import { markedStickers, slotStickers } from '../src/guide/focus'
import { STAGES, type GuidedMove } from '../src/guide/lesson'
import { faceTurns, isRotation, physicalTurns, planSteps } from '../src/guide/plan'
import { solveCfop } from '../src/solver/cfop'
import { F2L, OLL, PLL } from '../src/solver/formulas'

const HOLDS = ['', 'y', 'x', "z' y2", 'x2 y']
const cubes = (seed: number, count: number) => {
  const random = seededRandom(seed)
  return Array.from({ length: count }, (_, i) => applyMoves(randomState(random), parseMoves(HOLDS[i % 5]!)))
}
/** Passos seguidos da mesma lição. */
function groups(steps: readonly GuidedMove[]) {
  const out: GuidedMove[][] = []
  for (const step of steps) {
    if (out.at(-1)?.[0]!.lesson === step.lesson) out.at(-1)!.push(step)
    else out.push([step])
  }
  return out
}
/** Adesivos da cruz e das duas camadas de baixo, com o amarelo em cima. */
const CROSS = [28, 30, 32, 34, 25, 16, 43, 52]
const TWO_LAYERS = [...Array(54).keys()].filter((i) => i > 8 && i % 9 > 2 || (i >= 27 && i < 36))
const isHome = (s: string, stickers: readonly number[]) => stickers.every((i) => s[i] === s[Math.floor(i / 9) * 9 + 4])
const isYellow = (s: string) => /^D{9}/.test(s)

describe('giros que levam a camada do meio', () => {
  const moves: Move[] = INNER_TURNS.flatMap((base) => ([1, 2, 3] as Turns[]).map((turns) => ({ base, turns })))
  it.each(moves)('$base$turns é o mesmo que as faces que ele mexe, com o cubo virado', (move) => {
    const state = randomState(seededRandom(1))
    const { faces, rotation } = splitInner(move)
    expect(applyMove(state, move)).toBe(applyMove(applyMoves(state, faces), rotation))
    expect(applyMoves(applyMove(state, move), invertMoves([move]))).toBe(state)
    expect(parseMoves(formatMove(move))).toEqual([move])
  })
  it('segue a notação oficial: Rw é R com o meio, M acompanha L e S acompanha F', () => {
    const state = randomState(seededRandom(2))
    const same = (a: string, b: string) => expect(applyMoves(state, parseMoves(a))).toBe(applyMoves(state, parseMoves(b)))
    same('Rw', "R M'")
    same('Fw', 'F S')
    same('x', "R M' L'")
    same('z', "F S B'")
  })
})

describe('fórmulas do CFOP', () => {
  const ready = applyMoves(SOLVED, parseMoves('x2'))
  const before = (formula: string) => applyMoves(ready, invertMoves(parseMoves(formula)))
  it('são 41 de F2L, 57 de OLL e 21 de PLL, sem repetir', () => {
    expect([F2L, OLL, PLL].map((list) => new Set(list.map(([formula]) => formula)).size)).toEqual([41, 57, 21])
  })
  it('cada F2L mexe só no lugar do seu par, do lado da mão indicada', () => {
    for (const [formula, hand] of F2L) {
      const slot = hand === 'direita' ? [23, 26, 12, 15, 29] : [21, 24, 41, 44, 27]
      const state = before(formula)
      expect(isHome(state, TWO_LAYERS.filter((i) => !slot.includes(i)))).toBe(true)
      expect(isHome(state, slot)).toBe(false)
    }
  })
  it('OLL e PLL não mexem nas camadas de baixo, e o PLL mantém o amarelo em cima', () => {
    for (const [formula] of [...OLL, ...PLL]) expect(isHome(before(formula), TWO_LAYERS)).toBe(true)
    for (const [formula] of OLL) expect(isYellow(before(formula))).toBe(false)
    for (const [formula] of PLL) expect(isYellow(before(formula))).toBe(true)
  })
})

describe('método CFOP', () => {
  it('resolve 1.000 cubos, com as etapas em ordem e o que cada uma promete', () => {
    let total = 0
    for (const state of cubes(151, 1000)) {
      const steps = planSteps(solveCfop(state), { start: state })
      let held = state
      const reached: string[] = []
      let stage = 0
      steps.forEach((step, i) => {
        if (step.lesson!.stage < stage) throw new Error(`Etapa fora de ordem em ${state}`)
        stage = step.lesson!.stage
        held = applyMove(held, step)
        // As viradas até a posição da etapa seguinte já são dela.
        const next = steps[i + 1]?.lesson?.stage ?? STAGES.cfop.length
        for (let s = reached.length; s < next; s++) reached.push(held)
      })
      // A inclinação no fim de um caso de PLL só existe na última etapa.
      if (!isHome(reached[0]!, CROSS)) throw new Error(`Cruz em ${state}`)
      if (!isHome(reached[1]!, TWO_LAYERS)) throw new Error(`F2L em ${state}`)
      if (!isHome(reached[2]!, TWO_LAYERS) || !isYellow(reached[2]!)) throw new Error(`OLL em ${state}`)
      if (!isSolved(reached[3]!)) throw new Error(`Não resolveu ${state}`)
      if (steps.some((m) => m.base === 'B' && !m.formula)) throw new Error(`Giro atrás em ${state}`)
      total += steps.filter((m) => !isRotation(m)).length
    }
    expect(total / 1000).toBeLessThan(65)
  })

  it('a cruz sai em no máximo 8 giros', () => {
    for (const state of cubes(152, 300)) expect(solveCfop(state).filter((m) => m.lesson!.stage === 0).length).toBeLessThanOrEqual(8)
  })

  it('usa uma fórmula só no OLL e uma no PLL, sempre escritas como no tutorial', () => {
    const lists = [[], F2L, OLL, PLL].map((list) => list.map(([formula]) => formula))
    const used = lists.map(() => new Set<string>())
    for (const [n, state] of cubes(153, 1500).entries()) {
      const count = [0, 0, 0, 0]
      for (const group of groups(planSteps(solveCfop(state), { start: state, avoid: n % 2 ? 'F' : null }))) {
        const from = group.findIndex((m) => m.formula)
        if (from < 0) continue
        const { stage } = group[0]!.lesson!
        // Da primeira letra à última, só o que está na fórmula. A virada que a fecha some com o cubo pronto.
        const text = formatMoves(group.slice(from))
        const formula = lists[stage]!.find((f) => f === text || (/ x'?$/.test(f) && f.replace(/ x'?$/, '') === text))
        if (!formula) throw new Error(`Fórmula diferente: ${text}`)
        used[stage]!.add(formula)
        count[stage]!++
      }
      expect(count[2]).toBeLessThanOrEqual(1)
      expect(count[3]).toBeLessThanOrEqual(1)
    }
    expect(used[2]!.size).toBe(57)
    expect(used[3]!.size).toBe(21)
  })

  it('sabe todos os casos de F2L, OLL e PLL, em qualquer posição', () => {
    const ready = applyMoves(SOLVED, parseMoves('x2'))
    const check = (state: string, stage: number, formulas: number) => {
      const solution = solveCfop(state)
      expect(isSolved(applyMoves(state, planSteps(solution, { start: state })))).toBe(true)
      expect(solution[0]!.lesson!.stage).toBe(stage)
      const used = new Set(solution.filter((m) => m.formula && m.lesson!.stage === stage).map((m) => m.lesson))
      expect(used.size).toBe(formulas)
    }
    for (const [stage, list] of [[1, F2L], [2, OLL], [3, PLL]] as const)
      for (const [formula] of list)
        for (const turn of ['', 'U', 'U2', "U'"]) for (const hold of ['', 'y', 'y2', "y'"])
          check(applyMoves(applyMoves(ready, invertMoves(parseMoves(formula))), parseMoves(`${turn} ${hold}`)), stage, 1)
  })

  it('continua da etapa em que o cubo está', () => {
    for (const state of cubes(154, 100)) {
      const steps = planSteps(solveCfop(state), { start: state })
      for (let stage = 1; stage < 4; stage++) {
        const cut = steps.findIndex((m) => m.lesson!.stage >= stage)
        if (cut >= 0) expect(solveCfop(applyMoves(state, steps.slice(0, cut)))[0]!.lesson!.stage).toBeGreaterThanOrEqual(stage)
      }
    }
  })

  it('os textos descrevem o que está no cubo na hora da fórmula', () => {
    const seen = new Set<string>()
    const CORNERS: Record<string, readonly number[]> = {
      'na frente, à direita': [8, 20, 9], 'atrás, à direita': [2, 11, 45], 'atrás, à esquerda': [0, 47, 36], 'na frente, à esquerda': [6, 38, 18],
    }
    const EDGES: Record<string, readonly number[]> = { 'na frente': [7, 19], 'à direita': [5, 10], atrás: [1, 46], 'à esquerda': [3, 37] }
    const SIDES: Record<string, string> = { 'para cima': 'U', 'para a frente': 'F', 'para trás': 'B', 'para a direita': 'R', 'para a esquerda': 'L' }
    for (const state of cubes(155, 400)) {
      let held = state
      for (const group of groups(planSteps(solveCfop(state), { start: state }))) for (const [i, step] of group.entries()) {
        if (step.formula && !group[i - 1]?.formula) {
          const { text, visual } = step.lesson!
          // As peças em destaque terminam nos lugares marcados.
          const { marks, slots } = visual!
          expect(markedStickers(held, marks).length).toBeGreaterThanOrEqual(marks.length)
          if (slots) {
            const end = applyMoves(held, group.slice(i))
            expect(markedStickers(end, marks).sort()).toEqual(slots.flatMap((slot) => slotStickers(end, slot)).sort())
          }
          const colorName = (at: number) => DEFAULT_COLOR_NAMES[held[at] as Face]
          const check = (key: string, ok: boolean) => { seen.add(key); if (!ok) throw new Error(`${key}: ${text}\n${held}`) }
          const pair = /^Encaixe o par (.+) e (.+) O par entra na frente, à (direita|esquerda)/.exec(`${visual!.goal} ${text}`)
          if (pair) {
            const right = pair[3] === 'direita'
            check('cores', pair[1] === colorName(22) && pair[2] === colorName(right ? 13 : 40))
            const own = [held[22]!, held[right ? 13 : 40]!].sort().join('')
            const corner = /quina em cima, (.+?), com o branco (para [^;]+);/.exec(text)
            const cornerAt = corner ? CORNERS[corner[1]!]! : right ? [29, 26, 15] : [27, 24, 44]
            const letters = cornerAt.map((k) => held[k]!)
            check('quina', [...letters].sort().join('') === [...own, 'U'].sort().join(''))
            const white = cornerAt[letters.indexOf('U')]!
            const side = corner?.[2] ?? /com o branco (para [^;]+);/.exec(text)?.[1]
            check(corner ? 'branco em cima' : side ? 'branco no lugar' : 'quina pronta', side ? 'URFDLB'[Math.floor(white / 9)] === SIDES[side] : white > 26 && white < 36)
            const edge = /meio em cima, (.+?), com o (\S+) para cima/.exec(text)
            const edgeAt = edge ? EDGES[edge[1]!]! : right ? [23, 12] : [21, 41]
            check('meio', edgeAt.map((k) => held[k]!).sort().join('') === own)
            if (edge) check('meio em cima', edge[2] === colorName(edgeAt[0]!))
            else check(text.includes('virado') ? 'meio virado' : 'meio pronto', text.includes('virado') !== (held[edgeAt[0]!] === held[22]))
          } else if (text.startsWith('OLL')) {
            const [back, left, right, front] = [1, 3, 5, 7].map((k) => held[k] === 'D')
            const count = [back, left, right, front].filter(Boolean).length
            if (text.includes('cruz amarela')) check('cruz', count === 4)
            else if (text.includes('deitada')) check('linha deitada', count === 2 && left! && right!)
            else if (text.includes('em pé')) check('linha em pé', count === 2 && back! && front!)
            else if (text.includes('nenhum')) check('ponto', count === 0)
            else check('L', count === 2 && text.includes(back ? 'pontas atrás' : 'pontas na frente') && text.includes(left ? 'à esquerda' : 'à direita'))
          } else if (text.startsWith('PLL')) {
            const corners = [[18, 20], [9, 11], [45, 47], [36, 38]].every(([a, b]) => held[a!] === held[b!])
            if (text.includes('só os meios')) check('só meios', corners)
            else check(text.includes('só as quinas') ? 'só quinas' : 'quinas e meios', !corners)
          } else check('soltar', text.startsWith('Nenhum par'))
        }
        held = applyMove(held, step)
      }
    }
    expect(seen.size).toBe(18)
  })

  it('com a webcam, resolve sem giros escondidos fora das fórmulas', () => {
    let rotations = 0
    for (const state of cubes(156, 300)) {
      const steps = planSteps(solveCfop(state), { start: state, avoid: 'F' })
      expect(isSolved(applyMoves(state, steps))).toBe(true)
      expect(steps.some((m) => (m.base === 'B' || m.base === 'F' || isInner(m)) && !m.formula)).toBe(false)
      rotations += steps.filter(isRotation).length
    }
    expect(rotations / 300).toBeLessThan(9)
  })

  it('refazer o plano no meio do caminho conserva lições e resolve, até dentro de uma fórmula', () => {
    const random = seededRandom(157)
    for (const state of cubes(158, 300)) {
      const steps = planSteps(solveCfop(state), { start: state })
      const at = Math.floor(random() * steps.length)
      const middle = applyMoves(state, steps.slice(0, at))
      const turned = applyMoves(middle, parseMoves(HOLDS[Math.floor(random() * 5)]!))
      const left = physicalTurns(middle, steps.slice(at))
      const again = planSteps(left, { start: turned, avoid: 'F' })
      expect(isSolved(applyMoves(turned, again))).toBe(true)
      expect(new Set(again.map((m) => m.lesson)).size).toBe(new Set(left.map((m) => m.lesson)).size)
      // As mesmas faces, na mesma ordem, em qualquer posição.
      expect(faceTurns(turned, again)).toEqual(faceTurns(middle, steps.slice(at)))
    }
  })

  it('aceita cubos resolvidos e quase resolvidos', () => {
    expect(solveCfop(SOLVED)).toEqual([])
    const random = seededRandom(159)
    for (let i = 0; i < 300; i++) {
      const state = applyMoves(applyMoves(SOLVED, randomMoves(i % 4, random)), parseMoves(HOLDS[i % 5]!))
      expect(isSolved(applyMoves(state, planSteps(solveCfop(state), { start: state })))).toBe(true)
    }
  })
})
