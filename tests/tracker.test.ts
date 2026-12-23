import { describe, expect, it } from 'vitest'
import type { Face } from '../src/cube/geometry'
import { applyMove, applyMoves, parseMoves, type Move, type Turns } from '../src/cube/moves'
import { randomState, seededRandom, type Random } from '../src/cube/scramble'
import { SOLVED, isSolved } from '../src/cube/state'
import { isRotation, physicalTurns } from '../src/guide/plan'
import { hiddenRun, lessonRun, type Help } from '../src/guide/practice'
import { CubeModel } from '../src/render3d/model'
import { Player } from '../src/render3d/player'
import { solveCfop } from '../src/solver/cfop'
import { solveLayers } from '../src/solver/layers'
import { solve } from '../src/solver/solve'
import { Reread } from '../src/track/reread'
import { Tracker, canonical, faceToFinish, faceToShow, type Verdict } from '../src/track/tracker'
import { applyVerdict, plan } from '../src/track/follow'
import { byFace } from '../src/vision/classify'
import { rgbToLab, type Rgb } from '../src/vision/color'
import { viewState } from '../src/scan/orientation'
import { makeSample } from '../src/vision/sample'

const PAINT: Record<Face, Rgb> = {
  U: [205, 203, 206], R: [165, 28, 36], F: [40, 130, 62], D: [205, 184, 60], L: [250, 125, 38], B: [24, 66, 132],
}
const REFERENCES = byFace((f) => rgbToLab(PAINT[f]))
/** Medidas numa webcam real, com luz quente: vermelho e laranja quase se encostam. */
const WARM: Record<Face, Rgb> = {
  U: [222, 215, 205], R: [230, 70, 42], F: [54, 139, 79], D: [237, 222, 110], L: [253, 112, 35], B: [30, 80, 150],
}
const y2 = parseMoves('y2')
const TICK = 300

