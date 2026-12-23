import { FACES, faceOfIndex, type Face } from '../cube/geometry'
import { DEFAULT_COLOR_NAMES, FACE_NAMES, validate, type Validation } from '../cube/validate'
import { STICKER_COLORS } from '../render3d/model'
import { viewState } from '../scan/orientation'
import { LOW_CONFIDENCE } from '../vision/classify'
import type { App } from './app'
import { capitalize, element, setText } from './dom'

/** Canto superior esquerdo de cada face no cubo planificado (coluna, linha). */
const NET: Record<Face, readonly [number, number]> = { U: [4, 1], L: [1, 4], F: [4, 4], R: [7, 4], B: [10, 4], D: [4, 7] }

export class ReviewScreen {
  private selected: number | null = null
  private readonly cells: HTMLButtonElement[]
  private readonly colorButtons: Record<string, HTMLButtonElement> = {}
  private readonly title = element('review-title')
  private readonly message = element('review-message')
  private readonly rescanSuggested = element<HTMLButtonElement>('review-suggested')
  private readonly editor = element('editor')
  private readonly editorLabel = element('editor-label')
  private readonly rescanFace = element<HTMLButtonElement>('editor-rescan')
  private readonly solve = element<HTMLButtonElement>('review-solve')

  constructor(
    private readonly app: App,
    private readonly onRescan: (face: Face) => void,
    private readonly onSolve: () => void,
    onRestart: () => void,
  ) {
    this.cells = Array.from({ length: 54 }, (_, i) => {
      const cell = document.createElement('button')
      const [column, row] = NET[faceOfIndex(i)]
      cell.style.gridArea = `${row + Math.floor((i % 9) / 3)} / ${column + (i % 3)}`
      cell.addEventListener('click', () => this.select(i))
      return cell
    })
    // A ordem no documento segue as faces, para navegar pelo teclado.
    element('net').append(...this.cells)
    for (const color of FACES) {
      const button = document.createElement('button')
      button.style.setProperty('--sticker', STICKER_COLORS[color]!)
      button.setAttribute('aria-label', capitalize(DEFAULT_COLOR_NAMES[color]))
      button.addEventListener('click', () => this.paint(color))
      this.colorButtons[color] = button
      element('palette').append(button)
    }
    this.rescanFace.addEventListener('click', () => this.rescan(faceOfIndex(this.selected!)))
    this.solve.addEventListener('click', () => this.onSolve())
    element('review-restart').addEventListener('click', onRestart)
  }

  open() {
    this.selected = null
    this.app.show('review')
    this.render()
  }

  private get holding() {
    return this.app.session.userHolding(this.app.cameraFacesUser)
  }

  /** Toque em um adesivo do modelo 3D. */
  pick(position: number) {
    this.select(this.holding[position]!)
  }

  private select(sticker: number) {
    this.selected = this.selected === sticker ? null : sticker
    this.render()
  }

  private paint(color: Face) {
    if (this.selected === null) return
    this.app.session.correct(this.selected, color)
    this.render()
  }

  private rescan(face: Face) {
    this.onRescan(face)
  }

  private render() {
    const { session, player } = this.app
    const { state, colorNames } = session
    const result = validate(state, colorNames)
    const doubtful = (i: number) => !session.isCorrected(i) && (session.confidenceAt(i) ?? 1) < LOW_CONFIDENCE
    const wrong = new Set(result.valid ? [] : [
      ...result.problems.flatMap((p) => p.stickers),
      ...result.suggestions.flatMap((s) => (s.kind === 'conferir-adesivos' ? s.stickers : [])),
    ])

    player.load(viewState(state, this.holding))
    this.cells.forEach((cell, i) => {
      const face = faceOfIndex(i)
      const color = state[i] as Face
      cell.style.setProperty('--sticker', STICKER_COLORS[color]!)
      cell.classList.toggle('center', i % 9 === 4)
      cell.classList.toggle('wrong', wrong.has(i))
      cell.classList.toggle('doubtful', doubtful(i))
      cell.setAttribute('aria-pressed', String(i === this.selected))
      cell.setAttribute('aria-label',
        `Face ${FACE_NAMES[face]}, linha ${Math.floor((i % 9) / 3) + 1}, coluna ${(i % 3) + 1}: ${colorNames[color]}${doubtful(i) ? ', leitura duvidosa' : ''}`)
    })
    this.describe(result, this.cells.filter((_, i) => doubtful(i)).length)
    this.renderEditor(state, colorNames)
    this.solve.disabled = !result.valid
  }

  private describe(result: Validation, doubtful: number) {
    const face = !result.valid && result.suggestions.flatMap((s) => (s.kind === 'face-girada' ? s.faces : []))[0]
    this.rescanSuggested.hidden = !face
    if (face) {
      setText(this.rescanSuggested, `Reescanear a face ${FACE_NAMES[face]}`)
      this.rescanSuggested.onclick = () => this.rescan(face)
    }
    if (result.valid) {
      setText(this.title, 'Cubo lido')
      setText(this.message, doubtful > 0
        ? `O cubo é possível, mas ${doubtful === 1 ? 'um adesivo marcado com um ponto teve' : `${doubtful} adesivos marcados com um ponto tiveram`} leitura duvidosa. Compare com o seu cubo.`
        : 'Compare com o seu cubo. Se algum adesivo estiver diferente, toque nele e escolha a cor.')
      return
    }
    setText(this.title, 'Algo não confere')
    const problems = result.problems.slice(0, 2).map((p) => p.message)
    setText(this.message, [...problems, ...result.suggestions.map((s) => s.message)].join('\n'))
  }

  private renderEditor(state: string, names: Record<Face, string>) {
    const sticker = this.selected
    this.editor.classList.toggle('empty', sticker === null)
    const isCenter = sticker !== null && sticker % 9 === 4
    for (const button of Object.values(this.colorButtons)) button.disabled = sticker === null || isCenter
    this.rescanFace.disabled = sticker === null
    if (sticker === null) {
      setText(this.editorLabel, 'Toque em um adesivo, aqui ou no cubo 3D.')
      setText(this.rescanFace, 'Reescanear a face')
      return
    }
    const color = state[sticker] as Face
    for (const [c, button] of Object.entries(this.colorButtons)) button.setAttribute('aria-pressed', String(c === color))
    setText(this.rescanFace, `Reescanear a face ${FACE_NAMES[faceOfIndex(sticker)]}`)
    setText(this.editorLabel, isCenter
      ? `Centro ${names[color]}. Ele é a referência da cor e só muda reescaneando.`
      : `Lido como ${names[color]}. Escolha a cor certa:`)
  }
}
