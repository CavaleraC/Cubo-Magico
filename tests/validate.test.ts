import { describe, expect, it } from 'vitest'
import { buildState, readCorners, readEdges } from '../src/cube/cubies'
import { FACES } from '../src/cube/geometry'
import { randomState, seededRandom } from '../src/cube/scramble'
import { SOLVED } from '../src/cube/state'
import { rotateFaceStickers, validate, type Validation } from '../src/cube/validate'

const random = seededRandom(42)
const states = [SOLVED, ...Array.from({ length: 50 }, () => randomState(random))]
const kinds = (v: Validation) => (v.valid ? [] : v.problems.map((p) => p.kind))
const pieces = (state: string) => ({
  corners: readCorners(state).map((p) => ({ ...p })),
  edges: readEdges(state).map((p) => ({ ...p })),
})
const paint = (state: string, i: number, color: string) => state.slice(0, i) + color + state.slice(i + 1)

describe('validação', () => {
  it('aceita estados possíveis', () => {
    for (const s of states) expect(validate(s)).toEqual({ valid: true })
  })
  it('detecta canto torcido, em qualquer canto e sentido', () => {
    for (const s of states) for (let slot = 0; slot < 8; slot++) for (const twist of [1, 2]) {
      const { corners, edges } = pieces(s)
      corners[slot]!.orientation = (corners[slot]!.orientation + twist) % 3
      expect(kinds(validate(buildState(corners, edges)))).toEqual(['canto-torcido'])
    }
  })
  it('detecta meio invertido, em qualquer meio', () => {
    for (const s of states.slice(0, 20)) for (let slot = 0; slot < 12; slot++) {
      const { corners, edges } = pieces(s)
      edges[slot]!.orientation = 1 - edges[slot]!.orientation
      expect(kinds(validate(buildState(corners, edges)))).toEqual(['meio-invertido'])
    }
  })
  it('detecta duas peças trocadas, cantos ou meios', () => {
    for (const s of states) for (const type of ['corners', 'edges'] as const) {
      const p = pieces(s)
      ;[p[type][0], p[type][5]] = [p[type][5]!, p[type][0]!]
      expect(kinds(validate(buildState(p.corners, p.edges)))).toEqual(['pecas-trocadas'])
    }
  })
  it('acumula problemas independentes', () => {
    const { corners, edges } = pieces(SOLVED)
    corners[0]!.orientation = 1
    edges[0]!.orientation = 1
    ;[edges[3], edges[4]] = [edges[4]!, edges[3]!]
    expect(kinds(validate(buildState(corners, edges)))).toEqual(['canto-torcido', 'meio-invertido', 'pecas-trocadas'])
  })
  it('explica contagem errada e aponta o adesivo culpado', () => {
    for (const s of states.slice(1)) {
      const i = 20
      const wrong = FACES.find((f) => f !== s[i])!
      const v = validate(paint(s, i, wrong))
      expect(kinds(v)[0]).toBe('contagem')
      const suggestion = !v.valid && v.suggestions[0]
      if (suggestion && suggestion.kind === 'conferir-adesivos') expect(suggestion.stickers).toContain(i)
    }
    const v = validate(paint(SOLVED, 0, 'R'))
    expect(!v.valid && v.problems[0]!.message).toBe('Cada cor precisa aparecer 9 vezes, mas foram lidos 8 de branco e 10 de vermelho.')
    expect(!v.valid && v.suggestions[0]).toMatchObject({ kind: 'conferir-adesivos', stickers: [0] })
  })
  it('detecta peça impossível', () => {
    // Troca azul e branco entre os meios UF e UB: surgem um meio azul-verde e um branco-branco.
    const v = validate(paint(paint(SOLVED, 7, 'B'), 46, 'U'))
    expect(kinds(v)).toContain('peca-impossivel')
    expect(!v.valid && v.problems[0]!.stickers.length).toBeGreaterThan(0)
  })
  it('detecta peça repetida', () => {
    // Vermelho e laranja confundidos nos meios UR e DL: contagem certa, peças repetidas.
    const v = validate(paint(paint(SOLVED, 10, 'L'), 43, 'R'))
    expect(kinds(v)).toEqual(['peca-repetida', 'peca-repetida'])
    const suggestion = !v.valid && v.suggestions[0]
    expect(suggestion && suggestion.kind === 'conferir-adesivos' && suggestion.stickers).toEqual(expect.arrayContaining([10, 43]))
  })
  it('reconhece uma face escaneada girada e propõe a correção', () => {
    let unique = 0
    for (const s of states.slice(1)) for (const face of FACES) for (const n of [1, 2, 3]) {
      const v = validate(rotateFaceStickers(s, face, n))
      if (v.valid) continue
      const suggestion = v.suggestions[0]!
      if (suggestion.kind !== 'face-girada') continue
      unique++
      expect(suggestion.fixed).toBe(s)
      expect(suggestion.faces).toEqual([face])
    }
    expect(unique).toBeGreaterThan(50 * 18 * 0.95)
  })
  it('reconhece duas faces escaneadas giradas', () => {
    let recognized = 0
    for (const s of states.slice(1)) {
      const v = validate(rotateFaceStickers(rotateFaceStickers(s, 'U', 1), 'R', 3))
      const suggestion = !v.valid && v.suggestions[0]
      if (!suggestion || suggestion.kind !== 'face-girada') continue
      recognized++
      expect(suggestion.fixed).toBe(s)
    }
    expect(recognized).toBeGreaterThan(40)
  })
  it('canto torcido e meio invertido explicam que girar não resolve', () => {
    const { corners, edges } = pieces(states[1]!)
    corners[0]!.orientation = (corners[0]!.orientation + 1) % 3
    const v = validate(buildState(corners, edges))
    expect(!v.valid && v.suggestions.map((x) => x.kind)).toContain('desmontado')
  })
  it('a dica para duas cores trocadas sempre inclui um dos adesivos errados', () => {
    let hints = 0
    for (const s of states.slice(1)) for (let n = 0; n < 6; n++) {
      const pick = () => { let i; do i = Math.floor(random() * 54); while (i % 9 === 4); return i }
      const i = pick()
      const j = pick()
      if (s[i] === s[j]) continue
      const v = validate(paint(paint(s, i, s[j]!), j, s[i]!))
      expect(v.valid).toBe(false)
      const hint = !v.valid && v.suggestions[0]
      if (!hint || hint.kind !== 'conferir-adesivos') continue
      hints++
      expect(hint.stickers.includes(i) || hint.stickers.includes(j)).toBe(true)
    }
    expect(hints).toBeGreaterThan(150)
  })
  it('informa o que falta escanear', () => {
    const v = validate(SOLVED.slice(0, 45) + '?'.repeat(9))
    expect(kinds(v)).toEqual(['incompleto'])
    expect(!v.valid && v.suggestions[0]!.message).toBe('Escaneie: face de trás.')
  })
  it('recusa centros repetidos', () => {
    expect(kinds(validate(paint(SOLVED, 4, 'R')))).toEqual(['centros'])
  })
})