/** Uma pessoa com o cubo de verdade diante da câmera, e o guia na tela. */
class Scene {
  hands: string
  now = 0
  asked = 0
  readonly player: Player
  readonly tracker: Tracker
  /** O nível de ajuda: acima de guiado, a câmera espera vários giros de uma vez. */
  help: Help = 'guiado'
  /** O cubo pode ser virado no meio das fórmulas, como no modo guiado. */
  turning = false
  constructor(state: string, readonly facesUser: boolean, readonly random: Random, readonly warm = false) {
    // As referências vêm do escaneamento, com o cubo em outro ponto da luz.
    this.tracker = new Tracker(warm ? byFace((f) => rgbToLab(this.tint(WARM[f], 0.86 + random() * 0.14, 0.04))) : REFERENCES)
    this.hands = state
    this.player = new Player(new CubeModel(state), { reducedMotion: () => true })
    this.player.setSteps(plan(state, physicalTurns(state, solve(state)), facesUser))
  }
  /** Muda a luz e o equilíbrio de cor, até o limite do sensor. */
  tint(rgb: Rgb, light: number, cast: number): Rgb {
    return rgb.map((v) => Math.min(254, v * light * (1 + (this.random() - 0.5) * cast))) as unknown as Rgb
  }
  /** Luz de lado: a face inteira muda, e uma ponta fica mais escura que a outra. */
  private warmFace(letters: string) {
    const light = 0.88 + this.random() * 0.14
    const slope = [this.random() - 0.5, this.random() - 0.5].map((v) => v * 0.07)
    const cast = [0, 1, 2].map(() => 1 + (this.random() - 0.5) * 0.06)
    return [...letters].map((c, i) => makeSample(WARM[c as Face].map((v, k) =>
      Math.min(254, v * light * cast[k]! * (1 + ((i % 3) - 1) * slope[0]! + (Math.floor(i / 3) - 1) * slope[1]!) + (this.random() - 0.5) * 6)) as unknown as Rgb))
  }
  do(move: Move) {
    this.hands = applyMove(this.hands, move)
  }
  get situation() {
    const steps = this.player.steps.slice(this.player.index)
    return { state: this.player.state, steps, cameraFacesUser: this.facesUser, run: lessonRun(steps, this.help) }
  }
  /** A câmera lê a face visível uma vez, com luz e ruído variados. */
  look(): Verdict {
    const seen = (this.facesUser ? applyMoves(this.hands, y2) : this.hands).slice(18, 27)
    const light = 0.85 + this.random() * 0.25
    const samples = this.warm ? this.warmFace(seen) : [...seen].map((c) => makeSample(PAINT[c as Face].map((v) => Math.min(249, v * light + (this.random() - 0.5) * 12)) as unknown as Rgb))
    const verdict = this.tracker.observe(samples, this.situation, (this.now += TICK))
    if (verdict.kind === 'ask') this.asked++
    if (verdict.kind === 'follow') applyVerdict(this.player, verdict, this.facesUser, this.turning)
    return verdict
  }
  /** O que a câmera vê, sem que o guia aja. */
  samples() {
    const light = 0.85 + this.random() * 0.25
    return [...(this.facesUser ? applyMoves(this.hands, y2) : this.hands).slice(18, 27)].map((c) =>
      makeSample(PAINT[c as Face].map((v) => Math.min(249, v * light + (this.random() - 0.5) * 12)) as unknown as Rgb))
  }
  /** Olha até o guia acompanhar o cubo, mostrando outra face quando ele pede. */
  settle(limit = 40) {
    for (let i = 0; i < limit; i++) {
      const verdict = this.look()
      if (this.synced && verdict.kind !== 'ask') return true
      const hint = verdict.kind === 'ask' ? verdict.face : i > 6 ? hiddenRun(this.situation.steps, this.help) ? faceToFinish(this.situation) : faceToShow(this.situation) : null
      if (hint && i % 7 === 6) this.show(hint)
    }
    return this.synced
  }
  show(face: Face) {
    for (const text of ['', 'y', "y'", 'x', "x'", 'y2']) {
      const turned = applyMoves(this.hands, parseMoves(text))
      if ((this.facesUser ? applyMoves(turned, y2) : turned)[22] === face) { this.hands = turned; return }
    }
  }
  get synced() {
    return this.player.state === this.hands
  }
}
const pick = <T>(items: readonly T[], random: Random) => items[Math.floor(random() * items.length)]!

