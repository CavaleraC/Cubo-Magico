import { describe, expect, it } from 'vitest'
import { FACES, centerIndex, faceOfIndex, type Face } from '../src/cube/geometry'
import { FACE_TURNS, INNER_TURNS, MOVE_GEOMETRY, ROTATIONS, applyMove, applyMoves, type Move, type Turns } from '../src/cube/moves'
import { randomMoves, randomState, seededRandom } from '../src/cube/scramble'
import { SOLVED, isSolved } from '../src/cube/state'
import { describeMove } from '../src/guide/describe'
import { TurnArrow, arrowPath } from '../src/render3d/arrow'
import { CubeModel } from '../src/render3d/model'
import { Player } from '../src/render3d/player'
import { solve } from '../src/solver/solve'

const ALL_MOVES: Move[] = [...FACE_TURNS, ...INNER_TURNS, ...ROTATIONS].flatMap((base) => ([1, 2, 3] as Turns[]).map((turns) => ({ base, turns })))

describe('modelo 3D', () => {
  it.each(ALL_MOVES)('$base$turns chega ao mesmo estado da lógica', (move) => {
    const start = randomState(seededRandom(5))
    const model = new CubeModel(start)
    model.beginTurn(move)
    model.setTurnProgress(1)
    expect(model.readState()).toBe(applyMove(start, move))
    model.endTurn()
    expect(model.readState()).toBe(applyMove(start, move))
  })
  it('continua igual à lógica após 5.000 giros seguidos, sem acumular erro', () => {
    const random = seededRandom(6)
    const model = new CubeModel(SOLVED)
    let state = SOLVED
    for (let i = 0; i < 5000; i++) {
      const move = ALL_MOVES[Math.floor(random() * ALL_MOVES.length)]!
      model.beginTurn(move)
      model.setTurnProgress(random())
      if (random() < 0.2) model.cancelTurn()
      else { model.endTurn(); state = applyMove(state, move) }
      if (model.readState() !== state) throw new Error(`Divergiu no giro ${i}`)
    }
  })
  it.each(ALL_MOVES)('marca o lugar de destino no meio de $base$turns', (move) => {
    const model = new CubeModel(randomState(seededRandom(5)))
    model.beginTurn(move)
    model.setTurnProgress(0.4)
    expect(() => model.setFocus([], ['FR', 'DFR'])).not.toThrow()
  })
})

describe('reprodutor', () => {
  it('termina no estado da lógica mesmo com comandos no meio das animações', () => {
    const random = seededRandom(7)
    for (let run = 0; run < 60; run++) {
      const start = applyMoves(SOLVED, randomMoves(25, random))
      const model = new CubeModel(start)
      const player = new Player(model)
      const steps = solve(start)
      player.setSteps(steps)
      let now = 0
      for (let i = 0; i < 80; i++) {
        const action = random()
        if (action < 0.35) player.next()
        else if (action < 0.5) player.previous()
        else if (action < 0.6) player.replay()
        const frames = Math.floor(random() * 60)
        for (let f = 0; f < frames; f++) player.tick((now += 16))
        expect(player.state).toBe(applyMoves(start, steps.slice(0, player.index)))
      }
      player.settle()
      expect(model.readState()).toBe(player.state)
      while (player.next()) player.tick((now += 16))
      player.settle()
      expect(isSolved(model.readState())).toBe(true)
    }
  })
  it('a demonstração volta sozinha ao estado atual do cubo', () => {
    const model = new CubeModel(SOLVED)
    let rewinds = 0
    const player = new Player(model, { onRewind: () => rewinds++ })
    player.setSteps([{ base: 'R', turns: 1 }])
    for (let now = 0; now < 5000; now += 16) player.tick(now)
    expect(rewinds).toBe(1)
    expect(player.index).toBe(0)
    expect(model.readState()).toBe(SOLVED)
  })
  it('com movimento reduzido, avança na hora e não demonstra sozinho', () => {
    const model = new CubeModel(SOLVED)
    const player = new Player(model, { reducedMotion: () => true })
    player.setSteps([{ base: 'R', turns: 1 }, { base: 'U', turns: 1 }])
    expect(player.tick(0)).toBe(false)
    player.next()
    expect(model.readState()).toBe(applyMove(SOLVED, { base: 'R', turns: 1 }))
    player.replay()
    expect(player.tick(0)).toBe(true)
  })
})

describe('seta e texto concordam com o giro', () => {
  it.each(ALL_MOVES)('a seta de $base$turns aponta no sentido do giro', (move) => {
    const { start, end } = arrowPath(move)
    const axis = MOVE_GEOMETRY[move.base].axis
    const cross = start.clone().cross(end).getComponent(axis)
    if (move.turns !== 2) {
      // Segue a face da frente (ou de cima, para F, B e z) e confere para onde ela vai.
      const from: Face = axis === 2 ? 'U' : 'F'
      const turned = applyMove(SOLVED, { ...move, base: (['x', 'y', 'z'] as const)[axis]!, turns: direction(move) })
      const to = FACES.find((f) => turned[centerIndex(f)] === from)!
      const normal = (f: Face) => ({ U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1], D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1] })[f]
      const [a, b] = [normal(from), normal(to)]
      const expected = [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!][axis]!
      expect(Math.sign(cross)).toBe(expected)
    }
    const arrow = new TurnArrow()
    arrow.show(move)
    expect(arrow.root.children).toHaveLength(MOVE_GEOMETRY[move.base].layers.length * 2)
  })

  it.each(ALL_MOVES.filter((m) => m.turns !== 2))('o texto de $base$turns diz para onde os adesivos vão', (move) => {
    const topView = ['F', 'B', 'Fw', 'S', 'z'].includes(move.base)
    const from: Face = topView ? 'U' : 'F'
    const turned = applyMove(numbered(), move)
    const moved = [...turned].findIndex((c, to) => faceOfIndex(c.charCodeAt(0) - 200) === from && faceOfIndex(to) !== from)
    const word = { U: 'para cima', D: 'para baixo', L: 'para a esquerda', R: 'para a direita', F: '', B: '' }[faceOfIndex(moved)]
    expect(describeMove(move)).toContain(word)
  })
})

/** Estado com um símbolo diferente por adesivo, para rastrear cada um. */
function numbered() {
  return String.fromCharCode(...Array.from({ length: 54 }, (_, i) => 200 + i))
}

/** Traduz L, D e B para o giro equivalente do cubo inteiro. */
function direction({ base, turns }: Move): Turns {
  return (['L', 'D', 'B', 'M'].includes(base) ? 4 - turns : turns) as Turns
}
