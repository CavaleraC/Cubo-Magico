import min2phase from 'min2phase.js'
import { applyMoves, parseMoves, type Move } from '../cube/moves'
import { isSolved, normalize } from '../cube/state'
import { isPossible } from '../cube/validate'

/** Prepara as tabelas do solver (cerca de 0,1 s no PC). */
export const initSolver = () => min2phase.initFull()

/** Resolve o cubo e confere a solução com a nossa própria lógica antes de devolvê-la. */
export function solve(state: string): Move[] {
  const cube = normalize(state)
  if (isSolved(cube)) return []
  if (!isPossible(cube)) throw new Error('Este cubo não pode ser resolvido. Valide o estado antes.')
  const answer = min2phase.solve(cube)
  if (/error/i.test(answer)) throw new Error(`O solver não encontrou solução (${answer.trim()}).`)
  const moves = parseMoves(answer)
  if (!isSolved(applyMoves(cube, moves))) throw new Error('O solver devolveu uma solução incorreta.')
  return moves
}