describe.each([true, false])('acompanhamento (câmera de frente: %s)', (facesUser) => {
  it('avança sozinho até resolver 60 cubos, sem nenhum toque', () => {
    const random = seededRandom(51)
    let steps = 0
    let detours = 0
    for (let i = 0; i < 60; i++) {
      const scene = new Scene(randomState(random), facesUser, random)
      for (let guard = 0; guard < 80 && scene.player.current; guard++) {
        for (let k = 0; k < 3; k++) expect(scene.look().kind).toBe('same')
        scene.do(scene.player.current)
        const { asked } = scene
        const hint = faceToShow({ ...scene.situation })
        if (!scene.settle()) throw new Error(`Perdeu o cubo ${i} no passo ${guard}`)
        steps++
        if (hint || scene.asked > asked) detours++
      }
      expect(isSolved(scene.hands)).toBe(true)
      expect(isSolved(scene.player.state)).toBe(true)
    }
    // Pedir outra face é exceção, não rotina.
    expect(detours / steps).toBeLessThan(0.04)
  })
  it('percebe um giro errado, corrige os passos e termina', () => {
    const random = seededRandom(52)
    let asked = 0
    for (let i = 0; i < 150; i++) {
      const scene = new Scene(randomState(random), facesUser, random)
      const skip = Math.floor(random() * 12)
      for (let k = 0; k < skip; k++) { scene.do(scene.player.current!); scene.settle() }
      while (isRotation(scene.player.current!)) { scene.do(scene.player.current!); scene.settle() }
      const right = scene.player.current!
      const visible = (facesUser ? ['U', 'R', 'D', 'L'] : ['U', 'R', 'F', 'D', 'L']) as Move['base'][]
      const wrong = random() < 0.5
        ? { base: right.base, turns: pick(([1, 2, 3] as Turns[]).filter((t) => t !== right.turns), random) }
        : { base: pick(visible.filter((b) => b !== right.base), random), turns: pick([1, 2, 3] as Turns[], random) }
      const before = scene.player.steps.length - scene.player.index
      scene.do(wrong)
      let mistake = false
      for (let k = 0; k < 40 && !(mistake && scene.synced); k++) {
        const verdict = scene.look()
        if (verdict.kind === 'follow') mistake ||= verdict.mistake
        if (verdict.kind === 'ask') { asked++; scene.show(verdict.face) }
      }
      expect(mistake).toBe(true)
      expect(scene.synced).toBe(true)
      const { state, steps, index } = scene.player
      expect(isSolved(applyMoves(state, steps.slice(index)))).toBe(true)
      expect(steps.slice(index).filter((m) => !isRotation(m)).length).toBeLessThanOrEqual(before + 1)
    }
    expect(asked).toBeLessThan(150)
  })
  it('acompanha o cubo se a pessoa o segura de outro jeito', () => {
    const random = seededRandom(53)
    for (let i = 0; i < 60; i++) {
      const scene = new Scene(randomState(random), facesUser, random)
      scene.do(parseMoves(pick(['y', "y'", 'x', "x'", 'y2'], random))[0]!)
      expect(scene.settle()).toBe(true)
      const { state, steps, index } = scene.player
      expect(isSolved(applyMoves(state, steps.slice(index)))).toBe(true)
    }
  })
  it('aceita dois giros feitos de uma vez', () => {
    const random = seededRandom(54)
    let right = 0
    for (let i = 0; i < 60; i++) {
      const scene = new Scene(randomState(random), facesUser, random)
      const [a, b] = scene.player.steps
      scene.do(a!)
      scene.do(b!)
      if (scene.settle()) right++
    }
    expect(right).toBeGreaterThanOrEqual(57)
  })
})

