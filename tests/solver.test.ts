import { describe, expect, it } from 'vitest'
import { applyMoves, parseMoves } from '../src/cube/moves'
import { randomMoves, randomState, seededRandom } from '../src/cube/scramble'
import { SOLVED, isSolved, normalize } from '../src/cube/state'
import { solve } from '../src/solver/solve'

function checkAll(states: string[]) {
  const failed = states.filter((s) => {
    const moves = solve(s)
    return moves.length > 21 || !isSolved(applyMoves(s, moves))
  })
  expect(failed).toEqual([])
}

describe('solver', () => {
  it('resolve 1.000 embaralhamentos por giros', () => {
    const random = seededRandom(2026)
    checkAll(Array.from({ length: 1000 }, () => applyMoves(SOLVED, randomMoves(25, random))))
  })
  it('resolve 1.000 estados sorteados entre todos os possíveis', () => {
    const random = seededRandom(1974)
    checkAll(Array.from({ length: 1000 }, () => randomState(random)))
  })
  it('não faz nada com o cubo resolvido', () => {
    expect(solve(SOLVED)).toEqual([])
  })
  it('resolve o superflip, que exige 20 movimentos', () => {
    const state = applyMoves(SOLVED, parseMoves("U R2 F B R B2 R U2 L B2 R U' D' R2 F R' L B2 U2 F2"))
    expect(solve(state).length).toBeGreaterThanOrEqual(20)
    checkAll([state])
  })
  it('a solução vale para a posição em que o cubo está sendo segurado', () => {
    const state = applyMoves(SOLVED, parseMoves("R U F' L2 D x y'"))
    expect(isSolved(applyMoves(state, solve(state)))).toBe(true)
    expect(isSolved(applyMoves(normalize(state), solve(state)))).toBe(true)
  })
  it('recusa um cubo impossível', () => {
    const s = [...SOLVED]
    ;[s[7], s[19]] = [s[19]!, s[7]!]
    expect(() => solve(s.join(''))).toThrow('não pode ser resolvido')
  })
})
