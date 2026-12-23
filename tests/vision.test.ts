import { describe, expect, it } from 'vitest'
import { FACES, centerIndex, type Face } from '../src/cube/geometry'
import { applyMoves, parseMoves } from '../src/cube/moves'
import { randomMoves, randomState, seededRandom, type Random } from '../src/cube/scramble'
import { SOLVED } from '../src/cube/state'
import { validate } from '../src/cube/validate'
import { SEEN_CELLS, assemble, viewState, type Turn } from '../src/scan/orientation'
import { LiveReader } from '../src/scan/reader'
import { ScanSession } from '../src/scan/session'
import { assign, classify, byFace, guess, isSkin, nameColors, type ByFace } from '../src/vision/classify'
import { rgbToLab, type Rgb } from '../src/vision/color'
import { detectFace, detectFast, rectify } from '../src/vision/detect'
import { SteadyFinder } from '../src/vision/steady'
import { makeSample, readFace, type Pixels } from '../src/vision/sample'

/** Refletância aproximada (linear) dos adesivos. */
const PAINT: ByFace<Rgb> = {
  U: [0.62, 0.62, 0.6], R: [0.42, 0.02, 0.025], F: [0.02, 0.27, 0.07],
  D: [0.65, 0.52, 0.03], L: [0.75, 0.13, 0.02], B: [0.015, 0.06, 0.36],
}
const gamma = (v: number) => 255 * Math.min(1, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
const between = (random: Random, low: number, high: number) => low + (high - low) * random()

interface Scene { readonly faceLight: number; readonly stickerLight: number; readonly warm: number; readonly haze: number }
/** Simula a câmera: luz por face, sombra por adesivo, luz amarelada e véu de reflexo. */
function photograph(state: string, random: Random, { faceLight, stickerLight, warm, haze }: Scene): Rgb[] {
  const exposure = FACES.map(() => between(random, 1 - faceLight, 1 + faceLight))
  const tint = [1 + warm, 1, 1 - warm]
  return [...state].map((color, i) => {
    const light = exposure[Math.floor(i / 9)]! * between(random, 1 - stickerLight, 1 + stickerLight)
    const veil = random() * haze
    return PAINT[color as Face].map((p, k) => gamma((p * light + veil) * tint[k]!) + between(random, -3, 3)) as unknown as Rgb
  })
}

/** Desenha uma face como imagem, com emendas escuras. */
function drawFace(colors: readonly Rgb[], paint?: (x: number, y: number) => Rgb | null, seam: Rgb = [15, 15, 15]): Pixels {
  const size = 192
  const data = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const inCell = (v: number) => Math.abs((v % 64) - 32) < 28
    const rgb = paint?.(x, y) ?? (inCell(x) && inCell(y) ? colors[Math.floor(y / 64) * 3 + Math.floor(x / 64)]! : seam)
    data.set([...rgb, 255], (y * size + x) * 4)
  }
  return { data, width: size, height: size }
}

describe('cor', () => {
  it('converte para Lab como as tabelas de referência', () => {
    const close = (rgb: Rgb, lab: number[]) => rgbToLab(rgb).forEach((v, i) => expect(v).toBeCloseTo(lab[i]!, 0))
    close([255, 255, 255], [100, 0, 0])
    close([255, 0, 0], [53.24, 80.09, 67.2])
    close([0, 0, 255], [32.3, 79.19, -107.86])
    close([0, 0, 0], [0, 0, 0])
  })
  it('atribuição encontra o menor custo total', () => {
    const random = seededRandom(3)
    const orders = (n: number[]): number[][] => (n.length < 2 ? [n] : n.flatMap((x) => orders(n.filter((y) => y !== x)).map((r) => [x, ...r])))
    for (let run = 0; run < 50; run++) {
      const cost = Array.from({ length: 5 }, () => Array.from({ length: 5 }, random))
      const total = (order: number[]) => order.reduce((s, c, r) => s + cost[r]![c]!, 0)
      expect(total(assign(cost))).toBeCloseTo(Math.min(...orders([0, 1, 2, 3, 4]).map(total)), 10)
    }
  })
})

describe('leitura de uma face', () => {
  const colors = [...'URFDLBURF'].map((c) => PAINT[c as Face].map(gamma) as unknown as Rgb)
  const matches = (pixels: Pixels) => readFace(pixels).samples.forEach((s, i) =>
    s.rgb.forEach((v, k) => expect(Math.abs(v - colors[i]![k]!)).toBeLessThan(2)))
  it('lê as 9 cores na ordem natural', () => matches(drawFace(colors)))
  it('ignora um reflexo que cobre parte do adesivo', () => {
    matches(drawFace(colors, (x, y) => (Math.hypot(x - 26, y - 26) < 14 ? [255, 255, 255] : null)))
  })
  it('ignora um logotipo no centro', () => {
    matches(drawFace(colors, (x, y) => (Math.hypot(x - 96, y - 96) < 12 ? [10, 20, 200] : null)))
  })
})