describe.each(['dicas', 'memoria'] as const)('fórmulas feitas de memória (%s)', (help) => {
  /** Resolve como quem sabe a fórmula: às vezes para no meio, e só no fim mostra a face pedida. */
  const practice = (scene: Scene, pause: number) => {
    let runs = 0
    let extra = 0
    let tilted = 0
    for (let guard = 0; guard < 200 && scene.player.current; guard++) {
      const { steps } = scene.situation
      const run = hiddenRun(steps, help)
      if (run === 0) { scene.do(steps[0]!); if (!scene.settle()) throw new Error('Perdeu o cubo num passo guiado'); continue }
      runs++
      const finish = faceToFinish(scene.situation)
      for (const step of steps.slice(0, run)) {
        scene.do(step)
        // No meio da fórmula a câmera só vê de passagem.
        if (scene.random() < pause) for (let k = 0; k < 2; k++) if (scene.look().kind === 'lost') throw new Error('Perdido no meio da fórmula')
      }
      if (finish) { extra++; for (let k = 0; k < 3; k++) scene.look(); scene.show(finish) }
      if (!scene.settle(60)) {
        // Uma face de uma cor só não diz a inclinação do cubo: aí a pessoa o segura como na tela.
        if (canonical(scene.hands) !== canonical(scene.player.state)) throw new Error(`Perdeu o cubo no fim: ${steps[0]!.lesson!.text}`)
        scene.hands = scene.player.state
        tilted++
      }
    }
    expect(isSolved(scene.hands)).toBe(true)
    expect(scene.player.current).toBeNull()
    return { runs, extra, tilted }
  }
  it.each([['camadas', solveLayers], ['cfop', solveCfop]] as const)('a câmera acompanha a fórmula inteira: %s', (_, solver) => {
    const random = seededRandom(91)
    let [runs, extra, tilted] = [0, 0, 0]
    for (let i = 0; i < 24; i++) {
      const state = randomState(random)
      const scene = new Scene(state, i % 3 !== 0, random)
      scene.help = help
      scene.player.setSteps(plan(state, solver(state), scene.facesUser))
      const result = practice(scene, [0, 0.4, 1][i % 3]!)
      runs += result.runs
      extra += result.extra
      tilted += result.tilted
    }
    // Mostrar outra face no fim é exceção a cada fórmula, e não rotina.
    expect(extra / runs).toBeLessThan(0.5)
    expect(tilted / runs).toBeLessThan(0.02)
  })
  it('uma fórmula feita errada não passa por certa', () => {
    const random = seededRandom(92)
    const counts = { accepted: 0, noticed: 0, total: 0 }
    for (let i = 0; i < 150; i++) {
      const state = randomState(random)
      const scene = new Scene(state, i % 3 !== 0, random)
      scene.help = help
      scene.player.setSteps(plan(state, (i % 2 ? solveLayers : solveCfop)(state), scene.facesUser))
      const skip = Math.floor(random() * 6)
      for (let runs = 0; scene.player.current; ) {
        const { steps } = scene.situation
        const run = hiddenRun(steps, help)
        if (run > 0 && runs++ === skip) break
        for (const step of steps.slice(0, Math.max(run, 1))) scene.player.next(), scene.do(step)
      }
      const { steps } = scene.situation
      const own = steps.slice(0, hiddenRun(steps, help))
      if (own.length === 0) continue
      const { lesson } = own[0]!
      // Um giro para o lado errado no meio, sem perceber, e segue até o fim.
      const turning = own.map((_, k) => k).filter((k) => !isRotation(own[k]!))
      const wrong = pick(turning, random)
      own.forEach((step, k) => scene.do(k === wrong ? { base: step.base, turns: step.turns === 2 ? 1 : (4 - step.turns) as Turns } : step))
      counts.total++
      let noticed = false
      for (const face of ['', ...(['F', 'R', 'U', 'B', 'L', 'D'] as Face[])]) {
        if (face) scene.show(face as Face)
        for (let k = 0; k < 12 && !noticed; k++) {
          const verdict = scene.look()
          noticed = verdict.kind === 'lost' || (verdict.kind === 'follow' && verdict.mistake)
        }
        if (noticed) break
      }
      if (noticed) counts.noticed++
      const right = canonical(scene.hands) === canonical(scene.player.state)
      if (!right && scene.player.current?.lesson !== lesson) counts.accepted++
    }
    expect(counts.accepted / counts.total).toBeLessThan(0.01)
    expect(counts.noticed / counts.total).toBeGreaterThan(0.97)
  })
})

describe.each([['camadas', solveLayers], ['cfop', solveCfop]] as const)('fórmulas com o cubo virado no meio: %s', (_, solver) => {
  it.each([true, false])('a câmera acompanha cada giro, mesmo com erros e viradas fora de hora (câmera de frente: %s)', (facesUser) => {
    const random = seededRandom(101)
    let [passos, pedidos, perdidos] = [0, 0, 0]
    for (let i = 0; i < 16; i++) {
      const state = randomState(random)
      const scene = new Scene(state, facesUser, random)
      scene.turning = true
      scene.player.setSteps(plan(state, solver(state), facesUser, true))
      const clumsy = i % 2 === 1
      let guard = 0
      for (; guard < 400 && scene.player.current; guard++) {
        const chance = clumsy ? random() : 1
        const { asked } = scene
        scene.do(chance < 0.03 ? pick(parseMoves("R U' R2 L D'"), random) : chance < 0.06 ? pick(parseMoves("y y' x"), random) : scene.player.current)
        const hint = faceToShow(scene.situation)
        let synced = false
        for (let k = 0; k < 60 && !synced; k++) {
          const verdict = scene.look()
          synced = scene.synced && verdict.kind !== 'ask'
          const show = verdict.kind === 'ask' ? verdict.face : k % 7 === 6 ? faceToShow(scene.situation) : null
          if (show && !synced) scene.show(show)
        }
        if (!synced && !clumsy) throw new Error(`Perdeu o cubo ${i} no passo ${guard}`)
        if (!synced) { perdidos++; break }
        if (!clumsy) { passos++; if (hint || scene.asked > asked) pedidos++ }
      }
      if (perdidos > 0 && !scene.synced) continue
      expect(isSolved(scene.hands)).toBe(true)
      expect(scene.player.current).toBeNull()
    }
    expect(pedidos / passos).toBeLessThan(0.04)
    // Um erro que a câmera não vê ainda pode separar a tela do cubo; é raro.
    expect(perdidos).toBeLessThanOrEqual(1)
  })
})

