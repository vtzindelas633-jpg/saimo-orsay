# Saimo Legacy Bridge

Primeiro teste sem Bridge. O widget usa a rede e o player da TV diretamente. O Bridge é um retransmissor Python 3 opcional para fontes públicas autorizadas quando a TV falha em HTTPS, TLS ou CORS. O celular precisa ficar na mesma rede e com o processo ativo **durante todo o uso do Bridge**.

## No Termux

1. Extraia o kit e entre na pasta conforme [o manual](INSTALACAO.md). Se necessário, rode `pkg install python`.
2. Consulte o IPv4 da **TV** no menu Rede. Substitua os argumentos abaixo pelo endereço dela e pelos hosts confiáveis da sua lista, vídeos, CDN, logos e guia. Informe cada host sem esquema nem caminho. Inclua a porta somente quando explícita na URL. O exemplo habilita apenas a consulta aos dois servidores de metadados indicados pelo usuário.

   ```sh
   python3 bridge.py --tv 192.168.1.32 --allow canais-saimo.pages.dev filmes-saimo.pages.dev
   ```

3. Em Ajustes, digite o endereço completo mostrado no Termux, incluindo a porta e o código após a barra. Confira a atualização da lista. Para voltar ao acesso direto, salve esse campo vazio e encerre o servidor com Ctrl+C.
4. Para escolher a interface use `--ip` com o IPv4 do celular. A porta padrão é 8765, alterável por `--port`. Cada partida gera outro código. Para mantê-lo, informe `--token` com um segredo aleatório de 12 a 128 letras, dígitos, hífen ou sublinhado. Cuidado com o histórico do shell.

## Segurança e limites

- Ao ativá-lo, **todas as fontes** passam pelo telefone, inclusive capas, legendas e eventuais credenciais nas URLs. Entre a TV e o telefone o tráfego é HTTP em claro. Use uma rede privada confiável, sem encaminhar portas à internet. O código e o IP limitam o acesso, sem cifrar o tráfego.
- O Bridge só consulta hosts públicos explicitamente permitidos, inclusive após redirecionamentos. Não use curingas. Um HTTP 502 pode significar host ausente, certificado inválido, origem fora do ar ou formato incompatível. Para um servidor local, desative o Bridge e use o acesso direto.
- Até oito transferências simultâneas. Os vídeos passam por blocos e aceitam Range simples quando suportado pela origem. Listas iniciadas por #EXTM3U têm limite de 2 MiB neste modo. O Bridge resolve referências relativas em HLS, sem retirar proteções. Não há transcodificação, quebra de DRM, cabeçalhos personalizados, cookies ou remux. Use fontes compatíveis com o decodificador da TV.
- Se o Android suspender o Termux, a reprodução pode parar. Mantenha o processo em primeiro plano e confira as opções de bateria. Uma mudança de IP exige reconfiguração.

### Diagnóstico (1.1.0)

Acrescente `--diagnostic` ao comando habitual para registrar erros e o hostname, sem exibir URLs completas ou credenciais. O Bridge mantém a lista de permissões explícitas e não contorna DRM. Um host recusado não comprova que seja uma fonte autorizada.

O diagnóstico registra status HTTP e MIME de respostas e motivos de falha. A lista de hosts continua explícita; não há autorização automática, remoção de DRM ou transcodificação. Imagens PNG/JPEG/GIF com MIME genérico podem ser identificadas pelo cabeçalho binário.

### Teste local independente de fontes externas

Com um MP4 H.264 próprio e autorizado de até 8 MiB, acrescente `--test-video /caminho/teste.mp4` ao comando do Bridge. Em Ajustes, escolha **Teste local de vídeo**. O vídeo é servido apenas à TV autorizada, com o token existente, sem consultar servidores externos nem gravar histórico. Se a conexão ou reprodução falhar aqui, investigue o player nativo e a rede local antes de investigar catálogos. Para gerar um vídeo sintético no Termux, caso tenha FFmpeg instalado:

```sh
ffmpeg -f lavfi -i color=c=blue:s=320x180:r=15 -t 5 -c:v libx264 -profile:v baseline -pix_fmt yuv420p -movflags +faststart -an teste.mp4
```
