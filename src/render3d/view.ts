import { AmbientLight, DirectionalLight, PerspectiveCamera, Raycaster, Scene, Spherical, Vector2, Vector3, WebGLRenderer } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { Vec3 } from '../cube/geometry'
import { RIGHT_VIEW } from '../guide/focus'
import { easeInOut } from './easing'
import type { Object3D } from 'three'

const viewFrom = (direction: Vec3) => new Spherical().setFromVector3(new Vector3(...direction).normalize())
/** Raio da esfera que contém o cubo e as setas. */
const CONTENT_RADIUS = 2.85
const RESET_DURATION = 420
/** Mais lento que a volta: a pessoa precisa ver por que lado do cubo está passando. */
const LOOK_DURATION = 650

/** Desenha a cena só quando algo muda, para poupar bateria. */
export class CubeView {
  private readonly renderer = new WebGLRenderer({ antialias: true, alpha: true })
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(26, 1, 0.1, 100)
  private readonly controls: OrbitControls
  private frame = 0
  /** A visão escolhida para o passo atual. É para ela que o botão volta. */
  private home = viewFrom(RIGHT_VIEW)
  private reset: { from: Spherical; delta: number; start: number | null; duration: number } | null = null

  constructor(
    private readonly container: HTMLElement,
    objects: readonly Object3D[],
    private readonly tick: (now: number) => boolean,
    onViewChange: (isDefault: boolean) => void,
    private readonly onPick: (object: Object3D) => void,
  ) {
    const { domElement } = this.renderer
    container.append(domElement)
    // Luz neutra e quase uniforme: as cores precisam ser reconhecíveis em qualquer ângulo.
    const key = new DirectionalLight('#ffffff', 1.3)
    key.position.set(2, 4, 5)
    this.camera.add(key)
    this.scene.add(this.camera, new AmbientLight('#ffffff', 2.1), ...objects)
    this.camera.position.setFromSpherical(this.home)

    this.controls = new OrbitControls(this.camera, domElement)
    this.controls.enableZoom = false
    this.controls.enablePan = false
    this.controls.addEventListener('start', () => { this.reset = null })
    this.controls.addEventListener('change', () => {
      onViewChange(this.reset !== null || this.offset().distanceTo(new Vector3().setFromSpherical(this.home)) < 0.01)
      this.wake()
    })
    let pressed: { x: number; y: number } | null = null
    domElement.addEventListener('pointerdown', (e) => { pressed = { x: e.offsetX, y: e.offsetY } })
    domElement.addEventListener('pointerup', (e) => {
      // Um toque, e não um arraste para girar a visão.
      if (pressed && Math.hypot(e.offsetX - pressed.x, e.offsetY - pressed.y) < 6) this.pick(e.offsetX, e.offsetY)
      pressed = null
    })
    new ResizeObserver(() => this.resize()).observe(container)
    this.resize()
  }

  private pick(x: number, y: number) {
    const { clientWidth, clientHeight } = this.container
    const ray = new Raycaster()
    ray.setFromCamera(new Vector2((x / clientWidth) * 2 - 1, 1 - (y / clientHeight) * 2), this.camera)
    // O adesivo fica pouco acima do plástico: o primeiro objeto atingido basta.
    const hit = ray.intersectObjects(this.scene.children, true)[0]
    if (hit) this.onPick(hit.object)
  }

  wake() {
    if (this.frame === 0) this.frame = requestAnimationFrame(this.draw)
  }

  /** Dá a volta no cubo até olhá-lo dessa direção. */
  look(direction: Vec3, animated: boolean) {
    const next = viewFrom(direction)
    if (Math.abs(next.theta - this.home.theta) + Math.abs(next.phi - this.home.phi) < 0.01) return
    this.home = next
    this.resetView(animated, LOOK_DURATION)
  }

  resetView(animated: boolean, duration = RESET_DURATION) {
    const from = new Spherical().setFromVector3(this.offset())
    const turn = this.home.theta - from.theta
    this.reset = {
      from,
      delta: Math.atan2(Math.sin(turn), Math.cos(turn)),
      start: animated ? null : -Infinity,
      duration,
    }
    this.wake()
  }

  /** Suaviza a volta da demonstração à posição inicial. */
  dip() {
    this.renderer.domElement.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 240, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' })
  }

  private readonly draw = (now: number) => {
    this.frame = 0
    const playing = this.tick(now)
    const resetting = this.stepReset(now)
    this.renderer.render(this.scene, this.camera)
    if (playing || resetting) this.wake()
  }

  private stepReset(now: number): boolean {
    if (!this.reset) return false
    const { from, delta, duration } = this.reset
    this.reset.start ??= now
    const t = Math.min((now - this.reset.start) / duration, 1)
    const k = easeInOut(t)
    const view = new Spherical(1, from.phi + (this.home.phi - from.phi) * k, from.theta + delta * k)
    this.camera.position.setFromSpherical(view).multiplyScalar(this.distance())
    if (t === 1) this.reset = null
    this.controls.update()
    return this.reset !== null
  }

  private offset() {
    return this.camera.position.clone().normalize()
  }

  /** Distância em que o conteúdo cabe na menor dimensão da tela. */
  private distance() {
    const vertical = (this.camera.fov * Math.PI) / 360
    const horizontal = Math.atan(Math.tan(vertical) * this.camera.aspect)
    return CONTENT_RADIUS / Math.sin(Math.min(vertical, horizontal))
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.container
    if (width === 0 || height === 0) return
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.renderer.setSize(width, height)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.camera.position.copy(this.offset().multiplyScalar(this.distance()))
    this.controls.update()
    this.wake()
  }
}