describe('luz quente, com vermelho e laranja parecidos', () => {
  it.each([
    { method: 'rápido', solver: null, facesUser: true }, { method: 'camadas', solver: solveLayers, facesUser: false },
    { method: 'CFOP', solver: solveCfop, facesUser: true }, { method: 'CFOP', solver: solveCfop, facesUser: false },
    { method: 'camadas', solver: solveLayers, facesUser: true },
    { method: 'camadas, virando nas fórmulas', solver: solveLayers, facesUser: true, turning: true },
    { method: 'CFOP, virando nas fórmulas', solver: solveCfop, facesUser: true, turning: true }] as { method: string; solver: typeof solveLayers | null; facesUser: boolean; turning?: boolean }[])(
    'acompanha até o cubo resolvido, com poucos pedidos de outra face ($method, câmera de frente: $facesUser)', ({ solver, facesUser, turning = false }) => {
    const random = seededRandom(61)
    const total = { passos: 0, perdidos: 0, falsosErros: 0, pedidos: 0 }
    for (let i = 0; i < 60; i++) {
      const state = randomState(random)
      const scene = new Scene(state, facesUser, random, true)
      scene.turning = turning
      if (solver) scene.player.setSteps(plan(state, solver(state), facesUser, turning))
      for (let guard = 0; guard < 200 && scene.player.current; guard++) {
        total.passos++
        scene.do(scene.player.current)
        // O guia avisa antes quando a face à vista não vai mudar com o giro.
        const { asked } = scene
        let synced = false
        let hinted = false
        for (let k = 0; k < 12 && !synced; k++) {
          const verdict = scene.look()
          if (verdict.kind === 'follow' && verdict.mistake) total.falsosErros++
          synced = scene.synced
          const hint = k > 1 && !hinted ? faceToShow(scene.situation) : null
          if (verdict.kind === 'ask') scene.show(verdict.face)
          else if (hint && !synced) { scene.show(hint); hinted = true }
        }
        if (scene.asked > asked) total.pedidos++
        if (!synced) { total.perdidos++; break }
      }
    }
    // Com viradas, mais faces quase todas vermelhas ou laranja passam pela câmera: raramente ela demora a decidir.
    expect(total.perdidos, JSON.stringify(total)).toBeLessThanOrEqual(turning ? 1 : 0)
    expect(total.falsosErros, JSON.stringify(total)).toBe(0)
    expect(total.pedidos / total.passos, JSON.stringify(total)).toBeLessThan(0.02)
  })
  /** Face laranja de um cubo já resolvido, medida na captura em que o guia travou. */
  const ORANGE: readonly Rgb[] = [
    [254, 117, 43], [253, 119, 44], [254, 120, 41], [254, 109, 32], [254, 112, 35], [253, 111, 32], [251, 105, 24], [252, 105, 28], [253, 108, 32],
  ]
  it('reconhece o cubo resolvido pela face laranja real, com escaneamentos em luzes diferentes', () => {
    const random = seededRandom(63)
    // Antes do último giro, com o laranja de frente para a câmera.
    const solved = applyMoves(SOLVED, parseMoves('y'))
    expect(applyMoves(solved, y2)[22]).toBe('L')
    const situation = { state: applyMoves(solved, parseMoves('D')), steps: parseMoves("D'"), cameraFacesUser: true }
    let passed = 0
    for (let i = 0; i < 500; i++) {
      const cast = [0, 1, 2].map(() => 1 + (random() - 0.5) * 0.2)
      const light = 0.8 + random() * 0.25
      const scan = (rgb: Rgb) => rgbToLab(rgb.map((v, k) => Math.min(254, v * light * cast[k]!)) as unknown as Rgb)
      const tracker = new Tracker(byFace((f) => scan(WARM[f])))
      const look = (now: number) => tracker.observe(ORANGE.map((rgb) => makeSample(rgb)), situation, now)
      // Uma leitura só nunca basta: pode ser algo do cenário.
      expect(look(0).kind).not.toBe('follow')
      const verdict = look(TICK)
      if (verdict.kind === 'follow' && !verdict.mistake && verdict.turns.length === 1) passed++
    }
    expect(passed).toBeGreaterThan(475)
  })
  it('ainda percebe um giro errado', () => {
    const random = seededRandom(62)
    let caught = 0
    for (let i = 0; i < 100; i++) {
      const scene = new Scene(randomState(random), true, random, true)
      while (isRotation(scene.player.current!)) { scene.do(scene.player.current!); scene.settle() }
      const right = scene.player.current!
      scene.do({ base: right.base, turns: pick(([1, 2, 3] as Turns[]).filter((n) => n !== right.turns), random) })
      for (let k = 0; k < 25 && !scene.synced; k++) {
        const verdict = scene.look()
        if (verdict.kind === 'ask') scene.show(verdict.face)
      }
      if (scene.synced) caught++
    }
    expect(caught).toBeGreaterThanOrEqual(99)
  })
})

