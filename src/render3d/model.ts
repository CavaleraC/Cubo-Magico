import { Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Path, Quaternion, Shape, ShapeGeometry, Vector3 } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { STICKERS, stickerAt, type Vec3 } from '../cube/geometry'
import type { Object3D } from 'three'
import { MOVE_GEOMETRY, isRotation, type Move } from '../cube/moves'
import { pieceKey, slotStickers, type Mark } from '../guide/focus'

/** Cores na tela. Branco e amarelo são contidos de propósito, para não iluminar o cubo real. */
export const STICKER_COLORS: Record<string, string> = {
  U: '#d2d2d2', R: '#b0121b', F: '#00893f', D: '#d8b400', L: '#e56a00', B: '#0f4fb4', '?': '#3a3a3a',
}

const AXES = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)] as const
const round = (v: Vector3): Vec3 => [Math.round(v.x) + 0, Math.round(v.y) + 0, Math.round(v.z) + 0]

/** Ângulo total de um movimento; o giro anti-horário vai pelo caminho curto. */
export function turnAngle({ base, turns }: Move): number {
  return MOVE_GEOMETRY[base].sign * (turns === 3 ? -1 : turns) * (Math.PI / 2)
}

/** Brilho do que não está em destaque: dá para reconhecer a cor, mas o olhar não para ali. */
const DIMMED = 0.13

function rounded<T extends Path>(shape: T, size: number, radius: number): T {
  const h = size / 2
  const k = h - radius
  shape.absarc(k, k, radius, 0, Math.PI / 2, false)
  shape.absarc(-k, k, radius, Math.PI / 2, Math.PI, false)
  shape.absarc(-k, -k, radius, Math.PI, Math.PI * 1.5, false)
  shape.absarc(k, -k, radius, Math.PI * 1.5, Math.PI * 2, false)
  return shape
}
const stickerShape = (size: number, radius: number) => new ShapeGeometry(rounded(new Shape(), size, radius), 6)
/** Moldura em volta de um adesivo. */
function frameShape() {
  const shape = rounded(new Shape(), 0.96, 0.17)
  shape.holes.push(rounded(new Path(), 0.8, 0.11))
  return new ShapeGeometry(shape, 6)
}

interface StickerMesh extends Mesh {
  material: MeshLambertMaterial
}
interface Piece {
  readonly group: Group
  readonly home: Vec3
  readonly stickers: { readonly index: number; readonly normal: Vector3; readonly mesh: StickerMesh; color: string }[]
}

/**
 * O cubo como grafo de cena: 26 peças que giram de verdade. Depois de cada giro
 * as peças ficam onde pararam; nada é repintado a partir da lógica. Por isso
 * `readState` é uma conferência independente do que a tela mostra.
 */
export class CubeModel {
  readonly root = new Group()
  private readonly pivot = new Group()
  private readonly pieces: Piece[] = []
  private marks: readonly Mark[] | null = null
  private slots: readonly string[] = []
  /** Molduras no lugar de destino. Ficam no lugar enquanto as camadas giram; só o acompanham quando o cubo inteiro vira. */
  private readonly frames = new Group()
  private readonly frameShape = frameShape()
  private readonly frameMaterial = new MeshBasicMaterial({ color: '#f2f2f2' })
  private turning: { move: Move; pieces: Piece[] } | null = null

  constructor(state: string) {
    const body = new RoundedBoxGeometry(0.98, 0.98, 0.98, 3, 0.09)
    const plastic = new MeshLambertMaterial({ color: '#1c1c1c' })
    const face = stickerShape(0.84, 0.13)
    this.root.add(this.pivot, this.frames)

    const byPosition = new Map<string, Piece>()
    for (const sticker of STICKERS) {
      const key = sticker.pos.join()
      let piece = byPosition.get(key)
      if (!piece) {
        const group = new Group()
        group.add(new Mesh(body, plastic))
        this.root.add(group)
        piece = { group, home: sticker.pos, stickers: [] }
        byPosition.set(key, piece)
        this.pieces.push(piece)
      }
      const normal = new Vector3(...sticker.normal)
      const mesh = new Mesh(face, new MeshLambertMaterial()) as StickerMesh
      mesh.position.copy(normal).multiplyScalar(0.495)
      mesh.quaternion.setFromUnitVectors(AXES[2], normal)
      piece.group.add(mesh)
      piece.stickers.push({ index: sticker.index, normal, mesh, color: '?' })
    }
    this.setState(state)
  }

  /** Posição atual (0 a 53) do adesivo desenhado por um objeto da cena. */
  positionOf(object: Object3D): number | null {
    for (const { group, stickers } of this.pieces) {
      const sticker = stickers.find((s) => s.mesh === object)
      if (sticker) return stickerAt(round(group.position), round(sticker.normal.clone().applyQuaternion(group.quaternion)))
    }
    return null
  }

