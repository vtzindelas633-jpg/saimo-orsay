# Histórico de versões

## 1.1.0 — desenvolvimento (não validado na TV)

- Filtros por gênero, ano/década, favoritos, histórico e ordenação; processamento em lotes.
- Visual Neo com CSS leve.
- Metadados parciais sinalizados e diagnóstico opcional do Bridge.
- Correções de transporte HTTP, CORS de erros, MIME de imagens, rotas HLS e importação de JSON de canais; filtros de qualidade explicitamente incompatível.
- Teste local de reprodução MP4 próprio, independente de serviços externos.
- A reprodução, a importação das fontes reais e as capas ainda exigem validação física com conteúdo autorizado.

## 1.0.0

Primeira versão do port independente para Smart Hub Orsay.

- Interface de TV em português com carrosséis, títulos em destaque, busca sem acentos, detalhes, temporadas, favoritos e retomada.
- Leitura de catálogos Saimo, IPTV M3U, HLS, MP4 e Xtream Codes, com guia XMLTV ou JSON.
- Saimo Legacy Player via Infolink, seleção de fontes e faixas, legendas externas, reconexão e reprodução consecutiva de episódios.
- Carregamento em lotes, cache local limitado, paginação, redução de imagens e cancelamento de operações.
- Servidor de sincronização, instalador Termux, Saimo Legacy Bridge opcional e pipeline GitHub Actions.

O [relatório de compatibilidade](docs/COMPATIBILIDADE.md) descreve o alcance dos testes e as limitações desta versão.