describe('classificação dos 54 adesivos', () => {
  const run = (scene: Scene, seed: number) => {
    const random = seededRandom(seed)
    let wrong = 0
    for (let i = 0; i < 150; i++) {
      const state = randomState(random)
      if (classify(photograph(state, random, scene).map(rgbToLab)).state !== state) wrong++
    }
    return wrong
  }
  it.each([
    ['luz uniforme', { faceLight: 0.05, stickerLight: 0.05, warm: 0, haze: 0 }],
    ['cada face com uma exposição', { faceLight: 0.4, stickerLight: 0.12, warm: 0, haze: 0.01 }],
    ['luz amarelada', { faceLight: 0.2, stickerLight: 0.12, warm: 0.3, haze: 0.01 }],
    ['luz azulada', { faceLight: 0.2, stickerLight: 0.12, warm: -0.25, haze: 0.01 }],
    ['véu de reflexo', { faceLight: 0.2, stickerLight: 0.1, warm: 0.1, haze: 0.05 }],
  ])('acerta 150 cubos simulados com %s', (_, scene) => {
    expect(run(scene, 11)).toBe(0)
  })
  it('sempre devolve 9 de cada cor e mantém os centros', () => {
    const random = seededRandom(12)
    for (let i = 0; i < 50; i++) {
      const { state } = classify(Array.from({ length: 54 }, () => rgbToLab([random() * 255, random() * 255, random() * 255])))
      for (const f of FACES) {
        expect([...state].filter((c) => c === f)).toHaveLength(9)
        expect(state[centerIndex(f)]).toBe(f)
      }
    }
  })
  it('dá pouca confiança a um adesivo entre duas cores', () => {
    const labs = [...SOLVED].map((c) => rgbToLab(PAINT[c as Face].map(gamma) as unknown as Rgb))
    labs[9] = rgbToLab([0, 1, 2].map((k) => gamma((PAINT.R[k]! + PAINT.L[k]!) / 2)) as unknown as Rgb)
    const { confidence } = classify(labs)
    expect(confidence[9]).toBeLessThan(0.4)
    expect(confidence[10]).toBeGreaterThan(0.8)
  })
  it('dá nome às cores dos centros, mesmo com poucas faces lidas', () => {
    const lab = (f: Face) => rgbToLab(PAINT[f].map(gamma) as unknown as Rgb)
    expect(nameColors(['L', 'R', 'D'].map((f) => lab(f as Face)))).toEqual(['L', 'R', 'D'])
    expect(nameColors(FACES.map(lab))).toEqual([...FACES])
  })
})

