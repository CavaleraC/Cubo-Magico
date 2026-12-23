import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/**
 * Na versão publicada, o próprio navegador impede a página de falar com outros
 * endereços: nenhuma imagem da câmera poderia sair do aparelho.
 */
const POLICY = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  // O Vite embute as fontes pequenas no CSS.
  "font-src 'self' data:",
  "media-src 'self' blob: mediastream:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

const contentPolicy: Plugin = {
  name: 'politica-de-conteudo',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' },
  ],
}

export default defineConfig({
  // Caminhos relativos: o site funciona em usuario.github.io/qualquer-nome/.
  base: './',
  plugins: [contentPolicy],
  worker: { format: 'es' },
  // Alguns testes percorrem 1.000 cubos e demoram em máquinas lentas.
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30_000 },
})