describe('avanço manual', () => {
  it('não é desfeito enquanto a câmera ainda vê o passo anterior', () => {
    const random = seededRandom(55)
    const scene = new Scene(randomState(random), false, random)
    const first = scene.player.current!
    scene.tracker.manual(scene.player.state)
    scene.player.next()
    for (let i = 0; i < 10; i++) expect(scene.look().kind).toBe('behind')
    expect(scene.player.index).toBe(1)
    scene.do(first)
    scene.look()
    expect(scene.player.index).toBe(1)
    scene.do(scene.player.current!)
    expect(scene.settle()).toBe(true)
  })
  it('voltar para rever não é anulado pela câmera', () => {
    const random = seededRandom(56)
    const scene = new Scene(randomState(random), false, random)
    scene.do(scene.player.current!)
    scene.settle()
    scene.tracker.manual(scene.player.state)
    scene.player.previous()
    for (let i = 0; i < 10; i++) scene.look()
    expect(scene.player.index).toBe(0)
  })
})

describe('leitura que não é o cubo esperado', () => {
  it('avisa que se perdeu, sem mudar os passos', () => {
    const random = seededRandom(57)
    let lost = 0
    for (let i = 0; i < 50; i++) {
      const scene = new Scene(randomState(random), true, random)
      scene.hands = randomState(random)
      let last: Verdict = { kind: 'same' }
      for (let k = 0; k < 15; k++) last = scene.look()
      if (last.kind === 'lost') lost++
    }
    expect(lost).toBeGreaterThan(45)
  })
})