const photo = (letters: string) => [...letters].map((c) => PAINT[c as Face].map(gamma) as unknown as Rgb)
const shuffle = <T>(items: readonly T[], random: Random) =>
  items.map((v) => [random(), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v)

describe('montagem das faces', () => {
  it('descobre o giro de cada face em 300 cubos sorteados', () => {
    const random = seededRandom(21)
    let several = 0
    for (let i = 0; i < 300; i++) {
      const cube = randomState(random)
      const turns = byFace(() => Math.floor(random() * 4) as Turn)
      const { possible, layouts } = assemble(byFace((f) => SEEN_CELLS[f][turns[f]]!.map((s) => cube[s]!)), byFace(() => 0))
      expect(possible).toBe(true)
      expect(layouts.map((l) => l.state)).toContain(cube)
      if (layouts.length > 1) several++
    }
    expect(several).toBeLessThan(6)
  })
  it('com um adesivo errado, ainda acerta quase todos os giros', () => {
    const random = seededRandom(22)
    let right = 0
    for (let i = 0; i < 100; i++) {
      const cube = randomState(random)
      const turns = byFace(() => Math.floor(random() * 4) as Turn)
      const seen = byFace((f) => SEEN_CELLS[f][turns[f]]!.map((s) => cube[s]!))
      seen.R[0] = FACES.find((f) => f !== seen.R[0])!
      const result = assemble(seen, byFace(() => 0))
      expect(result.possible).toBe(false)
      if (FACES.every((f) => result.layouts[0].turns[f] === turns[f])) right++
    }
    expect(right).toBeGreaterThan(95)
  })
  it('no cubo resolvido, qualquer giro serve', () => {
    expect(assemble(byFace((f) => Array(9).fill(f)), byFace(() => 0))).toMatchObject({ possible: true, layouts: [{ state: SOLVED }] })
  })
})

describe('sessão de leitura', () => {
  it.each([true, false])('reconstrói o cubo e a posição na mão, com viradas livres (câmera de frente: %s)', (facesUser) => {
    const random = seededRandom(23)
    for (let run = 0; run < 60; run++) {
      const cube = randomState(random)
      const session = new ScanSession()
      let hands = cube
      const seen = new Set<string>()
      while (seen.size < 6 || random() < 0.5) {
        const camera = facesUser ? applyMoves(hands, parseMoves('y2')) : hands
        session.observe(photo(camera.slice(18, 27)).map((rgb) => makeSample(rgb)))
        seen.add(camera[22]!)
        if (seen.size === 6 && random() < 0.5) break
        hands = applyMoves(hands, parseMoves(shuffle(['x', "x'", 'y', "y'", 'z', 'y z', "x z'"], random)[0]!))
        if (seen.size === 6) continue
      }
      // O laço pode ter virado o cubo depois da última leitura: mostra de novo.
      const camera = facesUser ? applyMoves(hands, parseMoves('y2')) : hands
      session.observe(photo(camera.slice(18, 27)).map((rgb) => makeSample(rgb)))
      expect(session.possible).toBe(true)
      if (session.pending) continue
      expect(session.state).toBe(cube)
      expect(validate(session.state)).toEqual({ valid: true })
      expect(viewState(cube, session.userHolding(facesUser))).toBe(hands)
    }
  })
  it('desfaz a ambiguidade de cubos pouco embaralhados com perguntas', () => {
    const random = seededRandom(25)
    let asked = 0
    for (let run = 0; run < 80; run++) {
      const cube = applyMoves(SOLVED, randomMoves(3, random))
      const session = new ScanSession()
      const show = (f: Face, turn: Turn) =>
        session.observe(photo(SEEN_CELLS[f][turn]!.map((s) => cube[s]!).join('')).map((rgb) => makeSample(rgb)))
      for (const f of shuffle(FACES, random)) show(f, Math.floor(random() * 4) as Turn)
      for (let i = 0; i < 12 && session.pending; i++) {
        asked++
        const { face, up } = session.pending
        expect(up).not.toBe(face)
        // Passa por outra face antes, como quem ainda está virando o cubo.
        const other = FACES.find((f) => f !== face && f !== session.pending!.up)!
        show(other, Math.floor(random() * 4) as Turn)
        if (session.pending) show(session.pending.face, 0)
      }
      expect(session.finished).toBe(true)
      expect(session.state).toBe(cube)
    }
    expect(asked).toBeGreaterThan(20)
  })
  it('mostra o que já foi lido, relê a mesma face e aceita correções', () => {
    const session = new ScanSession()
    expect(session.state).toBe('?'.repeat(54))
    const show = (letters: string) => session.observe(photo(letters).map((rgb) => makeSample(rgb)))
    expect(show('RRRRFRRRR')).toMatchObject({ face: 'F', isNew: true, rotation: null })
    expect(session.state.slice(18, 27)).toBe('RRRRFRRRR')
    expect(show('RRRRFRRRB')).toMatchObject({ face: 'F', isNew: false })
    expect(session.state.slice(18, 27)).toBe('RRRRFRRRB')
    expect(show('DDDDRDDDD')).toMatchObject({ face: 'R', isNew: true, rotation: { base: 'y', turns: 1 } })
    expect(session.count).toBe(2)
    expect(session.missing).toEqual(['U', 'D', 'L', 'B'])
  })
  it('uma correção manual vale até a face ser relida', () => {
    const cube = randomState(seededRandom(24))
    const session = new ScanSession()
    const show = (f: number) => session.observe(photo(cube.slice(f * 9, f * 9 + 9)).map((rgb) => makeSample(rgb)))
    for (let f = 0; f < 6; f++) show(f)
    const wrong = FACES.find((f) => f !== cube[18])!
    session.correct(18, wrong)
    expect(session.state[18]).toBe(wrong)
    expect(session.possible).toBe(false)
    expect(() => session.correct(22, 'L')).toThrow('centros')
    show(2)
    expect(session.state).toBe(cube)
  })
})

describe('luz quente, com vermelho e laranja parecidos', () => {
  const WARM: Record<Face, Rgb> = {
    U: [222, 215, 205], R: [230, 70, 42], F: [54, 139, 79], D: [237, 222, 110], L: [253, 112, 35], B: [30, 80, 150],
  }
  /** Face de centro vermelho, medida numa captura em que ele aparecia como laranja. */
  const RED_FACE: readonly Rgb[] = [
    [40, 144, 62], [40, 137, 62], [229, 220, 221], [228, 52, 18], [228, 60, 26], [32, 90, 168], [236, 220, 92], [28, 92, 173], [30, 92, 173],
  ]
  it('reconhece o vermelho real já na primeira face, em luzes diferentes', () => {
    const random = seededRandom(72)
    let right = 0
    for (let i = 0; i < 500; i++) {
      const light = 0.75 + random() * 0.33
      const cast = [0, 1, 2].map(() => 1 + (random() - 0.5) * 0.1)
      const session = new ScanSession()
      session.observe(RED_FACE.map((rgb) => makeSample(rgb.map((v, k) => Math.min(254, v * light * cast[k]!)) as unknown as Rgb)))
      if (session.state.slice(9, 18) === 'FFURRBDBB') right++
    }
    expect(right).toBeGreaterThanOrEqual(490)
  })
  /** Medida em outra captura, em que o laranja aparecia como vermelho. */
  const GREEN_FACE: readonly Rgb[] = [
    [254, 125, 35], [35, 131, 59], [244, 59, 28], [236, 59, 28], [36, 139, 64], [236, 56, 27], [243, 236, 243], [39, 141, 76], [233, 59, 29],
  ]
  it('um centro lido errado não troca vermelho e laranja nas faces seguintes', () => {
    const SKIN: readonly Rgb[] = [[215, 130, 100], [180, 110, 80], [197, 134, 118], [242, 170, 146], [180, 108, 48]]
    const face = (letters: string) => [...letters].map((c) => makeSample(WARM[c as Face]))
    for (const skin of SKIN) for (const before of [[], ['BDRFRUDLB'], ['UFDBLFRUD'], ['BDRFRUDLB', 'UFDBLFRUD']])
      for (const [real, letters] of [[GREEN_FACE, 'LFRRFRUFR'], [RED_FACE, 'FFURRBDBB']] as const) {
        const session = new ScanSession()
        const wrong = face('LUFLBDRFD')
        wrong[4] = makeSample(skin)
        session.observe(wrong)
        before.forEach((f) => session.observe(face(f)))
        const samples = real.map((rgb) => makeSample(rgb))
        const palette = session.paletteFor(samples)
        expect(samples.map((s) => guess(s.lab, palette)).join(''), `${skin} ${before}`).toBe(letters)
      }
  })
  it('reconhece um dedo sobre o centro, sem confundir com adesivos', () => {
    for (const skin of [[215, 130, 100], [180, 110, 80], [197, 134, 118], [242, 170, 146], [236, 175, 152]] as const)
      expect(isSkin(rgbToLab(skin)), String(skin)).toBe(true)
    for (const rgb of [...GREEN_FACE, ...RED_FACE, ...Object.values(WARM)]) for (const light of [0.6, 0.8, 1, 1.2])
      expect(isSkin(rgbToLab(rgb.map((v) => Math.min(254, v * light)) as unknown as Rgb)), `${rgb} ${light}`).toBe(false)
  })
  it('mostra vermelho e laranja certos enquanto ainda faltam faces', () => {
    const random = seededRandom(73)
    let wrong = 0
    let seen = 0
    for (let run = 0; run < 200; run++) {
      const cube = randomState(random)
      const session = new ScanSession()
      for (const f of shuffle(FACES, random).slice(0, 5)) {
        const light = 0.85 + random() * 0.17
        const cast = [0, 1, 2].map(() => 1 + (random() - 0.5) * 0.08)
        const letters = SEEN_CELLS[f][0]!.map((s) => cube[s] as Face)
        session.observe(letters.map((c) => makeSample(WARM[c].map((v, k) =>
          Math.min(254, v * light * cast[k]! + (random() - 0.5) * 6)) as unknown as Rgb)))
        const palette = session.paletteFor([])
        letters.forEach((c) => {
          if (c !== 'R' && c !== 'L') return
          seen++
          if (guess(rgbToLab(WARM[c].map((v, k) => Math.min(254, v * light * cast[k]!)) as unknown as Rgb), palette) !== c) wrong++
        })
      }
    }
    expect(wrong / seen, `${wrong} de ${seen}`).toBeLessThan(0.01)
  })
  it('não registra a mesma face duas vezes quando a exposição estoura ou um dedo aparece', () => {
    const random = seededRandom(74)
    const total = { certo: 0, travado: 0, corTrocada: 0, vistos: 0 }
    for (let run = 0; run < 150; run++) {
      const cube = randomState(random)
      const session = new ScanSession()
      const read = (f: Face, light: number, finger: boolean) => {
        const letters = SEEN_CELLS[f][0]!.map((s) => cube[s] as Face)
        const cast = [0, 1, 2].map(() => 1 + (random() - 0.5) * 0.06)
        const hidden = finger ? Math.floor(random() * 4) * 2 + 1 : -1
        const rgb = letters.map((c, i) => (i === hidden ? [215, 160, 135] : WARM[c]).map((v, k) =>
          Math.min(254, v * light * cast[k]! + (random() - 0.5) * 6)) as unknown as Rgb)
        session.observe(rgb.map((c) => makeSample(c)))
        return { letters, rgb }
      }
      for (const f of shuffle([...FACES, ...FACES], random)) {
        // A câmera leva um instante para acertar a exposição depois de cada virada.
        read(f, 1.1 + random() * 0.35, random() < 0.25)
        const { letters, rgb } = read(f, 0.85 + random() * 0.15, false)
        const palette = session.paletteFor([])
        letters.forEach((c, i) => {
          if (c !== 'R' && c !== 'L') return
          total.vistos++
          if (guess(rgbToLab(rgb[i]!), palette) !== c) total.corTrocada++
        })
      }
      if (session.state === cube || session.pending) total.certo++
      else total.travado++
    }
    expect(total.certo, JSON.stringify(total)).toBeGreaterThanOrEqual(147)
    expect(total.corTrocada / total.vistos, JSON.stringify(total)).toBeLessThan(0.01)
  })
  it.each([['embaralhados', false], ['resolvidos ou quase', true]])('separa as seis faces de cubos %s, mesmo relendo', (_, easy) => {
    const random = seededRandom(71)
    const total = { certo: 0, faltou: 0, errado: 0 }
    for (let run = 0; run < 200; run++) {
      const cube = easy ? applyMoves(SOLVED, randomMoves(run % 6, random)) : randomState(random)
      const session = new ScanSession()
      const show = (f: Face) => {
        const light = 0.85 + random() * 0.17
        const cast = [0, 1, 2].map(() => 1 + (random() - 0.5) * 0.05)
        session.observe(SEEN_CELLS[f][0]!.map((s) => makeSample(WARM[cube[s] as Face].map((v, k) =>
          Math.min(254, v * light * cast[k]! + (random() - 0.5) * 6)) as unknown as Rgb)))
      }
      // Cada face aparece duas vezes, em ordem sorteada, como quem vira o cubo à vontade.
      for (const f of shuffle([...FACES, ...FACES], random)) show(f)
      if (!session.complete) total.faltou++
      else if (session.state === cube || session.pending) total.certo++
      else total.errado++
    }
    expect(total.certo, JSON.stringify(total)).toBeGreaterThanOrEqual(196)
  })
})

describe('celular contra a luz de uma janela', () => {
  /** Medido em capturas de um celular: o laranja daqui tem o tom do vermelho da webcam. */
  const PHONE: Record<Face, Rgb> = {
    U: [150, 142, 172], R: [116, 9, 23], F: [16, 92, 48], D: [138, 125, 8], L: [158, 33, 11], B: [18, 52, 118],
  }
  const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
  /** O reflexo da janela é azulado e cobre alguns adesivos mais que outros. */
  const shot = (letters: readonly string[], random: Random) => {
    const light = 0.8 + random() * 0.6
    return letters.map((c) => {
      const veil = random() ** 3
      return makeSample(PHONE[c as Face].map((v, k) =>
        gamma(linear(v) * light + [0.03, 0.022, 0.06][k]! * veil) + (random() - 0.5) * 5).map((v) => Math.max(0, v)) as unknown as Rgb)
    })
  }
  const ORANGE_FACE: readonly Rgb[] = [
    [140, 122, 10], [172, 38, 36], [133, 124, 156], [160, 32, 12], [164, 38, 18], [160, 30, 30], [120, 125, 8], [132, 130, 9], [16, 48, 107],
  ]
  const RED_FACE: readonly Rgb[] = [
    [158, 34, 14], [125, 10, 33], [120, 18, 45], [152, 29, 9], [117, 8, 24], [116, 18, 42], [144, 25, 0], [114, 8, 21], [116, 12, 20],
  ]
  it('a face laranja, lida sozinha, fica em aberto; a vermelha ao lado do laranja desfaz a dúvida', () => {
    for (const order of [[ORANGE_FACE, RED_FACE], [RED_FACE, ORANGE_FACE]]) {
      const session = new ScanSession()
      session.observe(order[0]!.map((rgb) => makeSample(rgb)))
      expect(session.warmUndecided).toBe(order[0] === ORANGE_FACE)
      session.observe(order[1]!.map((rgb) => makeSample(rgb)))
      expect(session.warmUndecided).toBe(false)
      expect(session.count).toBe(2)
      expect([...session.state.slice(9, 18)].sort().join('')).toBe('LLLRRRRRR')
      expect([...session.state.slice(36, 45)].sort().join('')).toBe('BDDDLLLLU')
    }
  })
  it('laranja com e sem reflexo não passa por duas cores', () => {
    const session = new ScanSession()
    session.observe(([[16, 92, 48], [138, 125, 8], [138, 125, 8], [138, 125, 8], [158, 33, 11], [153, 49, 35], [158, 33, 11], [153, 49, 35], [153, 49, 35]] as const)
      .map((rgb) => makeSample(rgb)))
    expect(session.warmUndecided).toBe(true)
  })
  it.each([['embaralhados', false], ['resolvidos ou quase', true]])('lê cubos %s, em qualquer ordem', (_, easy) => {
    const random = seededRandom(91)
    const total = { certo: 0, faltou: 0, errado: 0 }
    for (let run = 0; run < 200; run++) {
      const cube = easy ? applyMoves(SOLVED, randomMoves(run % 6, random)) : randomState(random)
      const session = new ScanSession()
      for (const f of shuffle([...FACES, ...FACES], random)) session.observe(shot(SEEN_CELLS[f][0]!.map((s) => cube[s]!), random))
      if (!session.complete) total.faltou++
      else if (session.state === cube || session.pending) total.certo++
      else total.errado++
    }
    expect(total.certo, JSON.stringify(total)).toBeGreaterThanOrEqual(196)
  })
  it('sabe as cores ainda no meio da leitura, ou avisa que está em dúvida', () => {
    const random = seededRandom(92)
    let wrong = 0
    let seen = 0
    for (let run = 0; run < 200; run++) {
      const cube = randomState(random)
      const session = new ScanSession()
      for (const f of shuffle(FACES, random).slice(0, 4)) {
        session.observe(shot(SEEN_CELLS[f][0]!.map((s) => cube[s]!), random))
        if (f !== 'R' && f !== 'L') continue
        seen++
        if (!session.warmUndecided && session.missing.includes(f)) wrong++
      }
    }
    expect(wrong / seen, `${wrong} de ${seen}`).toBeLessThan(0.03)
  })
})

describe('leitor ao vivo', () => {
  const reading = (letters: string) => ({ samples: photo(letters).map((rgb) => makeSample(rgb)) })
  it('confirma uma face depois de alguns quadros iguais', () => {
    const reader = new LiveReader()
    const results = [0, 66, 132, 198, 264, 330].map((t) => reader.update(reading('URFDFBURF'), t))
    expect(results.slice(0, 5).every((r) => r === null)).toBe(true)
    expect(results[5]).toHaveLength(9)
  })
  it('recomeça se as cores mudam e tolera falhas curtas', () => {
    const reader = new LiveReader()
    reader.update(reading('URFDFBURF'), 0)
    reader.update(reading('URFDFBURF'), 200)
    expect(reader.update(reading('RRFDFBURF'), 330)).toBeNull()
    for (const t of [396, 462]) expect(reader.update(null, t)).toBeNull()
    for (const t of [528, 594]) expect(reader.update(reading('RRFDFBURF'), t)).toBeNull()
    expect(reader.update(reading('RRFDFBURF'), 660)).toHaveLength(9)
  })
})

describe('celular lento', () => {
  const lattice = { center: { x: 100, y: 100 }, right: { x: 30, y: 0 }, down: { x: 0, y: 30 } }
  const face = { samples: photo('URFDFBURF').map((rgb) => makeSample(rgb)) }
  /** Procurar na imagem toda custa `wide` ms; acompanhar o cubo, `near`. Depois a página descansa o mesmo tanto. */
  const readAt = (wide: number, near: number) => {
    let cost = 0
    const finder = new SteadyFinder((_, last, all) => { cost = !last || all ? wide : near; return { lattice, found: 9, sure: true } })
    const reader = new LiveReader()
    for (let now = 0; now < 10000; now += cost + Math.max(60 - cost, cost, 10)) {
      const { detection } = finder.update({ data: new Uint8Array(0), width: 0, height: 0 }, now)
      if (reader.update(detection && face, now)) return now
    }
    return Infinity
  }
  it.each([[25, 1, 500], [100, 5, 800], [160, 8, 1200], [220, 12, 1500], [320, 20, 2500], [450, 30, 4000]])(
    'lê a face quando procurar o cubo leva %i ms', (wide, near, limit) => {
      expect(readAt(wide, near)).toBeLessThan(limit)
    })
  it('uma falha longa ainda reinicia a leitura num aparelho rápido', () => {
    const reader = new LiveReader()
    for (const t of [0, 60, 120, 180, 240]) expect(reader.update(face, t)).toBeNull()
    expect(reader.update(face, 700)).toBeNull()
  })
})

describe('detector do cubo na imagem', () => {
  const W = 640
  const H = 360
  interface Shot { x: number; y: number; cell: number; angle: number; gap: number; seam: Rgb; background: (x: number, y: number) => Rgb; noise: number }
  /** Desenha uma face com posição, tamanho e inclinação quaisquer, já com desfoque e ruído de webcam. */
  function shoot(colors: readonly Rgb[], shot: Shot, random: Random): Pixels {
    const raw = new Float32Array(W * H * 3)
    const [cos, sin] = [Math.cos(shot.angle), Math.sin(shot.angle)]
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = ((x - shot.x) * cos + (y - shot.y) * sin) / shot.cell + 1.5
      const v = ((y - shot.y) * cos - (x - shot.x) * sin) / shot.cell + 1.5
      let rgb = shot.background(x, y)
      if (u >= 0 && v >= 0 && u < 3 && v < 3) {
        const edge = Math.min(u % 1, 1 - (u % 1), v % 1, 1 - (v % 1))
        rgb = edge < shot.gap ? shot.seam : colors[Math.floor(v) * 3 + Math.floor(u)]!
      }
      raw.set(rgb, (y * W + x) * 3)
    }
    const data = new Uint8ClampedArray(W * H * 4).fill(255)
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) for (let k = 0; k < 3; k++) {
      let sum = 0
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) sum += raw[((y + j) * W + x + i) * 3 + k]!
      data[(y * W + x) * 4 + k] = sum / 9 + (random() - 0.5) * 2 * shot.noise
    }
    return { data, width: W, height: H }
  }
  const room = (x: number, y: number): Rgb => {
    if (x < 200) return [205, 203, 200]
    const plank = Math.floor(y / 45)
    return y % 45 < 3 ? [90, 75, 60] : [190 + (plank % 2) * 8, 170, 145]
  }
  it('acha uma face vermelha e laranja com o reflexo azulado de uma janela', () => {
    const random = seededRandom(42)
    let found = 0
    for (let i = 0; i < 20; i++) {
      const cell = between(random, 30, 58)
      const [x, y] = [between(random, 230, 410), 180]
      const shot: Shot = { x, y, cell, angle: between(random, -0.1, 0.1), gap: 0.03, seam: [90, 45, 20], background: room, noise: 2 }
      const colors = [...'LRRLRRLRR'].map((c) => (c === 'L' ? [158, 33, 11] : [116, 9, 23]) as unknown as Rgb)
      const pixels = shoot(colors, shot, random)
      // O reflexo cresce para a direita, até a cor medida na captura em que o cubo não era achado.
      for (let p = 0; p < W * H; p++) {
        const [dx, dy] = [(p % W) - x, Math.floor(p / W) - y]
        const veil = Math.min(1, Math.max(0, (dx / cell - 0.4) * 0.9 - dy / cell * 0.25))
        if (Math.max(Math.abs(dx), Math.abs(dy)) < cell * 1.6) [14, 41, 63].forEach((v, k) => { pixels.data[p * 4 + k]! += v * veil })
      }
      const lattice = detectFast(pixels, null, true)?.lattice
      if (lattice && Math.hypot(lattice.center.x - x, lattice.center.y - y) < cell * 0.2) found++
    }
    expect(found).toBeGreaterThanOrEqual(19)
  })
  const run = (random: Random, options: Partial<Shot>, letters?: string) => {
    const face = letters ?? Array.from({ length: 9 }, () => FACES[Math.floor(random() * 6)]!).join('')
    const cell = options.cell ?? between(random, 14, 60)
    const shot: Shot = {
      cell, x: between(random, cell * 2.2, W - cell * 2.2), y: between(random, Math.min(cell * 2.2, H / 2), Math.max(H - cell * 2.2, H / 2)),
      angle: between(random, -0.35, 0.35), gap: 0.05, seam: [20, 20, 20], background: room, noise: 3, ...options,
    }
    const pixels = shoot(photo(face), shot, random)
    const detection = detectFace(pixels)
    if (!detection) return 'perdida'
    const read = readFace(rectify(pixels, detection.lattice)).samples.map((s) =>
      FACES.reduce((a, b) => (distance(s.rgb, a) < distance(s.rgb, b) ? a : b))).join('')
    return read === face ? 'certa' : 'errada'
  }
  const distance = (rgb: Rgb, f: Face) => Math.hypot(...PAINT[f].map((p, k) => gamma(p) - rgb[k]!))
  const tally = (seed: number, runs: number, options: (random: Random) => Partial<Shot>) => {
    const random = seededRandom(seed)
    const total = { certa: 0, errada: 0, perdida: 0 }
    for (let i = 0; i < runs; i++) total[run(random, options(random))]++
    return total
  }

  it('acha e lê cubos com moldura preta em qualquer posição', () => {
    const total = tally(31, 120, () => ({}))
    expect(total.certa, JSON.stringify(total)).toBeGreaterThanOrEqual(114)
    expect(total.errada, JSON.stringify(total)).toBeLessThanOrEqual(2)
  })
  it('acha e lê cubos sem moldura, com emendas claras ou alaranjadas', () => {
    const total = tally(32, 120, (random) => ({ gap: 0.035, seam: random() < 0.5 ? [120, 70, 30] : [150, 140, 130] }))
    expect(total.certa, JSON.stringify(total)).toBeGreaterThanOrEqual(108)
    expect(total.errada, JSON.stringify(total)).toBeLessThanOrEqual(3)
  })
  it('lê de longe: o cubo com um décimo da altura da imagem', () => {
    const total = tally(33, 60, () => ({ cell: 12, noise: 2 }))
    expect(total.certa, JSON.stringify(total)).toBeGreaterThanOrEqual(52)
  })
  it('acha faces quase ou toda de uma cor, comuns no fim da solução', () => {
    const random = seededRandom(35)
    const total = { certa: 0, errada: 0, perdida: 0 }
    const faces = ['UUUUUUUUU', 'BBBBBBBBB', 'RRRRRRFFF', 'DDDDDDDDB', 'LLULLULLU']
    for (let i = 0; i < 100; i++) total[run(random, { gap: 0.035, seam: [70, 65, 60] }, faces[i % 5])]++
    expect(total.certa, JSON.stringify(total)).toBeGreaterThanOrEqual(90)
    // Sem emenda nenhuma, uma face lisa só vale perto de onde o cubo estava.
    const plain: Shot = { x: 300, y: 180, cell: 30, angle: 0.1, gap: 0, seam: [0, 0, 0], background: room, noise: 3 }
    const pixels = shoot(photo('BBBBBBBBB'), plain, random)
    const last = { center: { x: 330, y: 170 }, right: { x: 29, y: 0 }, down: { x: 0, y: 29 } }
    expect(detectFace(pixels)).toBeNull()
    const center = detectFace(pixels, last)!.lattice.center
    expect(Math.hypot(center.x - 300, center.y - 180)).toBeLessThan(3)
  })
  it('num cubo reto, o contorno sai reto', () => {
    const random = seededRandom(41)
    for (const cell of [30, 45, 58]) {
      const shot: Shot = { x: 320, y: 180, cell, angle: 0, gap: 0.04, seam: [107, 58, 28], background: room, noise: 2 }
      const { right, down } = detectFast(shoot(photo('DLULLLDDB'), shot, random), null, true)!.lattice
      for (const v of [right.y, down.x]) expect(Math.abs(v) / cell).toBeLessThan(0.07)
    }
  })
  it('não inventa um cubo onde não há', () => {
    const random = seededRandom(34)
    const nothing: Shot = { x: -999, y: 0, cell: 20, angle: 0, gap: 0, seam: [0, 0, 0], background: room, noise: 3 }
    for (let i = 0; i < 20; i++) expect(detectFace(shoot(photo('UUUUUUUUU'), nothing, random))).toBeNull()
  })
  // O pior caso real: cubo liso, sem emenda visível entre adesivos iguais, na frente de pele e cabelo.
  const person = (x: number, y: number): Rgb => {
    const head = Math.hypot((x - 320) / 90, (y - 190) / 130)
    if (head < 1) return y < 120 ? [38, 32, 30] : [214, 160, 136]
    return x < 180 ? [222, 172, 150] : room(x, y)
  }
  it('acha o cubo quando adesivos vizinhos da mesma cor se fundem', () => {
    const random = seededRandom(36)
    const total = { certa: 0, errada: 0, perdida: 0 }
    const faces = ['RRBRRBRRF', 'LLLLFBLLL', 'FFFFFFRBB', 'BBRBBRDDD', 'DDFDDFDDR']
    for (let i = 0; i < 50; i++) total[run(random, { gap: 0, background: person, cell: between(random, 18, 60) }, faces[i % 5])]++
    expect(total.certa, JSON.stringify(total)).toBeGreaterThanOrEqual(47)
    expect(total.errada, JSON.stringify(total)).toBeLessThanOrEqual(1)
  })
  it('quando o cubo sai, não confunde o rosto com ele', () => {
    const random = seededRandom(37)
    const nothing: Shot = { x: -999, y: 0, cell: 20, angle: 0, gap: 0, seam: [0, 0, 0], background: person, noise: 3 }
    for (let i = 0; i < 30; i++) {
      const cell = between(random, 15, 55)
      const last = { center: { x: between(random, 230, 410), y: between(random, 110, 250) }, right: { x: cell, y: 0 }, down: { x: 0, y: cell } }
      expect(detectFace(shoot(photo('UUUUUUUUU'), nothing, random), last)).toBeNull()
    }
  })
  /** Camisa laranja que a luz leva do amarelo ao vermelho, com as cores medidas num caso real. */
  const shirt = (random: Random) => {
    const light: readonly Rgb[] = [[255, 215, 130], [255, 195, 110], [250, 125, 55], [222, 75, 28], [215, 65, 20], [215, 65, 20]]
    const [middle, top, half, angle] = [between(random, 200, 440), between(random, 150, 260), between(random, 50, 190), between(random, 0, 6.28)]
    const [reach, start] = [between(random, 60, 260), between(random, 0.1, 0.6)]
    const skin: Rgb = random() < 0.5 ? [245, 242, 243] : [214, 160, 136]
    const folds = [0, 1, 2].map(() => ({ angle: between(random, 0, 6.28), width: between(random, 25, 140), depth: between(random, 0.02, 0.18) }))
    return (x: number, y: number): Rgb => {
      const [dx, dy] = [x - middle, y - top]
      if (Math.hypot(dx / 75, (dy + 110) / 105) < 1) return dy < -150 ? [38, 32, 30] : [205, 150, 125]
      if (dy > 0 && Math.abs(dx) < half) {
        let t = start + (dx * Math.cos(angle) + (dy - 60) * Math.sin(angle)) / reach
        for (const f of folds) t += f.depth * Math.sin(((x * Math.cos(f.angle) + y * Math.sin(f.angle)) * 6.28) / f.width)
        const at = Math.min(3.999, Math.max(0, t * 4))
        const from = light[Math.floor(at)]!
        const to = light[Math.floor(at) + 1]!
        return from.map((v, k) => v + (to[k]! - v) * (at % 1)) as unknown as Rgb
      }
      if (dy > 15 && Math.abs(dx) < half + 70) return skin
      if (Math.abs(dx) < 190) return (x % 6 < 3) === (y % 6 < 3) ? [42, 40, 45] : [95, 92, 100]
      return room(x, y)
    }
  }
  it('não confunde uma camisa laranja com o cubo', () => {
    const random = seededRandom(38)
    let fooled = 0
    for (let i = 0; i < 60; i++) {
      const pixels = shoot(photo('UUUUUUUUU'), { x: -999, y: 0, cell: 20, angle: 0, gap: 0, seam: [0, 0, 0], background: shirt(random), noise: 2 }, random)
      const cell = between(random, 15, 50)
      const last = { center: { x: between(random, 200, 440), y: between(random, 200, 300) }, right: { x: cell, y: 0 }, down: { x: 0, y: cell } }
      if (detectFace(pixels)) fooled++
      if (detectFace(pixels, last)) fooled++
    }
    expect(fooled).toBeLessThanOrEqual(4)
  })
  it('acha o cubo na frente de uma camisa laranja', () => {
    const random = seededRandom(39)
    const total = { certa: 0, errada: 0, perdida: 0 }
    for (let i = 0; i < 60; i++) total[run(random, { background: shirt(random), gap: i % 2 ? 0.05 : 0 })]++
    expect(total.certa, JSON.stringify(total)).toBeGreaterThanOrEqual(56)
    expect(total.errada, JSON.stringify(total)).toBeLessThanOrEqual(1)
  })
  it('o contorno não surge num quadro isolado, não pisca e some quando o cubo sai', () => {
    const lattice = (x: number) => ({ center: { x, y: 100 }, right: { x: 30, y: 0 }, down: { x: 0, y: 30 } })
    let seen: number | null = null
    const finder = new SteadyFinder(() => (seen === null ? null : { lattice: lattice(seen), found: 9, sure: true }))
    const at = (x: number | null, now: number) => { seen = x; return finder.update({ data: new Uint8Array(0), width: 0, height: 0 }, now) }
    expect(at(100, 0).outline).toBeNull()
    expect(at(null, 60).outline).toBeNull()
    expect(at(101, 120).outline).not.toBeNull()
    expect(at(null, 200).outline).not.toBeNull()
    // Um salto para longe só vale depois de confirmado.
    expect(at(400, 260).outline!.center.x).toBeLessThan(110)
    expect(at(401, 320).outline!.center.x).toBeGreaterThan(390)
    expect(at(null, 900).outline).toBeNull()
  })
  /** Um objeto pequeno e parecido com um cubo, parado na estante. */
  const shelf = (behind: (x: number, y: number) => Rgb) => (x: number, y: number): Rgb => {
    const [u, v] = [(x - 480) / 11, (y - 8) / 11]
    if (u < 0 || v < 0 || u >= 3 || v >= 3) return behind(x, y)
    return Math.min(u % 1, v % 1) < 0.12 ? [15, 15, 15] : v < 1 ? PAINT.B.map(gamma) as unknown as Rgb : [225, 222, 220]
  }
  it('larga um objeto parecido assim que o cubo entra em cena, e o acha de novo depois que ele sai', () => {
    const random = seededRandom(40)
    const base = { angle: 0, gap: 0.05, seam: [110, 80, 40] as Rgb, background: shelf(person), noise: 2 }
    const finder = new SteadyFinder()
    let now = 0
    const watch = (cube: { x: number; y: number; cell: number } | null, frames: number) => {
      const near: number[] = []
      for (let i = 0; i < frames; i++) {
        const at = cube ? { ...cube, x: cube.x + random() * 4, y: cube.y + random() * 4 } : { x: -999, y: 0, cell: 20 }
        const { detection } = finder.update(shoot(photo('RRRUDDUDD'), { ...base, ...at }, random), (now += 70))
        if (detection) near.push(cube ? Math.hypot(detection.lattice.center.x - at.x, detection.lattice.center.y - at.y) : 0)
      }
      return near
    }
    // Sozinho, o objeto engana o detector: é o caso que prendia a leitura.
    expect(watch(null, 12).length).toBeGreaterThan(6)
    for (const cube of [{ x: 290, y: 180, cell: 58 }, { x: 330, y: 200, cell: 40 }]) {
      watch(cube, 9)
      const found = watch(cube, 6)
      expect(found).toHaveLength(6)
      for (const d of found) expect(d).toBeLessThan(6)
      watch(null, 20)
    }
  })
  it('uma imagem duvidosa não segura o contorno para sempre', () => {
    const lattice = { center: { x: 100, y: 100 }, right: { x: 30, y: 0 }, down: { x: 0, y: 30 } }
    let sure = true
    // Longe de onde o cubo estava, a mesma imagem não convence.
    const finder = new SteadyFinder((_, last) => (sure || last ? { lattice, found: 9, sure } : null))
    const at = (now: number) => finder.update({ data: new Uint8Array(0), width: 0, height: 0 }, now).detection
    for (let now = 0; now < 1000; now += 70) at(now)
    sure = false
    expect(at(1050)).not.toBeNull()
    let last = 0
    for (let now = 1120; now < 12000; now += 70) if (at(now)) last = now
    expect(last).toBeLessThan(6000)
  })
})

