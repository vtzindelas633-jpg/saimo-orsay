# Saimo Orsay Edition v1.1.0

Port independente do Saimo TV para o Smart Hub **Samsung Orsay**, com alvo na UN32J4300 de 2015. Interface em português, controle remoto e reprodução pelo plugin nativo Infolink. O widget funciona sem servidor auxiliar quando a TV consegue acessar as fontes e decodificar a mídia.

**A validação física na UN32J4300 está pendente.** Veja o [relatório de compatibilidade](docs/COMPATIBILIDADE.md) antes de instalar. A sincronização do Smart Hub pode remover outros aplicativos de desenvolvedor.

Versão 1.1.0 em desenvolvimento — consulte os artefatos de CI · [Instalação por celular](docs/INSTALACAO.md) · [Bridge opcional](docs/BRIDGE.md) · [Arquitetura](docs/ARQUITETURA.md) · [Mudanças](CHANGELOG.md)

## Instalação pelo celular

Baixe **Saimo-Termux-v1.1.0.zip** e **SHA256SUMS**. O kit contém o widget, o instalador e o servidor de sincronização. Siga o [manual](docs/INSTALACAO.md) para verificar a integridade, extrair o kit, executar `bash instalar.sh` e informar o IP no Smart Hub. A TV busca `/widgetlist.xml` por HTTP na porta 80. Quando o Android não permite essa porta, o manual explica as alternativas com servidor local ou proxy reverso.

O ZIP interno **Saimo-Orsay-v1.1.0.zip** é o widget. O manifesto avulso contém um IP de exemplo. O instalador gera o manifesto real com o IP da rede e o tamanho exato do ZIP. Não há etapa de root, modificação de firmware ou instalação de pacote Tizen.

## Primeira utilização

Em **Adicionar lista**, digite o endereço de uma fonte que você tem direito de usar. Nenhum vídeo, credencial ou lista é distribuído com o app. A disponibilidade de metadados públicos não concede autorização para reproduzir os vídeos.

| Origem | Como configurar |
| --- | --- |
| Canais no formato Saimo | Informe a base `https://canais-saimo.pages.dev/` se autorizada, ou a URL de `catalogo.txt` de sua lista. Há fallback para `canais.txt`. |
| Filmes e séries no formato Saimo | Informe a base `https://filmes-saimo.pages.dev/` se autorizada, ou a URL de `indice.txt`. Este port usa `busca.txt` para montar o acervo, `fichas.txt` e `destaques.txt` para enriquecimento e busca os arquivos de cada letra ao abrir um vídeo ou série. |
| M3U e M3U8 | Use uma URL HTTP(S) com entradas EXTINF em UTF-8. Categorias vêm de group-title ou EXTGRP. Episódios com S01E02, T01E02 ou 1x02 no nome são agrupados. Aceita também manifesto HLS direto ou URL de arquivo MP4. |
| Xtream Codes | Em **Ajustes → Entrar com Xtream Codes**, informe servidor, usuário e senha. Também aceita o link get.php ou player_api.php com as credenciais. Tenta a API e usa a lista M3U como alternativa quando a API não fornece conteúdo. |
| Guia | Em **Ajustes → Guia de programação**, defina uma URL XMLTV sem compactação ou do guia JSON do Saimo. Para a base de canais acima, o guia leve é automático na ausência de URL personalizada. Mostra o programa atual e o próximo. |

Use listas confiáveis. Configurações, URLs e credenciais ficam no armazenamento da TV em texto claro. Remova as fontes em **Ajustes** antes de transferir o aparelho. A lista selecionada, o cache dela e as respectivas referências no histórico e nos favoritos são removidos juntos. O [Bridge](docs/BRIDGE.md) é optativo e usa HTTP na rede local. Desativado, permite desligar o celular após a instalação.

## Controle remoto

| Tecla | Ação |
| --- | --- |
| Setas e OK | Percorrer cartões, abrir detalhes e executar a opção selecionada. Esquerda no primeiro item abre o menu. |
| RETURN / EXIT | Voltar ou parar o vídeo / sair do aplicativo. |
| A, B, C, D | Alternar favorito, buscar, atualizar catálogos e abrir ajustes. No teclado, A apaga e B confirma. |
| 0 | Abrir categorias ou temporadas se houver várias fileiras. |
| INFO | Ler a sinopse quando fornecida. |
| Avançar e retroceder | Pular página de cartões ou dez fileiras no seletor. Em vídeo sob demanda, avançar 30 s ou recuar 10 s. |
| PLAY, PAUSE, STOP | Iniciar ou retomar, pausar e encerrar, conforme suporte da fonte. |
| OK durante o vídeo | Exibir os controles. Use as setas e OK para escolher áudio, legenda, URL externa, qualidade ou fonte, e próximo episódio. |

## Desenvolvimento e release

O widget contém apenas HTML, CSS, JavaScript ES5 e imagens locais. No computador de desenvolvimento use Node.js 22 ou superior, Python 3.12, Bash e coreutils. O único pacote npm de desenvolvimento é o analisador Acorn.

```sh
npm ci --ignore-scripts
npm test
npm run build
(cd dist && sha256sum -c SHA256SUMS)
```

Os testes locais usam sockets de loopback. A saída fica em `dist/`. A [pipeline](.github/workflows/release.yml) valida a branch principal e pull requests. A tag `v1.1.0` aciona validação, build, SHA-256 e publicação dos arquivos no GitHub Releases. O ZIP inclui `config.xml`, `widget.info` e `index.html` na raiz.

## Créditos

Licença [MIT](LICENSE). Do [Saimo-Site](https://github.com/SaimoTV/Saimo-Site) foram aproveitados a identidade visual, o ícone, o fundo, a organização do teclado e as regras de catálogo. O aviso original acompanha o widget. O [Orsay Revival](https://github.com/bszabi05/orsay-revival) e o [Jellyfin para Orsay](https://github.com/oherau/jellyfin-samsung-orsay-os) serviram de referência técnica. Consulte [arquitetura e licenças](docs/ARQUITETURA.md). Este port não é uma distribuição oficial desses projetos nem da Samsung.

## Neo: filtros e testes

Nas telas Filmes e Séries, pressione `1` para combinar gênero, ano/década, favoritos ou histórico e escolher ordenação. O Bridge oferece `--diagnostic` para identificar falhas sem imprimir URLs completas. Use apenas fontes autorizadas. Um resultado positivo em CI não garante reprodução ou desempenho no hardware físico.
