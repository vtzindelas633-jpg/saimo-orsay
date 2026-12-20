# Arquitetura do widget Orsay

## O que foi aproveitado

| Referência consultada | Decisão |
| --- | --- |
| [Saimo-Site, ef21afe](https://github.com/SaimoTV/Saimo-Site/tree/ef21afec142cec439bc9e8905a90e95baf4760f2/tv-native/src) · MIT | A versão de TV organiza telas, estado, controle e mídia em módulos separados. Mantivemos essa divisão e a unidade de progresso de `core/Storage.ts` em segundos. `core/Platform.ts` e `player/PlayerFactory.ts` usam recursos de outras plataformas. O widget carrega JavaScript ES5 diretamente. |
| [orsay-revival, 2d34c25](https://github.com/bszabi05/orsay-revival/tree/2d34c251ac2c4a69f7cd6b302c6e42732b7bce4f) · GPLv3 | O cliente IPTV mostra os caminhos de carregamento do SDK e o fluxo de inicialização. As [limitações documentadas](https://github.com/bszabi05/orsay-revival/blob/2d34c251ac2c4a69f7cd6b302c6e42732b7bce4f/docs/LIMITATIONS.md) motivam evitar MSE, WebAssembly e vídeo em buffers JS. |
| [Jellyfin Orsay, f552c64](https://github.com/oherau/jellyfin-samsung-orsay-os/tree/f552c64502c4b39753ace72ae83e814379bb2d6f) · GPLv2 | Consultamos o ZIP 2.2.6 para conferir o objeto PLAYER, o armazenamento `FileSystem` e o ciclo do widget. Em `app/javascript/Main.js`, o Jellyfin trata modelos contendo J43 na posição esperada como série F para fins de transcodificação. Esse ajuste de outro cliente não comprova os codecs nem o firmware da UN32J4300. |

As duas implementações GPL serviram para consulta das interfaces do sistema. O núcleo deste port foi escrito para o widget Saimo.

## Ciclo e limites

- `app/index.html` importa Widget, TVKeyValue e Plugin de `$MANAGER_WIDGET/Common/API`. O firmware fornece esses arquivos. O ponto de entrada é `Saimo.start()`. O controlador em `main.js` coordena `core.js`, `catalog.js`, `ui.js` e `player.js`.
- O núcleo foca a âncora ao iniciar e ao reaparecer. Envia `sendReadyEvent`, traduz os códigos de `TVKeyValue` e deixa volume e mute para o sistema. No navegador de desenvolvimento, usa as setas, Enter, Esc/Backspace e F1 a F4. A tecla 13 de um teclado de PC pode corresponder a outra ação no controle. As duas tabelas são independentes.
- Preferências locais usam JSON em `localStorage`. Sem esse suporte, o núcleo tenta arquivos comuns na pasta do widget com `FileSystem`. Uma falha de escrita é sinalizada ao chamador. Os dados persistidos na TV podem incluir URLs e credenciais em texto claro. Use apenas fontes confiáveis.
- `core.get` usa XMLHttpRequest assíncrono com cancelamento. Os padrões de 15 segundos e 4 MiB podem ser ajustados pelo chamador. O código verifica cabeçalhos, progresso quando disponível e tamanho do texto recebido. Em firmwares sem eventos de progresso, o WebKit pode alocar o corpo todo antes da checagem final. Prefira catálogos menores.
- `core.media` aplica o [Bridge opcional](BRIDGE.md) às URLs HTTP(S) uma única vez. O fluxo de vídeo fica a cargo do plugin nativo. `Saimo.destroy()` aciona a limpeza no descarregamento, inclusive remoção dos registros de teclas, cancelamento das consultas pendentes e restauração do protetor de tela.

Execute `node tests/core.js` na raiz para verificar o núcleo em ambiente simulado. Confirme em uma TV se o Smart Hub carrega o SDK, devolve as teclas esperadas, mantém preferências após reinicialização e libera o controle ao sair.
