import { FACES, STICKERS, faceOfIndex } from '../cube/geometry'
import { LIMITS } from '../scan/reader'
import { LOW_CONFIDENCE } from '../vision/classify'
import type { Sample } from '../vision/sample'
import type { App } from './app'
import type { Viewfinder } from './viewfinder'
import { element, setText } from './dom'

const LIMIT_LABELS: Record<keyof typeof LIMITS, string> = {
  spread: 'Variação máxima no adesivo',
  change: 'Mudança máxima entre quadros',
  hold: 'Tempo de leitura (ms)',
  frames: 'Quadros mínimos',
}
const rounded = (n: number, digits = 0) => Number(n.toFixed(digits))

/** Números por trás da leitura, para calibrar com um cubo e uma iluminação reais. */
export class DebugPanel {
  private timer = 0
  private readonly panel = element('debug')
  private readonly live = element('debug-live')
  private readonly body = element('debug-stickers')

  constructor(private readonly app: App, private readonly viewfinder: Viewfinder) {
    for (const button of document.querySelectorAll('[data-debug]')) button.addEventListener('click', () => this.toggle())
    element('debug-copy').addEventListener('click', (e) => void this.copy(e.currentTarget as HTMLButtonElement))
    for (const key of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
      const label = document.createElement('label')
      const input = document.createElement('input')
      Object.assign(input, { type: 'number', step: key === 'hold' ? '50' : '1', min: '0', value: String(LIMITS[key]) })
      input.addEventListener('change', () => { if (Number.isFinite(input.valueAsNumber)) LIMITS[key] = input.valueAsNumber })
      label.append(LIMIT_LABELS[key], input)
      element('debug-limits').append(label)
    }
    if (new URLSearchParams(location.search).has('debug')) this.toggle()
  }

  private toggle() {
    this.panel.hidden = !this.panel.hidden
    clearInterval(this.timer)
    if (this.panel.hidden) return
    this.render()
    this.timer = window.setInterval(() => this.render(), 300)
    this.panel.scrollIntoView({ block: 'nearest' })
  }

  private report() {
    const { session } = this.app
    const { light } = session
    return {
      cameraDeFrente: this.app.cameraFacesUser,
      limites: { ...LIMITS },
      luzPorFace: light && Object.fromEntries(FACES.map((f) => [f, rounded(light[f], 3)])),
      cuboPossivel: session.possible,
      deteccao: this.viewfinder.live?.detection ?? null,
      adesivos: STICKERS.map(({ index: i }) => ({ i, s: session.sampleAt(i) })).map(({ i, s }) => s && {
        posicao: `${faceOfIndex(i)}${(i % 9) + 1}`,
        rgb: s.rgb.map((v) => rounded(v)),
        lab: s.lab.map((v) => rounded(v, 1)),
        variacao: rounded(s.spread, 1),
        brilho: rounded(s.glare, 2),
        cor: session.state[i],
        corrigido: session.isCorrected(i),
        confianca: rounded(session.confidenceAt(i) ?? 0, 2),
      }),
    }
  }

  private render() {
    const { live } = this.viewfinder
    const reading = live?.reading
    setText(this.live, !live ? 'Câmera desligada.'
      : !reading ? `Cubo não encontrado. ${rounded(live.milliseconds)} ms por quadro.`
        : [
            live.detection ? `Casas com cor de adesivo: ${live.detection.found} de 9. Tamanho da peça: ${rounded(Math.hypot(live.detection.lattice.right.x, live.detection.lattice.right.y))} px.` : 'Grade fixa.',
            `Maior variação: ${rounded(Math.max(...reading.samples.map((s) => s.spread)), 1)}. Brilho: ${rounded(Math.max(...reading.samples.map((s) => s.glare)) * 100)}%.`,
            `${rounded(live.milliseconds)} ms por quadro.`,
          ].join(' '))
    const { session } = this.app
    const names = session.colorNames
    const { state } = session
    const row = (name: string, s: Sample, color: string, confidence: number | null) => {
      const tr = document.createElement('tr')
      const swatch = document.createElement('td')
      const chip = document.createElement('i')
      chip.style.backgroundColor = `rgb(${s.rgb.join()})`
      swatch.append(chip)
      tr.append(swatch, ...[
        name, s.rgb.map((v) => rounded(v)).join(' '), s.lab.map((v) => rounded(v)).join(' '),
        rounded(s.spread, 1), `${rounded(s.glare * 100)}%`, color, confidence === null ? '' : `${rounded(confidence * 100)}%`,
      ].map((v) => {
        const td = document.createElement('td')
        td.textContent = String(v)
        return td
      }))
      tr.classList.toggle('low', confidence !== null && confidence < LOW_CONFIDENCE)
      return tr
    }
    this.body.replaceChildren(
      ...(reading?.samples.map((s, i) => row(`ao vivo ${i + 1}`, s, '', null)) ?? []),
      ...STICKERS.flatMap(({ index: i }) => {
        const s = session.sampleAt(i)
        return s ? [row(`${faceOfIndex(i)}${(i % 9) + 1}`, s, names[state[i] as keyof typeof names], session.confidenceAt(i))] : []
      }),
    )
  }

  private async copy(button: HTMLButtonElement) {
    const text = JSON.stringify(this.report())
    try {
      await navigator.clipboard.writeText(text)
      setText(button, 'Dados copiados')
    } catch {
      setText(button, 'Não foi possível copiar')
    }
    setTimeout(() => setText(button, 'Copiar dados'), 2000)
  }
}
