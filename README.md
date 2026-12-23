<div align="center">

# 🧊 Cubo mágico passo a passo

**Assistente que lê o seu cubo 3x3 pela câmera e guia a solução no navegador**

Leitura em tempo real, cubo em 3D e um movimento por vez, com a câmera conferindo cada giro.

### [▶️ Abrir o site](https://cavalerac.github.io/Cubo-Magico/)

![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-3D-000000?logo=threedotjs&logoColor=white)
![Imagens só no aparelho](https://img.shields.io/badge/imagens-s%C3%B3%20no%20aparelho-2ea44f)
![Interface em português](https://img.shields.io/badge/interface-portugu%C3%AAs-0b7285)

</div>

---

## 🚀 Começar

Abra [cavalerac.github.io/Cubo-Magico](https://cavalerac.github.io/Cubo-Magico/) no computador ou no celular, toque em **Ligar a câmera** e mostre as seis faces do cubo, em qualquer ordem. Não precisa instalar nada.

Para experimentar sem um cubo, vá em **Ajustes → Usar embaralhamento simulado**.

## ✨ O que faz

| | |
|---|---|
| 📷 **Leitura** | Encontra o cubo em qualquer parte da imagem e lê as faces em tempo real, sem fotos nem grade fixa |
| 🎨 **Cores** | Calibra as cores pela luz do ambiente, separa vermelho de laranja e desconta reflexos |
| ✅ **Revisão** | Mostra o cubo planificado, permite corrigir adesivos e avisa quando o cubo lido é impossível |
| 🧮 **Solução** | Método rápido, por camadas ou CFOP, calculado em segundo plano para não travar a tela |
| 🧭 **Guia** | Cubo em 3D com seta, instrução em português, como segurar e quanto falta |
| 🎓 **Lições** | Cada etapa abre com o objetivo e o porquê; o cubo destaca a peça a procurar e o lugar para onde ela vai |
| 🧠 **Prática** | Três níveis de ajuda: guiado, com dicas e de memória. A câmera confere a fórmula inteira, e o resumo mostra quais vale treinar |
| 👁️ **Conferência** | A câmera acompanha os giros, avança sozinha e refaz os passos quando um giro sai errado; se a tela e o cubo se separarem, relê as faces ali mesmo |
| 🔒 **Privacidade** | As imagens são lidas na memória do aparelho e nunca são gravadas nem enviadas; a versão compilada bloqueia conexões com outros endereços |

## 🧩 Métodos

Depois da leitura, o site pergunta o método e quanta ajuda você quer. Nada começa antes da escolha.

- **Só resolver:** cerca de 20 giros, com o algoritmo de duas fases de Kociemba. É um caminho de computador: serve para resolver, não para aprender.
- **Aprender do zero, por camadas:** cerca de 109 giros em 7 etapas explicadas. A cruz é montada direto na face branca; as outras etapas, com as fórmulas e as posições, são as do tutorial [Fórmulas Básicas](https://cubovelocidade.com.br/tutorial/formulas-metodo-basico-resolver-montar-cubo-magico-3x3x3/), do CuboVelocidade. Se parte do cubo já estiver montada a partir do branco, o guia continua da etapa em que ela está.
- **Ficar rápido, com CFOP:** cerca de 62 giros em 4 etapas: cruz direto embaixo, pares (F2L), face amarela (OLL) e última camada (PLL). Traz os 41 casos de F2L, 57 de OLL e 21 de PLL, com as fórmulas e a numeração do tutorial [Método Avançado](https://cubovelocidade.com.br/tutorial/cubo-magico-3x3x3-metodo-avancado-fridrich-cfop/), do CuboVelocidade. Também continua da etapa em que o cubo está.

## ⌨️ Atalhos

| Tecla | Ação |
|---|---|
| `→` | Avançar |
| `←` | Voltar |
| `↓` | Repetir a demonstração ou, na prática, ver uma dica |

## 💡 Dicas

- **No computador:** use a webcam de frente para você.
- **No celular:** apoie o aparelho em pé e use a câmera da frente, para ficar com as duas mãos livres. O botão no canto do vídeo troca para a traseira; no guia, ele fica nas opções.
- **Reflexos:** se um adesivo parecer branco na imagem, incline um pouco o cubo.
- **Giros escondidos:** a webcam não vê a face virada para você. Faça o giro e emende o próximo, ou toque em **Avançar**.

<details>
<summary><b>🛠️ Rodar no computador, testar e publicar</b></summary>

Com o Node 24 instalado, baixe o projeto, rode os comandos abaixo e abra http://localhost:5173:

```
npm install
npm run dev
```

| Comando | O que faz |
|---|---|
| `npm test` | Roda os testes, alguns com 1.000 cubos embaralhados |
| `npm run build` | Confere os tipos e gera o site em `dist` |
| `npm run preview` | Abre a versão compilada |

Acrescente `?debug` ao endereço para ver as cores lidas e a confiança de cada adesivo.

O arquivo `.github/workflows/publicar.yml` testa, compila e publica a cada envio para a branch `main`. No repositório do GitHub, em **Settings → Pages**, escolha **GitHub Actions** como origem.

</details>

<details>
<summary><b>📁 Estrutura do código</b></summary>

| Pasta | Conteúdo |
|---|---|
| `src/camera` | Acesso à câmera e captura dos quadros |
| `src/cube` | Estado do cubo, giros, embaralhamento e validação |
| `src/vision` | Detecção do cubo na imagem e reconhecimento das cores |
| `src/scan` | Junção das faces lidas em qualquer ordem |
| `src/solver` | Solução rápida, com o min2phase, por camadas e CFOP |
| `src/guide` | Planejamento e descrição dos passos, lições e prática |
| `src/track` | Comparação do cubo real com o passo esperado |
| `src/render3d` | Cubo 3D, seta e animações |
| `src/ui` | Telas e estilos |
| `tests` | Testes automáticos |

As licenças de terceiros estão em `public/licencas-de-terceiros.txt`.

</details>

> [!NOTE]
> A câmera só funciona em endereços HTTPS ou em `localhost`. Luz muito fraca ou um reflexo que cubra o adesivo inteiro podem atrapalhar a leitura: confira as cores na tela de revisão antes de começar.