describe.each([true, false])('a tela se separou do cubo real (câmera de frente: %s)', (facesUser) => {
  it('percebe, relê o cubo só mostrando as faces e volta a guiar', () => {
    const random = seededRandom(81)
    let recovered = 0
    for (let i = 0; i < 60; i++) {
      const scene = new Scene(randomState(random), facesUser, random)
      // O guia avançou por engano, e a pessoa seguiu os passos a partir daí.
      const skip = Math.floor(random() * 10)
      for (let k = 0; k < skip; k++) { scene.hands = applyMove(scene.hands, scene.player.current!); scene.player.next() }
      while (isRotation(scene.player.current!)) { scene.do(scene.player.current!); scene.player.next() }
      scene.player.next()
      for (let k = 0; k < 3 && scene.player.steps.length - scene.player.index > 2; k++) { scene.do(scene.player.current!); scene.player.next() }
      const reread = new Reread()
      for (let k = 0; k < 200 && !reread.session?.finished; k++) {
        const { session } = reread
        const question = session?.complete ? session.pending : null
        if (question) {
          const seen = () => (facesUser ? applyMoves(scene.hands, y2) : scene.hands)
          for (const text of ['', 'y', "y'", 'x', "x'", 'y2'].flatMap((a) => ['', 'z', "z'", 'z2'].map((b) => `${a} ${b}`.trim()))) {
            const turned = applyMoves(scene.hands, parseMoves(text))
            const view = facesUser ? applyMoves(turned, y2) : turned
            if (view[22] === question.face && view[4] === question.up) { scene.hands = turned; break }
          }
          expect(seen()[22]).toBe(question.face)
        } else if (k % 5 === 4) scene.do(parseMoves(['y', 'y', 'y', 'x', 'x2', 'y'][Math.floor(k / 5) % 6]!)[0]!)
        const samples = scene.samples()
        if (session) { session.observe(samples); continue }
        const verdict = scene.tracker.observe(samples, scene.situation, (scene.now += TICK))
        reread.notice(verdict, scene.tracker.stranger, samples)
        if (verdict.kind === 'follow') applyVerdict(scene.player, verdict, facesUser)
        if (scene.synced) break
      }
      if (scene.synced) { recovered++; continue }
      const { session } = reread
      if (session?.finished && viewState(session.state, session.userHolding(facesUser)) === scene.hands) recovered++
    }
    expect(recovered).toBe(60)
  })
  it('uma face estranha só, como um pedaço do cenário, não dispara a releitura', () => {
    const random = seededRandom(82)
    const scene = new Scene(randomState(random), facesUser, random)
    const reread = new Reread()
    const other = new Scene(randomState(random), facesUser, random)
    let lost = false
    for (let k = 0; k < 40; k++) {
      const samples = other.samples()
      const verdict = scene.tracker.observe(samples, scene.situation, (scene.now += TICK))
      lost ||= verdict.kind === 'lost'
      expect(reread.notice(verdict, scene.tracker.stranger, samples)).toBe(false)
    }
    expect(lost).toBe(true)
    // De volta ao cubo certo, o guia segue como antes.
    expect(scene.look().kind).toBe('same')
    expect(scene.tracker.stranger).toBeNull()
  })
})

it('com a câmera de frente, os passos não usam a face da frente nem a de trás', () => {
  const random = seededRandom(58)
  let rotations = 0
  for (let i = 0; i < 300; i++) {
    const state = applyMoves(randomState(random), parseMoves(pick(['', 'y', "x z'"], random)))
    const steps = plan(state, physicalTurns(state, solve(state)), true)
    expect(isSolved(applyMoves(state, steps))).toBe(true)
    expect(steps.some((m) => m.base === 'F' || m.base === 'B')).toBe(false)
    rotations += steps.filter(isRotation).length
  }
  expect(rotations / 300).toBeLessThan(8)
})

describe.each([
  { method: 'camadas', solver: solveLayers, facesUser: true }, { method: 'camadas', solver: solveLayers, facesUser: false },
  { method: 'CFOP', solver: solveCfop, facesUser: true }, { method: 'CFOP', solver: solveCfop, facesUser: false },
])('acompanhamento, $method (câmera de frente: $facesUser)', ({ method, solver, facesUser }) => {
  it('vai até o cubo resolvido, com giros errados no caminho, sem perder as lições', () => {
    const random = seededRandom(61)
    let detours = 0
    let steps = 0
    let mistakes = 0
    for (let i = 0; i < (method === 'CFOP' ? 24 : 12); i++) {
      const state = randomState(random)
      const scene = new Scene(state, facesUser, random)
      scene.player.setSteps(plan(state, solver(state), facesUser))
      for (let guard = 0; guard < 400 && scene.player.current; guard++) {
        const { current } = scene.player
        expect(current.lesson).toBeDefined()
        for (let k = 0; k < 3; k++) scene.look()
        if (!isRotation(current) && ['U', 'R', 'L'].includes(current.base) && random() < 0.03) {
          scene.do({ base: current.base, turns: pick(([1, 2, 3] as Turns[]).filter((t) => t !== current.turns), random) })
          mistakes++
        } else scene.do(current)
        const { asked } = scene
        if (!scene.settle()) throw new Error(`Perdeu o cubo ${i} no passo ${guard}`)
        steps++
        if (scene.asked > asked) detours++
      }
      expect(isSolved(scene.hands)).toBe(true)
      expect(isSolved(scene.player.state)).toBe(true)
    }
    expect(mistakes).toBeGreaterThan(10)
    expect(detours / steps).toBeLessThan(0.08)
  })
})