describe('reflexo sobre o cubo', () => {
  /** Uma face lisa com manchas de luz branca, que chegam a cobrir mais da metade de um adesivo. */
  const shiny = (letters: string, random: Random): Pixels => {
    const size = 96
    const data = new Uint8ClampedArray(size * size * 4).fill(255)
    const spots = [...letters].map((_, i) => ({
      x: ((i % 3) + 0.5 + (random() < 0.5 ? -0.3 : 0.3)) * 32, y: (Math.floor(i / 3) + 0.5 + (random() - 0.5) * 0.4) * 32,
      w: 8 + random() * 8, h: 7 + random() * 9, light: 0.3 + random() * 0.4,
    }))
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const cell = Math.floor(y / 32) * 3 + Math.floor(x / 32)
        const { x: sx, y: sy, w, h, light } = spots[cell]!
        const veil = Math.hypot((x - sx) / w, (y - sy) / h) < 1 ? light : 0
        PAINT[letters[cell] as Face].map(gamma).forEach((v, k) => { data[(y * size + x) * 4 + k] = v + (255 - v) * veil + (random() - 0.5) * 6 })
      }
    return { data, width: size, height: size }
  }
  it('lê a cor do adesivo, e não a do brilho', () => {
    const random = seededRandom(81)
    const errors: string[] = []
    for (let i = 0; i < 1000; i++) {
      const letters = Array.from({ length: 9 }, () => FACES[Math.floor(random() * 6)]!).join('')
      const read = readFace(shiny(letters, random)).samples
      const clean = byFace((f) => rgbToLab(PAINT[f].map(gamma) as unknown as Rgb))
      read.forEach((s, k) => { const g = guess(s.lab, clean); if (g !== letters[k]) errors.push(`${letters[k]}>${g}`) })
    }
    expect(errors.length / 9000, errors.slice(0, 12).join(' ')).toBeLessThan(0.005)
  })
})
