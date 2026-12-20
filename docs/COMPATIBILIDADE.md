# Compatibilidade da versão 1.0.0

**Alvo** — UN32J4300 (2015) com Smart Hub Orsay e sincronização por IP habilitada. O widget usa uma área lógica de 1280 × 720 ajustada à janela. A resolução do painel é 1366 × 768. O plano nativo usa o sistema de coordenadas de 960 × 540 do Infolink, com ajuste de proporção quando o plugin informa as dimensões do vídeo.

**Estado** — código integrado e testado em software. Não houve acesso à televisão, ao SDK proprietário em execução nem a um Android com Termux. O conjunto de testes não certifica a instalação em um firmware específico, o desempenho em RAM real ou a decodificação física.

## Verificações executadas

| Ambiente | Resultado e alcance |
| --- | --- |
| Node, Acorn e Python | Passaram a análise ES5, a checagem de APIs e recursos locais, a leitura dos XMLs, as dimensões dos ícones, a estrutura e o CRC dos ZIPs e a comparação SHA-256. |
| Testes automatizados com objetos de teste | Passaram tradução de teclas, inicialização, armazenamento, paginação, busca, cancelamento, cache, favoritos, histórico, episódio seguinte e retomada. O contrato do plugin foi exercitado com callbacks de tempo, falha, reconexão, conclusão, proporção, troca de áudio, legenda, qualidade e limpeza de temporizadores. As respostas de Xtream foram locais. |
| HTTP local no Linux | O servidor de sincronização entregou o manifesto e o ZIP via GET e HEAD e recusou arquivos alheios. O instalador em Bash exportou a raiz HTTP e rejeitou um kit alterado. No Bridge, foram testados código da rota, lista de destinos, bloqueio de IP privado, encaminhamento Range e reescrita de HLS com respostas de origem controladas. |
| Chromium sem interface gráfica | A 1366 × 768, foram exercitados teclado virtual, importação, capas locais, busca, favoritos, reprodução, pausa, retomada, episódio seguinte e histórico após recarregar. Um adaptador de teste ligou os eventos do plugin a um vídeo H.264/AAC gerado localmente pelo FFmpeg. O adaptador não faz parte do widget. Também foi conferido o erro na ausência de Infolink. |
| Amostras dos dois endereços solicitados | As raízes retornaram 404. Os arquivos públicos de metadados indicados no [formato Saimo](https://github.com/SaimoTV/Saimo-Site/blob/ef21afec142cec439bc9e8905a90e95baf4760f2/src/landing/formato-saimo.md) responderam com 200. Em uma captura, o parser leu 398 canais com fonte aceita, 222 com programação, 29.998 filmes e 11.793 séries. Foram identificadas URLs de capa para 37.465 títulos após cruzar fichas e destaques. Nenhum stream dessas listas foi aberto. Os totais podem mudar. |
| Catálogos grandes no Chromium | Com as amostras anteriores, a tela inicial mostrou as fileiras de destaques. O teste navegou entre categorias, abriu detalhes e atualizou as fontes. Seis cartões DOM foram reutilizados. Essa contagem não mede consumo total de RAM ou estabilidade por horas. |

O conjunto automatizado reproduzível está em `tests/` e roda via `npm test`. A conferência visual, o teste com vídeo gerado e as consultas de metadados foram verificações adicionais durante a integração. As listas remotas e as credenciais de terceiros não são versionadas.

## Limitações conhecidas

- **Instalação.** A conta de desenvolvimento e o menu de sincronização variam por firmware e região. A porta 80 precisa ser acessível à TV. Se o Android bloquear a porta, o método alternativo exige uma raiz HTTP ou proxy na rede. A sincronização pode excluir outros widgets de usuário.
- **Compatibilidade de mídia.** O app entrega o stream ao decodificador da TV. Prefira H.264 com áudio AAC, em MP4 ou HLS com segmentos MPEG-TS. O codec, o nível, o contêiner, o servidor, o firmware e o perfil do HLS determinam se a reprodução funciona. Sem transcodificação, DRM, DASH, injeção de cabeçalhos, torrent ou contorno de restrições do provedor. HLS direto sem ENDLIST é tratado como ao vivo.
- **Controles.** A TV deve expor as operações de avanço, pausa, retomada e troca de faixas. O áudio e as legendas internas usam os tipos 1 e 5 do plugin quando disponíveis. O app lê SRT e WebVTT simples em UTF-8 até 1 MiB e 12 mil marcações. O controle de qualidade percorre as fontes explícitas ou variantes do manifesto mestre. Não altera a resolução de um arquivo único.
- **Rede.** São solicitados 4 MiB de buffer para canais e 8 MiB para vídeo sob demanda. Se o relógio de reprodução parar por mais de 25 s fora de pausa, o player tenta se recuperar. Há até duas novas tentativas com intervalos de 1,5 s e 3 s. Um erro definitivo encerra a sessão. TLS antigo, certificados e CORS podem exigir o [Bridge](BRIDGE.md), com o celular ligado. O Bridge não corrige codecs.
- **Acervo.** Até seis fontes, 50 mil entradas por lista e 55 mil títulos indexados no total. O limite é uma precaução de software e pode ser alto para alguns firmwares. A TV mantém o índice em RAM, com até 100 títulos por página de categoria. A busca percorre o índice em lotes. Arquivos de catálogo têm limite de 4 MiB por resposta, guias até 8 MiB, listas M3U via Bridge até 2 MiB. Atualizações podem manter temporariamente a versão anterior em memória. Use listas menores em caso de lentidão.
- **Metadados.** Capas, sinopses e faixas dependem do que a fonte fornece. Para acervos Saimo é necessário publicar também busca.txt. O guia mostra agora e a seguir, atualizado a cada 15 minutos, e depende do relógio da TV. Uma resposta parcial de Xtream pode omitir categorias. Não foram testadas contas comerciais, navegação por todos os arquivos do catálogo ou disponibilidade de cada URL.
- **Persistência.** Até 200 favoritos, histórico dos 60 títulos mais recentes e última posição por título ou série. O cache guarda uma seleção de até 500 títulos e aproximadamente 100 mil caracteres JSON por fonte, sujeita à cota do aparelho. O vídeo não é salvo. Na falta de rede, itens fora da seleção voltam com a próxima atualização. As URLs podem conter senhas em texto claro.

## Validação ainda necessária no aparelho

1. Confirmar os menus do [manual](INSTALACAO.md), salvar outros widgets e verificar o download dos dois arquivos no servidor.
2. Abrir, sair e reabrir o app. Conferir escala, margens, foco, teclado, teclas coloridas, volume e retorno ao Smart Hub.
3. Adicionar uma lista pequena autorizada, conferir imagens, guia, busca, favoritos e cache. Desligar o servidor de instalação e repetir o teste.
4. Reproduzir MP4 e HLS conhecidos, conferir som, proporção, sincronismo, pausa, saltos, legendas, faixas, retomada após reiniciar e episódio seguinte.
5. Interromper e restaurar a rede, testar fontes com TLS direto e com Bridge. Trocar de canal e voltar ao menu repetidamente durante uma sessão prolongada, observando travamentos e uso de memória.