  /** Volta as peças ao lugar de origem e pinta o estado dado. */
  setState(state: string) {
    this.cancelTurn()
    for (const piece of this.pieces) {
      piece.group.position.set(...piece.home)
      piece.group.quaternion.identity()
      for (const sticker of piece.stickers) {
        sticker.color = state[sticker.index]!
      }
    }
    this.paint()
    this.placeFrames()
  }

  /** Destaca peças e marca os lugares para onde vão. Sem `marks`, o cubo todo fica com as cores normais. */
  setFocus(marks: readonly Mark[] | null, slots: readonly string[] = []) {
    this.marks = marks
    this.slots = slots
    this.paint()
    this.placeFrames()
  }

  private paint() {
    for (const { stickers } of this.pieces) {
      const key = pieceKey(stickers.map((s) => s.color))
      const own = this.marks?.filter((m) => m.piece === key)
      for (const { color, mesh } of stickers) {
        mesh.material.color.set(STICKER_COLORS[color]!)
        // Os centros ficam sempre à vista: é por eles que a pessoa segura o cubo.
        if (own && stickers.length > 1 && !own.some((m) => !m.color || m.color === color)) mesh.material.color.multiplyScalar(DIMMED)
      }
    }
  }

  private placeFrames() {
    this.frames.clear()
    if (this.slots.length === 0) return
    // No meio de uma virada, as peças ainda estão, dentro do pivô, onde ela começou.
    const state = this.turning && isRotation(this.turning.move) ? this.localState() : this.readState()
    for (const index of this.slots.flatMap((slot) => slotStickers(state, slot))) {
      const { pos, normal } = STICKERS[index]!
      const frame = new Mesh(this.frameShape, this.frameMaterial)
      const out = new Vector3(...normal)
      frame.position.set(...pos).addScaledVector(out, 0.51)
      frame.quaternion.setFromUnitVectors(AXES[2], out)
      this.frames.add(frame)
    }
    if (this.turning && isRotation(this.turning.move)) this.pivot.add(this.frames)
  }

  beginTurn(move: Move) {
    if (this.turning) throw new Error('Já existe um giro em andamento.')
    const { axis, layers } = MOVE_GEOMETRY[move.base]
    const pieces = this.pieces.filter((p) => layers.includes(Math.round(p.group.position.getComponent(axis))))
    for (const piece of pieces) this.pivot.add(piece.group)
    if (isRotation(move)) this.pivot.add(this.frames)
    this.turning = { move, pieces }
  }

  /** 0 = antes do giro, 1 = giro completo. */
  setTurnProgress(progress: number) {
    if (!this.turning) return
    const { move } = this.turning
    this.pivot.quaternion.setFromAxisAngle(AXES[MOVE_GEOMETRY[move.base].axis], turnAngle(move) * progress)
  }

  endTurn() {
    if (!this.turning) return
    this.setTurnProgress(1)
    for (const { group } of this.release()) {
      group.position.applyQuaternion(this.pivot.quaternion)
      group.quaternion.premultiply(this.pivot.quaternion)
      snap(group)
    }
    this.pivot.quaternion.identity()
    this.placeFrames()
  }

  cancelTurn() {
    if (!this.turning) return
    this.release()
    this.pivot.quaternion.identity()
  }

  private release(): Piece[] {
    const { pieces } = this.turning!
    for (const piece of pieces) this.root.add(piece.group)
    this.root.add(this.frames)
    this.turning = null
    return pieces
  }

  /** Lê o cubo a partir da posição real de cada adesivo na cena. */
  readState(): string {
    return this.read(this.pivot.quaternion)
  }
  private localState() {
    return this.read(new Quaternion())
  }
  private read(turned: Quaternion): string {
    const out: string[] = Array(54)
    for (const { group, stickers } of this.pieces) {
      const inPivot = group.parent === this.pivot
      const quaternion = inPivot ? turned.clone().multiply(group.quaternion) : group.quaternion
      const position = group.position.clone()
      if (inPivot) position.applyQuaternion(turned)
      for (const { normal, color } of stickers)
        out[stickerAt(round(position), round(normal.clone().applyQuaternion(quaternion)))] = color
    }
    return out.join('')
  }
}

/** Elimina o erro de arredondamento, para que ele não se acumule entre giros. */
function snap(group: Group) {
  group.position.round()
  const x = AXES[0].clone().applyQuaternion(group.quaternion).round()
  const y = AXES[1].clone().applyQuaternion(group.quaternion).round()
  const z = new Vector3().crossVectors(x, y)
  const matrix = group.matrix.makeBasis(x, y, z)
  group.quaternion.copy(new Quaternion().setFromRotationMatrix(matrix))
}
