# YouTab

Cole um link do YouTube ou abra um vídeo de guitarra e receba a tablatura, sincronizada com ele. Roda inteiro no navegador: sem conta, sem créditos, sem enviar o vídeo.

## Como funciona

1. **Notas.** O [Basic Pitch](https://github.com/spotify/basic-pitch-ts) ouve o áudio. `src/core/clean.js` tira oitavas fantasmas e emenda notas sustentadas que o modelo corta.
2. **Técnicas.** `src/core/techniques.js` segue a altura entre uma nota e outra e separa bend, slide, hammer-on, pull-off e vibrato. Só funciona em linha melódica, não dentro de acorde.
3. **Casas.** A mesma nota existe em vários lugares do braço. `src/core/fingering.js` procura o caminho mais tocável pela música inteira e marca com `?` onde havia outra opção quase tão boa.
4. **Mão.** Você marca quatro pontos no braço e o MediaPipe Hands procura os dedos em cada ataque. `src/core/neck.js` converte os pontos da imagem em casas, e o app corrige sozinho marcas um pouco deslocadas.

Dá para trocar a casa de qualquer nota, comparar as duas versões, repetir frases, reduzir a velocidade, ouvir só a tab e exportar em texto, MIDI ou projeto.

## Links do YouTube

O app toca o trecho no player oficial e grava a própria aba, com som e imagem (`src/youtube.js`). Nada é baixado do YouTube, e a gravação fica na memória do navegador.

- No computador, precisa do Chrome ou do Edge.
- No celular nenhum navegador permite essa captura. O app ensina a gravar a tela com o som do aparelho e abrir o arquivo.
- Leva o tempo do trecho, e a aba tem que ficar na frente.
- Se o dono não deixa o vídeo tocar fora do YouTube, o app grava outra aba.
- Para reabrir um projeto depois, exporte também o vídeo capturado.

Use com vídeos que você pode gravar; os termos do YouTube restringem cópias.

## Vídeo com banda

O app não separa instrumentos, mas aceita a guitarra já separada em outro lugar:

1. Em "Tem banda por cima?", clique em "Baixar o som".
2. Separe a guitarra no Moises, no Demucs ou em outro separador e baixe só essa faixa.
3. Clique em "Usar guitarra separada". O app acha o encaixe com o vídeo (`src/core/align.js`), mesmo que a faixa seja da música inteira, e transcreve de novo.

## Rodar

Precisa do Node 22.

```sh
npm ci
npm run build
npm start      # http://localhost:4173
npm test
```

## Publicar

O site pronto fica em `docs/`. No GitHub: Settings → Pages → Deploy from a branch → `main` e `/docs`. Em outro serviço de site estático, envie a pasta `docs`.

## Como aba do Treino de guitarra

`npm run build:lume` gera `lume/youtab/`, a pasta que vai dentro do site [lumeguitar.pages.dev](https://lumeguitar.pages.dev). O visual (cores, fontes, abas) é o mesmo nos dois lugares.

## O que esperar

| Teste | Notas certas | Notas a mais | Casa certa só pelo som |
| --- | --- | --- | --- |
| Solo com bends, slides, ligados e vibrato | 23 de 23 | 0 | 18 de 23 |
| Acordes abertos, power chords e arpejo | 38 de 38 | 0 | 29 de 38 |

Esses dois áudios foram montados com amostras de guitarra gravada e têm gabarito. **Gravação real erra mais.** O filtro foi ajustado nesses mesmos áudios, e ainda não há medição com performances de verdade. Com posições de mão simuladas, as casas chegam a pelo menos 22 de 23 no solo. A leitura da mão foi conferida em uma foto real, não em um vídeo em movimento.

## Limites

- Uma guitarra só. Banda por cima vira nota errada: separe a guitarra antes (veja abaixo).
- O player do YouTube foi conferido no site real; a gravação do trecho, só com um player simulado.
- Trechos de até 5 minutos.
- Distorção pesada em acordes, muito eco e câmera que se mexe pioram o resultado. Se a câmera se mexe, marque o braço em mais de um momento.

## Licença

Código sob [MIT](LICENSE). Modelos, sons e fontes têm licenças próprias, listadas em [creditos.txt](public/creditos.txt).
