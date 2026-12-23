// Os tipos publicados no pacote têm sintaxe inválida; declaramos só o que usamos.
declare const min2phase: {
  solve(facelets: string): string
  initFull(): void
  randomCube(): string
}
export default min2phase
