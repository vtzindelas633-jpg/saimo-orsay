# Instalar o Saimo Orsay Edition v1.1.0 pelo Android

O alvo é a Samsung UN32J4300 com **Smart Hub Orsay**. Os menus variam por país e firmware. Confira se a sua TV oferece a conta `develop`, a opção de configurar um IP e a sincronização de aplicativos do usuário. Há [registro comunitário do procedimento na série J4300](https://github.com/oherau/jellyfin-samsung-orsay-os/tree/f552c64502c4b39753ace72ae83e814379bb2d6f#2014-h-series-plus-selected-j-and-k-series). A validação física deste pacote está pendente.

**Antes de sincronizar**, guarde as configurações de outros aplicativos de desenvolvedor e seus pacotes. A sincronização pode remover aplicativos de usuário ausentes da lista. O servidor deste kit anuncia somente o Saimo. Se não puder correr esse risco, interrompa a instalação.

## 1. Preparar o celular

1. Conecte TV e Android à mesma rede local confiável. A TV pode usar cabo. Evite a rede de convidados e suspenda VPNs que desviem o tráfego local. A rede precisa permitir comunicação entre os dois aparelhos.
2. Instale [Termux](https://termux.dev/) pelo canal indicado pelo projeto. No navegador do celular, baixe **Saimo-Termux-v1.1.0.zip** e **SHA256SUMS** dos arquivos da versão para a pasta Download. O primeiro arquivo já contém o ZIP da TV. Mantenha os nomes originais.
3. No Termux, execute os comandos abaixo e autorize o acesso aos downloads quando solicitado.

```sh
pkg update
pkg install python unzip coreutils
termux-setup-storage
```

4. Verifique o pacote antes de abri-lo. O resultado deve indicar sucesso para `Saimo-Termux-v1.1.0.zip`. Se o nome mudou, o arquivo não foi encontrado ou a soma divergiu, pare e confira os downloads.

```sh
cd ~/storage/downloads
grep '  Saimo-Termux-v1\.0\.0\.zip$' SHA256SUMS | sha256sum -c -
```

5. Extraia o kit em uma pasta nova. O instalador confere os arquivos internos, detecta o IPv4 e tenta abrir a porta TCP 80 apenas nesse IP. Mantenha o Termux em primeiro plano enquanto instala.

```sh
mkdir ~/saimo-1.1.0
unzip Saimo-Termux-v1.1.0.zip -d ~/saimo-1.1.0
cd ~/saimo-1.1.0
bash instalar.sh
```

Se o endereço detectado não for o IPv4 da rede Wi-Fi, encerre com **Ctrl+C** e use `bash instalar.sh --ip 192.168.1.23`, substituindo o endereço pelo do celular exibido nos detalhes da conexão. Não use o IP da TV. No navegador do celular, teste a URL mostrada pelo servidor, por exemplo `http://192.168.1.23/widgetlist.xml`. O manifesto deve listar **SaimoOrsay** e apontar para o mesmo host. Confira se o link do ZIP também abre.

## 2. Se o Android impedir a porta 80

O [fluxo de instalação por IP](https://github.com/bszabi05/orsay-revival/blob/2d34c251ac2c4a69f7cd6b302c6e42732b7bce4f/docs/DEPLOYMENT.md) começa em `http://IP/widgetlist.xml` na porta **80**. O campo da TV só aceita um endereço IPv4. Em aparelhos com portas baixas reservadas ou restrições do Android, a abertura pode falhar com `Permission denied`. O teste relevante é a tentativa real de abrir a porta. `Address already in use` indica que a porta já está ocupada. Nesse caso, pare o servidor conflitante se você o administra.

Há duas alternativas pelo celular, sem root. Ambas dependem de um recurso existente na rede local. **Não abra portas na internet.**

- **Servidor HTTP local em NAS ou roteador com hospedagem de arquivos.** Ative uma raiz web dedicada, acessível sem senha na LAN por HTTP na porta 80. No Termux, execute `bash instalar.sh --ip 192.168.1.30 --export ~/storage/downloads/raiz-saimo`, usando o IP desse servidor. Com o gerenciador de arquivos do celular, copie o conteúdo de `raiz-saimo` para a raiz HTTP disponível sem sobrescrever arquivos de outros serviços. Devem existir `/widgetlist.xml` e `/Widget/SaimoOrsay.zip`. Teste ambos pelo navegador e informe o IP desse servidor na TV.
- **Proxy reverso HTTP local em outro equipamento da rede.** Configure no painel do equipamento um encaminhamento HTTP de toda a raiz do IP local dele na porta 80 para `http://IP_DO_CELULAR:9080/`, preservando os caminhos, sem redirecionamento para HTTPS. Execute `bash instalar.sh --relay 192.168.1.30`, usando o IP do proxy. Teste pelo navegador o manifesto e o ZIP via proxy. Informe esse mesmo IP à TV. Um encaminhamento de porta da internet para a rede doméstica não é necessário.

Se o Android bloquear a porta 80 e não houver servidor ou proxy local disponível, o telefone sozinho não consegue concluir este método nesse aparelho. Também é possível usar outro dispositivo que permita a porta 80, extrair o mesmo kit e executar `python3 sync.py` nele. O **Saimo Legacy Bridge** é independente e não substitui o servidor de sincronização.

## 3. Sincronizar no Smart Hub

1. Em **Menu → Smart Hub → Conta Samsung**, entre com o usuário de desenvolvimento `develop`. Deixe a senha vazia quando permitido. Alguns firmwares usam `000000`. O nome pode aparecer na tela do Smart Hub após o login.
2. Em **Smart Hub → Aplicativos → Meus aplicativos**, selecione um aplicativo instalado e mantenha **Enter/OK** pressionado por alguns segundos.
3. Escolha **Configuração de IP** (*IP Setting*) e digite somente os quatro números do IPv4 exibido pelo instalador, sem protocolo, caminho ou porta.
4. Mantenha **Enter/OK** pressionado de novo e escolha **Iniciar sincronização de aplicativos do usuário** (*Start User App Sync* ou *Start App Sync*). Aguarde a conclusão. No servidor local, procure respostas HTTP 200 para o XML e o ZIP.
5. Abra **Saimo Orsay** na lista. Encerre o servidor com **Ctrl+C**, desative qualquer raiz ou proxy temporário e volte à conta habitual se necessário. O servidor de instalação pode ficar desligado. Se você ativar o Bridge, ele deve permanecer ligado durante a reprodução e as consultas de todas as fontes, conforme [BRIDGE.md](BRIDGE.md).

Se o login ou esses menus não existirem, confirme o sistema e o firmware antes de continuar. Não há procedimento alternativo verificado aqui para ativar esses menus. Este pacote não requer mudanças no firmware. A instalação por USB é um fluxo independente, descrito abaixo.

## Diagnóstico e atualização

| Sintoma | O que verificar |
| --- | --- |
| Nenhuma requisição chega | Confira o IP da rede Wi-Fi, isolamento de clientes, permissões de rede, porta 80 e a segunda ação de sincronizar. |
| Só chega o XML | Abra a URL de `download` que aparece nele. Verifique host, caixa de `Widget`, tamanho do arquivo e HTTP sem redirecionamento. |
| O ZIP chega, mas o app não aparece | Aguarde o fim da sincronização, confira espaço disponível, sistema da TV e integridade do arquivo. Evite repetir a sincronização sem conferir os outros apps. |
| O app abre, mas uma lista falha | A instalação terminou. Verifique a fonte autorizada, o formato, rede, data e hora, TLS e o Bridge opcional. |

Para atualizar, guarde suas fontes e configurações e repita os passos com o kit da versão desejada. O arquivo `widgetlist.xml` avulso contém **192.168.0.2** como exemplo. O instalador sempre gera o XML servido com o IP efetivo e o tamanho real do pacote em bytes. O nome de download `Widget/SaimoOrsay.zip` identifica os mesmos bytes de `Saimo-Orsay-v1.1.0.zip`. Não descompacte o ZIP interno ao publicá-lo no servidor.

## Instalação USB (método validado na v1.0.0)

Extraia `Saimo-USB-v1.1.0.zip` na raiz de um pendrive FAT32, mantendo `SaimoOrsay/index.html` e os demais arquivos dentro de `SaimoOrsay`. Desligue a TV, conecte o USB, ligue novamente e abra o Smart Hub. Se necessário, entre na conta `develop`. Não altere o firmware. O método funcionou na UN32J4300 com a versão anterior; esta revisão ainda precisa ser validada no aparelho. Guarde uma cópia da pasta anterior antes de atualizar. Mantenha o USB conectado se o app for executado a partir dele.