/** Maior número de viradas seguidas do cubo inteiro numa lista de passos. */
const longestSpin = (steps: readonly Move[]) =>
  steps.reduce(({ run, most }, move) => {
    const now = isRotation(move) ? run + 1 : 0
    return { run: now, most: Math.max(most, now) }
  }, { run: 0, most: 0 }).most

describe('viradas do cubo, sem vaivém', () => {
  it('mostrar a face pedida antes de girar não prende a pessoa num ciclo', () => {
    const random = seededRandom(71)
    let shown = 0
    let circles = 0
    let spin = 0
    for (let i = 0; i < 12; i++) {
      const state = randomState(random)
      const scene = new Scene(state, true, random, true)
      scene.player.setSteps(plan(state, solveLayers(state), true))
      let turnsLeft = Infinity
      let wandering = 0
      let shownBefore = false
      for (let guard = 0; guard < 500 && scene.player.current; guard++) {
        // Na segunda vez que lê o aviso, faz o giro primeiro, como ele pede.
        const face = shownBefore ? null : faceToShow(scene.situation)
        // Quem lê "mostre o centro laranja" mostra o laranja, mesmo sem ter girado ainda.
        if (face) { shown++; scene.show(face); for (let k = 0; k < 5; k++) scene.look() }
        const now = scene.player.current
        if (!now) break
        if (face) shownBefore = true
        // Depois segue só o que a tela manda.
        scene.do(now)
        if (!isRotation(now)) shownBefore = false
        scene.settle(12)
        const left = physicalTurns(scene.player.state, scene.player.steps.slice(scene.player.index)).length
        wandering = left < turnsLeft ? 0 : wandering + 1
        turnsLeft = Math.min(turnsLeft, left)
        if (wandering > 6) { circles++; break }
      }
      spin = Math.max(spin, longestSpin(scene.player.steps))
    }
    expect(shown).toBeGreaterThan(5)
    expect({ circles, spin }).toEqual({ circles: 0, spin: expect.toSatisfy((n: number) => n <= 3) })
  })
  it('virar para o lado contrário mantém o destino e continua no mesmo sentido', () => {
    const random = seededRandom(72)
    let tried = 0
    for (let i = 0; i < 40; i++) {
      const state = randomState(random)
      const scene = new Scene(state, true, random, true)
      scene.player.setSteps(plan(state, solveLayers(state), true))
      while (scene.player.current && !(scene.player.current.base === 'y' && scene.player.current.turns !== 2)) { scene.do(scene.player.current); if (!scene.settle()) break }
      const asked = scene.player.current
      if (!asked || !scene.synced) continue
      tried++
      // O destino é onde as viradas pedidas, uma ou duas, deixam o cubo.
      const target = () => {
        const { state: held, steps, index } = scene.player
        const ahead = steps.slice(index)
        return applyMoves(held, ahead.slice(0, ahead.findIndex((m) => !isRotation(m))))[22]
      }
      const goal = target()
      const other = { base: 'y', turns: (4 - asked.turns) as Turns } as const
      // Três quartos de volta para o lado "errado" também chegam lá.
      for (let k = 0; k < 3; k++) {
        expect(target()).toBe(goal)
        scene.do(other)
        for (let j = 0; j < 6; j++) scene.look()
        if (k < 2) expect(isRotation(scene.player.current!)).toBe(true)
      }
      expect(scene.synced).toBe(true)
      expect(target()).toBe(goal)
      expect(longestSpin(scene.player.steps.slice(0, scene.player.index))).toBeLessThanOrEqual(2)
    }
    expect(tried).toBeGreaterThan(20)
  })
})
