# Casa a Casa

Abra um vídeo de guitarra e receba a tablatura, sincronizada com ele. Roda inteiro no navegador: sem conta, sem créditos, sem enviar o arquivo.

## Como funciona

1. **Notas.** O [Basic Pitch](https://github.com/spotify/basic-pitch-ts) ouve o áudio. `src/core/clean.js` tira oitavas fantasmas e emenda notas sustentadas que o modelo corta.
2. **Técnicas.** `src/core/techniques.js` segue a altura entre uma nota e outra e separa bend, slide, hammer-on, pull-off e vibrato. Só funciona em linha melódica, não dentro de acorde.
3. **Casas.** A mesma nota existe em vários lugares do braço. `src/core/fingering.js` procura o caminho mais tocável pela música inteira e marca com `?` onde havia outra opção quase tão boa.
4. **Mão.** Você marca quatro pontos no braço e o MediaPipe Hands procura os dedos em cada ataque. `src/core/neck.js` converte os pontos da imagem em casas, e o app corrige sozinho marcas um pouco deslocadas.

Dá para trocar a casa de qualquer nota, comparar as duas versões, repetir frases, reduzir a velocidade, ouvir só a tab e exportar em texto, MIDI ou projeto.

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

## O que esperar

| Teste | Notas certas | Notas a mais | Casa certa só pelo som |
| --- | --- | --- | --- |
| Solo com bends, slides, ligados e vibrato | 23 de 23 | 0 | 18 de 23 |
| Acordes abertos, power chords e arpejo | 38 de 38 | 0 | 29 de 38 |

Esses dois áudios foram montados com amostras de guitarra gravada e têm gabarito. **Gravação real erra mais.** O filtro foi ajustado nesses mesmos áudios, e ainda não há medição com performances de verdade. Com posições de mão simuladas, as casas chegam a pelo menos 22 de 23 no solo. A leitura da mão foi conferida em uma foto real, não em um vídeo em movimento.

## Limites

- Uma guitarra só. Banda por cima vira nota errada, porque não há separação de instrumentos.
- Não abre link do YouTube: use um arquivo seu.
- Trechos de até 5 minutos.
- Distorção pesada em acordes, muito eco e câmera que se mexe pioram o resultado. Se a câmera se mexe, marque o braço em mais de um momento.

## Licença

Código sob [MIT](LICENSE). Modelos, sons e fontes têm licenças próprias, listadas em [creditos.txt](public/creditos.txt).
