import { describe, expect, it } from 'vitest'
import { buildState, readCorners, readEdges } from '../src/cube/cubies'
import { FACES } from '../src/cube/geometry'
import { FACE_TURNS, ROTATIONS, applyMoves, formatMoves, invertMoves, parseMoves } from '../src/cube/moves'
import { randomMoves, randomState, seededRandom } from '../src/cube/scramble'
import { SOLVED, isSolved, normalize } from '../src/cube/state'
import { isPossible } from '../src/cube/validate'

const run = (text: string, from = SOLVED) => applyMoves(from, parseMoves(text))
const order = (text: string) => {
  let state = run(text)
  let n = 1
  while (state !== SOLVED) { state = run(text, state); n++ }
  return n
}

describe('movimentos', () => {
  it('R leva a coluna direita da frente para cima', () => {
    const state = run('R')
    expect([2, 5, 8].map((i) => state[i]).join('')).toBe('FFF')
    expect([20, 23, 26].map((i) => state[i]).join('')).toBe('DDD')
  })
  it('U leva a linha de cima da frente para a esquerda', () => {
    expect(run('U').slice(36, 39)).toBe('FFF')
  })
  it('F leva a linha de baixo de cima para a direita', () => {
    const state = run('F')
    expect([9, 12, 15].map((i) => state[i]).join('')).toBe('UUU')
  })
  it.each([...FACE_TURNS, ...ROTATIONS])('%s tem ordem 4, e 2 e \' são coerentes', (m) => {
    expect(order(m)).toBe(4)
    expect(run(`${m}2`)).toBe(run(`${m} ${m}`))
    expect(run(`${m}'`)).toBe(run(`${m} ${m} ${m}`))
  })
  it.each([["R U R' U'", 6], ['R U', 105], ["R U R' U R U2 R'", 6]])('%s tem a ordem conhecida %i', (text, n) => {
    expect(order(text)).toBe(n)
  })
  it('a permutação T só troca dois cantos e dois meios', () => {
    const t = "R U R' U' R' F R2 U' R' U' R U R' F'"
    expect(order(t)).toBe(2)
    expect(readCorners(run(t)).filter((p, i) => p.piece !== i)).toHaveLength(2)
    expect(readEdges(run(t)).filter((p, i) => p.piece !== i)).toHaveLength(2)
  })
  it('girar o cubo inteiro equivale a trocar as faces', () => {
    expect(run("y F y'")).toBe(run('R'))
    expect(run("x U x'")).toBe(run('F'))
    expect(run("z U z'")).toBe(run('L'))
    expect(isSolved(run('x y z2'))).toBe(true)
    expect(normalize(run('x y z2'))).toBe(SOLVED)
  })
  it('o inverso desfaz e o texto vai e volta', () => {
    const random = seededRandom(1)
    for (let i = 0; i < 100; i++) {
      const moves = randomMoves(25, random)
      expect(applyMoves(applyMoves(SOLVED, moves), invertMoves(moves))).toBe(SOLVED)
      expect(parseMoves(formatMoves(moves))).toEqual(moves)
    }
  })
  it('recusa notação desconhecida', () => {
    expect(() => parseMoves('R X')).toThrow('Movimento desconhecido')
  })
})

describe('peças', () => {
  it('ler e remontar preserva o estado', () => {
    const random = seededRandom(2)
    for (let i = 0; i < 300; i++) {
      const state = i % 2 ? randomState(random) : applyMoves(SOLVED, randomMoves(30, random))
      expect(buildState(readCorners(state), readEdges(state))).toBe(state)
      expect(isPossible(state)).toBe(true)
      for (const f of FACES) expect([...state].filter((c) => c === f)).toHaveLength(9)
    }
  })
})
