import '@fontsource-variable/anybody/wdth.css'
import '@fontsource-variable/hanken-grotesk'
import './ui/styles.css'
import { Group } from 'three'
import { applyMoves } from './cube/moves'
import { randomMoves } from './cube/scramble'
import { SOLVED, UNKNOWN } from './cube/state'
import { DEFAULT_COLOR_NAMES } from './cube/validate'
import { LEFT_VIEW } from './guide/focus'
import { METHODS } from './guide/lesson'
import { isRotation } from './guide/plan'
import { HELPS } from './guide/practice'
import { TurnArrow } from './render3d/arrow'
import { CubeModel } from './render3d/model'
import { Player } from './render3d/player'
import { CubeView } from './render3d/view'
import { viewState } from './scan/orientation'
import { ScanSession } from './scan/session'
import { SolverClient } from './solver/client'
import type { App, ScreenName } from './ui/app'
import { keepAwake } from './ui/awake'
import { DebugPanel } from './ui/debug'
import { element } from './ui/dom'
import { GuideScreen } from './ui/guide'
import { showBasics } from './ui/basics'
import { ReviewScreen } from './ui/review'
import { ScanScreen } from './ui/scan'
import { askHow } from './ui/start'
import { Viewfinder } from './ui/viewfinder'

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const model = new CubeModel(UNKNOWN.repeat(54))
const arrow = new TurnArrow()
// Espelhar o conjunto inverte a imagem, e não o estado do cubo.
const scene = new Group().add(model.root, arrow.root)
const resetView = element<HTMLButtonElement>('reset-view')
let view: CubeView | null = null
let guide: GuideScreen | null = null
let fromLeft = false

const player = new Player(model, {
  onStep: () => { if (app.screen === 'guide') guide?.render() },
  // Com a webcam, a seta de virar o cubo fica no vídeo: a do modelo apontaria para o lado oposto.
  onArrow: (move) => arrow.show(move && isRotation(move) && guide?.mirrored ? null : move, fromLeft),
  waiting: () => app.screen === 'guide' && guide?.quiet === true,
  onRewind: () => view?.dip(),
  onWake: () => view?.wake(),
  reducedMotion: () => reducedMotion.matches,
})

const app: App = {
  model,
  player,
  solver: new SolverClient(),
  session: new ScanSession(),
  method: 'camadas',
  help: 'guiado',
  cameraFacesUser: true,
  screen: 'scan',
  setMirrored(mirrored) {
    scene.scale.x = mirrored ? -1 : 1
    view?.wake()
  },
  look(direction) {
    fromLeft = direction === LEFT_VIEW
    view?.look(direction, !reducedMotion.matches)
  },
  show(screen: ScreenName) {
    const moved = this.screen !== screen && document.activeElement?.closest('[data-panel]') != null
    this.screen = screen
    document.body.dataset.screen = screen
    keepAwake(screen !== 'review')
    scrollTo(0, 0)
    for (const panel of document.querySelectorAll<HTMLElement>('[data-panel]')) panel.hidden = !panel.dataset.panel!.split(' ').includes(screen)
    // O botão usado sumiu com a tela anterior: o foco segue para o título da nova.
    if (moved) document.querySelector<HTMLElement>('.panel:not([hidden]) h1')?.focus({ preventScroll: true })
  },
}

try {
  view = new CubeView(
    element('cube'), [scene],
    (now) => player.tick(now),
    (isDefault) => { resetView.disabled = isDefault },
    (object) => {
      const position = app.screen === 'review' ? model.positionOf(object) : null
      if (position !== null) review.pick(position)
    },
  )
} catch {
  element('cube').innerHTML =
    '<p class="no-3d">Não foi possível abrir o cubo em 3D. Ative a aceleração de hardware nas configurações do navegador e recarregue a página.</p>'
}

/** Uma escolha que aparece em mais de uma tela, sempre igual, e fica guardada no aparelho. */
function remember<T extends string>(name: string, attribute: string, values: readonly T[], initial: T, choose: (value: T) => void, changed: () => void) {
  const fields = [...document.querySelectorAll<HTMLSelectElement | HTMLInputElement>(`[${attribute}]`)]
  const set = (value: T) => {
    choose(value)
    for (const field of fields) {
      if (field instanceof HTMLInputElement) field.checked = field.value === value
      else field.value = value
    }
  }
  let saved: string | null = null
  try { saved = localStorage.getItem(name) } catch { /* Armazenamento bloqueado: vale só para esta visita. */ }
  set(values.find((value) => value === saved) ?? initial)
  for (const field of fields) field.addEventListener('change', () => {
    set(field.value as T)
    try { localStorage.setItem(name, field.value) } catch { /* Idem. */ }
    changed()
  })
}
remember('metodo', 'data-method', METHODS, app.method, (method) => { app.method = method }, () => { if (app.screen === 'guide') guide!.changeMethod() })
remember('ajuda', 'data-help', HELPS, app.help, (help) => { app.help = help }, () => { if (app.screen === 'guide') guide!.changeHelp() })

const viewfinder = new Viewfinder(app)
guide = new GuideScreen(app, viewfinder)
const review = new ReviewScreen(app, (face) => scan.open(face), () => askHow(startGuide), restart)
const scan = new ScanScreen(app, viewfinder, () => review.open(), restart)
new DebugPanel(app, viewfinder)

function startGuide() {
  const holding = app.session.userHolding(app.cameraFacesUser)
  guide!.open(viewState(app.session.state, holding), app.session.colorNames, app.session.references)
}

function restart() {
  guide!.close()
  app.session = new ScanSession()
  scan.open()
}

function simulate() {
  const open = () => {
    guide!.close()
    scan.close()
    guide!.open(applyMoves(SOLVED, randomMoves()), DEFAULT_COLOR_NAMES, null)
  }
  // Num novo embaralhamento, continua como a pessoa já escolheu.
  if (app.screen === 'guide') return open()
  // A leitura espera a resposta: um cubo completo não pode trocar a tela por baixo da pergunta.
  viewfinder.client = null
  askHow(open, () => scan.open())
}

resetView.addEventListener('click', () => view?.resetView(!reducedMotion.matches))
for (const button of document.querySelectorAll('[data-simulate]')) button.addEventListener('click', simulate)
element('guide-scan').addEventListener('click', restart)

for (const button of document.querySelectorAll('[data-basics]')) button.addEventListener('click', showBasics)

const fullscreen = element<HTMLButtonElement>('fullscreen')
fullscreen.hidden = !document.fullscreenEnabled
fullscreen.addEventListener('click', () =>
  void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()))
document.addEventListener('fullscreenchange', () => {
  element('fullscreen-label').textContent = document.fullscreenElement ? 'Sair da tela cheia' : 'Tela cheia'
})

scan.open()

// Permite conferir a tela contra a lógica pelo console, só no desenvolvimento.
if (import.meta.env.DEV) Object.assign(window, { cubo: { app, player, model } })
