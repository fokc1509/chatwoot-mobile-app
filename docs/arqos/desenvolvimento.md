# Arqos Atendimento — guia de desenvolvimento

Guia prático para gerar, instalar e desenvolver o app. Todos os comandos rodam na raiz do
repositório (`~/dev/cw-mobileapp`) na máquina Linux, salvo quando indicado "no Mac".

## Visão geral

| Variante        | Nome no aparelho        | Identificador (iOS e Android)  | Scheme                 |
| --------------- | ----------------------- | ------------------------------ | ---------------------- |
| Desenvolvimento | Arqos Atendimento (dev) | `br.com.arqos.atendimento.dev` | `arqosatendimento-dev` |
| Produção        | Arqos Atendimento       | `br.com.arqos.atendimento`     | `arqosatendimento`     |

As duas variantes podem ficar instaladas juntas no mesmo aparelho. A variante é escolhida pela
variável `APP_VARIANT` (`development` → dev; qualquer outro valor → produção).

Os perfis `development` e `preview` geram a **mesma** variante (dev): no aparelho, instalar um substitui o outro.

Os builds são feitos na nuvem pelo **EAS** (serviço da Expo). Nada de Android Studio ou Xcode
na máquina Linux, e não há emulador Android aqui (a máquina não tem KVM): os testes são no
celular Android, no simulador iOS do Mac e, depois do registro do aparelho na conta Apple, no iPhone.

Perfis de build (`eas.json`):

| Perfil                  | Para que serve                                                                               | Variante | Conta Apple?              |
| ----------------------- | -------------------------------------------------------------------------------------------- | -------- | ------------------------- |
| `development`           | App "dev client": recebe o código ao vivo do Metro. APK no Android; iPhone registrado no iOS | dev      | Android: não. iPhone: sim |
| `development-simulator` | Igual ao anterior, para o simulador iOS do Mac                                               | dev      | Não                       |
| `preview`               | Build interno sem dev client, para os primeiros testadores                                   | dev      | Android: não. iPhone: sim |
| `production`            | Versão das lojas (fase de publicação)                                                        | produção | Sim                       |

Todos os perfis desligam o envio de mapas ao Sentry (`SENTRY_DISABLE_AUTO_UPLOAD=true`).

## Atualização para o app oficial 4.11.7 (25/12/2026)

O ramo `feat/arqos-upstream-sync` juntou a versão 4.11.7 do app oficial do Chatwoot ao app Arqos.

| O quê                       | Antes  | Agora                                                      |
| --------------------------- | ------ | ---------------------------------------------------------- |
| Versão do app               | 4.4.0  | 4.11.7                                                     |
| Expo                        | 52     | 57 (57.0.34)                                               |
| React Native                | 0.76.9 | 0.86.3                                                     |
| React                       | 18.3.1 | 19.2.3                                                     |
| Node na máquina de trabalho | —      | 20.19.4+, 22.13+, 24.3+ ou 25+ (exigência do React Native) |
| iPhone                      | —      | iOS 16.4 ou mais novo                                      |
| Android (versão de destino) | 35     | 36; o mínimo segue 24 (Android 7)                          |

**Os builds de desenvolvimento antigos não servem para este ramo.** Eles têm as partes nativas do Expo 52. É preciso
gerar builds novos (seção 3), e só com o OK do responsável.

O que os builds novos trazem de nativo:

- **Ligações:** o módulo `modules/chatwoot-calls`, WebRTC e Twilio.
- **Permissões no Android:** microfone, tela cheia de chamada, serviço em primeiro plano, Bluetooth e gerenciar
  ligações. A loja do Google pode pedir declarações sobre elas (a conferir na publicação).
- **iPhone em segundo plano:** áudio e VoIP, além dos avisos comuns.

**Ligações nas inboxes da Arqos (26/12/2026):** a etapa 1 (atender ligações da Meta com o app aberto) passou no
[teste no iPhone](#ligações-pela-meta-teste-no-aparelho). A etapa 2 (tocar com o app fechado) foi
[testada no iPhone](#ligações-pela-meta-com-o-app-fechado-teste-no-aparelho) em 26/12/2026. A etapa 3 (ligar para o
cliente) está pronta no app, à espera do build e do [teste](#ligar-para-o-cliente-pela-meta-teste-no-aparelho). As
ligações pela ZuckZap (wzz) estão prontas no app; faltam o laboratório, o build e o
[teste](#ligações-por-zuckzap-laboratório). A etapa 5 (ligar pelo número alternativo da inbox) está pronta no app desde
27/12/2026, sem [teste no aparelho](#ligações-pelo-número-alternativo-teste-no-aparelho). O que falta está em [fase5-ligacoes-apos-upstream.md](fase5-ligacoes-apos-upstream.md).

**O que mudou no comportamento**

- **Inboxes não comerciais:** em conversa pendente ou adiada, o botão do cabeçalho agora é "Abrir", como no oficial.
  "Reabrir" aparece só nas resolvidas.
- **Templates:** as telas de template do app oficial ficam escondidas pela constante `ARQOS_HIDE_UPSTREAM_TEMPLATES`
  (`src/constants/arqos.ts`). O único caminho continua sendo o da Arqos, pelo n8n.
- **Modo escuro:** o app agora acompanha o tema do celular. As telas da Arqos ainda não foram revisadas para ele. No
  modo escuro, o texto digitado na busca de templates fica quase invisível.
- **Idioma:** o app sempre começa em português do Brasil, sem olhar o idioma do celular; só a escolha de idioma dentro
  do app muda isso. 235 textos novos do oficial foram traduzidos neste ramo.
- **`@expo/cli>tar`:** essa fixação de versão saiu do `package.json`. O Expo 57 não precisa mais dela.

**A conferir no primeiro build e antes de publicar**

- Nada foi compilado nem aberto em aparelho depois da atualização. Só a geração dos projetos e o empacotamento do
  código foram conferidos.
- No iPhone, verificar se o app dev abre e se conecta ao Metro. O `expo-dev-client` (a peça que recebe o código ao vivo do
  Metro) com o novo modo de abertura do
  oficial (`SceneDelegate`) é uma combinação nunca testada.
- O Expo 57.0.7 com React Native 0.86.0 tem um defeito de consumo de memória, corrigido a partir do Expo 57.0.9 com
  React Native 0.86.2. A correção entrou em 26/12/2026: Expo 57.0.7 → 57.0.34 e React Native 0.86.0 → 0.86.3. Falta
  um build para confirmar.

## 1. Conta Expo e ligação do projeto

1. Crie a conta em <https://expo.dev/signup> (o plano gratuito basta para começar; os builds
   gratuitos entram numa fila e podem demorar alguns minutos).
2. Instale as dependências e faça login:

   ```bash
   pnpm install
   npx eas-cli@latest login
   npx eas-cli@latest whoami   # confere o usuário logado
   ```

3. Crie o arquivo local de variáveis a partir do modelo (ele define `APP_VARIANT=development`
   para o Metro; veja a seção 4):

   ```bash
   cp .env.example .env
   ```

4. Crie o projeto no EAS:

   ```bash
   npx eas-cli@latest init
   ```

   Como o app usa configuração dinâmica (`app.config.ts`), o comando cria o projeto mas não
   consegue gravar o ID: ele mostra um **aviso e depois um erro — é esperado**. O **project ID**
   (um UUID) aparece na saída logo acima do erro; ele também fica em expo.dev → projeto →
   _Overview_.

5. Grave o ID e o dono do projeto no topo do `app.config.ts` e faça commit (não são segredos;
   o Claude pode fazer isso por você — basta passar o UUID e o usuário/conta Expo):

   ```ts
   const EAS_PROJECT_ID = '<uuid>';
   const EAS_OWNER = '<seu usuário Expo>';
   ```

   O `eas-cli` lê a configuração **sem** o `.env`, por isso esses valores ficam no código. A
   partir daqui os demais comandos do EAS (`env:set`, `build`, `device:create`...) funcionam.

Cada perfil usa o ambiente EAS de mesmo nome (`development-simulator` usa `development`).

## 2. Firebase (notificações push)

O push do app Arqos sai do projeto Firebase da Arqos. Faça uma vez:

1. Em <https://console.firebase.google.com>, **Adicionar projeto** → nome
   `Arqos Atendimento`. O Google Analytics pode ficar desligado.
2. Registre **quatro apps** (ícone de engrenagem → _Configurações do projeto_ → _Seus apps_ →
   _Adicionar app_):

   - Android `br.com.arqos.atendimento`
   - Android `br.com.arqos.atendimento.dev`
   - iOS (Apple) `br.com.arqos.atendimento`
   - iOS (Apple) `br.com.arqos.atendimento.dev`

   Pule as etapas de "adicionar SDK" do assistente; o projeto já tem tudo.

3. Baixe os arquivos de configuração para uma pasta **fora do repositório** (ex.:
   `~/arqos-firebase/`):

   - **Android**: depois de registrar os dois apps Android, baixe o `google-services.json` de
     qualquer um deles — o arquivo traz os dois identificadores. Um arquivo só serve para todas
     as variantes.
   - **iOS**: cada app iOS tem o seu `GoogleService-Info.plist`. Baixe os dois e renomeie, ex.:
     `GoogleService-Info.dev.plist` e `GoogleService-Info.prod.plist`.

   Esses arquivos estão no `.gitignore`; nunca faça commit deles.

4. Envie os arquivos ao EAS como variáveis do tipo **arquivo**. O servidor de build grava o
   arquivo e coloca o caminho na variável, que o `app.config.ts` lê:

   ```bash
   # Android: o mesmo arquivo nos três ambientes
   npx eas-cli@latest env:set --type file --visibility plaintext \
     --name EXPO_PUBLIC_ANDROID_GOOGLE_SERVICES_FILE --value ~/arqos-firebase/google-services.json \
     --environment development --environment preview --environment production

   # iOS dev (perfis development, development-simulator e preview)
   npx eas-cli@latest env:set --type file --visibility plaintext \
     --name EXPO_PUBLIC_IOS_GOOGLE_SERVICES_FILE --value ~/arqos-firebase/GoogleService-Info.dev.plist \
     --environment development --environment preview

   # iOS produção
   npx eas-cli@latest env:set --type file --visibility plaintext \
     --name EXPO_PUBLIC_IOS_GOOGLE_SERVICES_FILE --value ~/arqos-firebase/GoogleService-Info.prod.plist \
     --environment production
   ```

   (Comandos antigos usam `eas env:create --type file`; ele ainda funciona, mas a CLI atual o
   marca como obsoleto em favor de `env:set`.) Esses arquivos não são segredos — vão dentro do
   app instalado —, por isso `plaintext`.

5. **Conta de serviço para o servidor**: _Configurações do projeto_ → _Contas de serviço_ →
   _Gerar nova chave privada_. Isso baixa um JSON com credenciais de envio de push.
   - Esse JSON vai **somente para o servidor** cw-arqos, nas configurações
     `ARQOS_FIREBASE_PROJECT_ID` (o ID do projeto Firebase, ex.: `arqos-atendimento-xxxxx`) e
     `ARQOS_FIREBASE_CREDENTIALS` (o conteúdo do JSON). Essa gravação é feita pelo Claude com o
     seu OK explícito.
   - **Nunca** coloque esse JSON no repositório do app, no EAS ou em mensagens. Guarde fora do
     repositório e apague cópias soltas depois de configurado.
6. **Chave de push da Apple** (necessária para push no iPhone; a conta Apple existe desde 25/12/2026, a chave ainda
   não foi criada):
   - Em <https://developer.apple.com/account/resources/authkeys/list> crie uma chave com
     _Apple Push Notifications service (APNs)_ marcado e baixe o arquivo `.p8` (só é possível
     baixar uma vez). Anote o _Key ID_ e o _Team ID_ (canto superior direito da página).
   - No Firebase: _Configurações do projeto_ → _Cloud Messaging_ → em cada app iOS, _Chave de
     autenticação de APNs_ → _Enviar_: o `.p8`, o Key ID e o Team ID. A mesma chave serve para os
     dois apps iOS e para desenvolvimento e produção.

Sem os arquivos do passo 4 os builds falham (Android e iOS): o módulo de push exige os dois.
Por isso o Firebase vem antes do primeiro build. Depois de cadastrar
ou trocar algum arquivo, gere um build novo — eles entram no app no momento do build.

## 3. Builds

Comandos (a URL do build e um QR code aparecem no fim; também ficam em expo.dev → _Builds_):

```bash
# Android — celular (APK com dev client)
npx eas-cli@latest build --platform android --profile development

# iOS — simulador do Mac (não precisa de conta Apple)
npx eas-cli@latest build --platform ios --profile development-simulator

# iOS — iPhone físico (precisa da conta Apple e do aparelho registrado; veja abaixo)
npx eas-cli@latest build --platform ios --profile development

# Testadores (sem dev client)
npx eas-cli@latest build --platform android --profile preview
npx eas-cli@latest build --platform ios --profile preview

# Lojas (fase de publicação)
npx eas-cli@latest build --platform all --profile production
```

Instalação:

- **Android**: abra o link/QR do build no celular, baixe o APK e instale (o Android pede para
  permitir "instalar apps desconhecidos" para o navegador na primeira vez).
- **Simulador iOS (no Mac)**: com o Xcode e um simulador abertos, escolha uma opção:
  - mais simples: baixe o `.tar.gz` pela página do build, descompacte e arraste o `.app` para a
    janela do simulador;
  - pelo terminal do Mac, em qualquer pasta:
    `npx eas-cli@latest build:run --platform ios --url <link do .tar.gz>` (copie o link do botão
    de download na página do build);
  - `npx eas-cli@latest build:run --platform ios --latest` também funciona, mas só dentro de uma
    cópia do repositório no Mac, depois de `pnpm install` e logado na mesma conta Expo.
- **iPhone** (exige a conta Apple, no Developer Program, ativa):
  1. `npx eas-cli@latest device:create` → escolha o link/QR, abra no iPhone e instale o perfil
     (Ajustes → _Perfil baixado_). Faça o mesmo para cada iPhone de testador.
  2. Gere o build `development` (ou `preview`) para iOS. Na primeira vez a CLI pede login na
     Apple e cria certificados e perfis sozinha — aceite as opções padrão.
  3. Abra o link do build no iPhone e instale. No iOS 16 ou mais novo, ative
     Ajustes → Privacidade e Segurança → _Modo de Desenvolvedor_ quando o sistema pedir.
  4. Registrou um aparelho novo depois do build? Gere o build de novo para incluí-lo.

Só é preciso gerar um build novo quando muda algo **nativo** (dependências nativas,
`app.config.ts`, ícone, arquivos do Firebase). Mudanças de código JavaScript/TypeScript chegam
ao vivo pelo Metro (próxima seção).

## 4. Desenvolvimento ao vivo (Metro)

O app dev ("Arqos Atendimento (dev)") busca o código no Metro rodando na máquina Linux.

1. No `.env`, mantenha `APP_VARIANT=development` (o Metro entrega a configuração da variante;
   sem isso o app dev rodaria com a identidade de produção).
2. Inicie o Metro:

   ```bash
   pnpm start            # celular/Mac na mesma rede que a máquina Linux
   pnpm start --tunnel   # fora da rede local (4G, outra rede); mais lento
   ```

   Na primeira vez com `--tunnel` a CLI oferece instalar o `@expo/ngrok`; aceite.

3. Abra o app no aparelho:
   - **Android**: abra o "Arqos Atendimento (dev)"; o servidor aparece na lista
     _Development servers_ (mesma rede) — toque nele. Ou leia o QR code do terminal com a câmera
     / pelo botão _Scan QR code_ do app.
   - **Simulador iOS (Mac)**: abra o app dev no simulador e toque no servidor listado, ou em
     _Enter URL manually_ e digite `http://<IP-da-máquina-Linux>:8081` (veja o IP com
     `hostname -I`). Com túnel, use a URL `exp+...`/`https://...` mostrada pelo terminal.
   - **iPhone**: igual ao Android (lista de servidores ou QR code pela câmera).
4. Salve um arquivo em `src/` e a tela atualiza sozinha. No terminal do Metro: `r` recarrega o
   app, `j` abre o depurador, `?` mostra os atalhos. Sacudir o aparelho abre o menu do dev client.

Se o aparelho não encontrar o servidor na rede local: confirme que estão na mesma rede, que o
firewall da máquina Linux libera a porta `8081` (ex.: `sudo ufw allow 8081/tcp`) e, em último
caso, use `--tunnel`.

## Ligações pela Meta: teste no aparelho

Este é o roteiro da etapa 1: atender no iPhone, com o app **aberto**, a ligação de WhatsApp que chega ao número oficial.
O teste usa a **produção**, com corretores de verdade trabalhando; siga a preparação antes da primeira ligação.

**Resultado em 26/12/2026, no iPhone: todos os itens passaram.**

- Tocou no celular e na web; atender no app parou a web, e atender na web parou o app.
- O som passou nos dois sentidos, com conexão quase imediata.
- Desligar funcionou dos dois lados, e o iPhone parou de tocar quando o cliente desistiu.
- Recusar e deixar tocar funcionaram.
- Com o app fechado não tocou, como esperado: isso é a
  [etapa 2](#ligações-pela-meta-com-o-app-fechado-teste-no-aparelho).
- **Achado no servidor, já passado à equipe dele:** quando a fila acaba sem ninguém atender e a inbox não tem mensagem de
  não atendida, a ligação não é encerrada para quem ligou, que continua ouvindo chamar.

O roteiro fica aqui para repetir o teste quando for preciso.

### O que você precisa

- O iPhone com o "Arqos Atendimento (dev)", no mesmo Wi-Fi da máquina Linux, com o Metro rodando (seção 4).
- **Outro celular**, com WhatsApp em um número seu, para fazer as ligações. O iPhone do teste não pode ligar para si mesmo.
- O seu usuário incluído na inbox do número oficial.

### Cuidado: a ligação pode tocar para corretores

O número oficial toca primeiro para o responsável pela conversa. Se ninguém for responsável, ou se o responsável não
atender em 15 segundos, a ligação segue para os próximos: um corretor do time por vez, 15 segundos cada, ou o agente
padrão, conforme a inbox.

- Teste fora do horário de pico.
- Só ligue depois de atribuir a conversa a você (preparação, passo 3).
- Se um corretor receber a ligação, não há problema: desligue no celular que ligou. Se ele atender, diga que é um
  teste e desligue.
- **Se algo travar, desligue no celular que ligou.** Isso encerra a ligação para todos.
- Se o seu usuário for administrador, atender depois que a vez passou ainda funciona e tira a ligação do corretor que
  estava tocando.

### Preparação

1. Do outro celular, mande uma mensagem de WhatsApp para o número oficial. Isso garante que a conversa existe.
2. No app ou no painel web, encontre essa conversa.
3. Atribua a conversa ao **seu usuário**, o mesmo que está no app do iPhone. Deixe-a aberta (não resolvida) durante todo o teste.
4. Feche o painel web em todos os computadores onde você entrou, para ele não tocar junto.
   Não atenda pelo painel web uma ligação que acabou de dar erro no app; espere uns 10 segundos.
5. No iPhone, desligue o modo Foco ou Não Perturbe e aumente o volume.
6. Feche o app por completo e abra de novo, para carregar o código mais novo.
   **O que deve acontecer:** na primeira vez, o iPhone pede acesso ao microfone logo ao abrir, antes de qualquer ligação.
   Toque em permitir. Se você já respondeu antes, o pedido não aparece; confira em Ajustes se o microfone está ligado para o app.
7. Abra a conversa do teste no app e confirme que você é o responsável. Depois deixe o app aberto na tela.
   Confira de novo antes de **cada** ligação: se uma ligação chegar ao fim da fila sem ninguém atender (Recusar, deixar
   tocar, ou erro antes de conectar), o servidor pode recusá-la, mandar a mensagem automática e deixar a conversa
   **pendente e sem responsável**; a ligação seguinte tocaria direto para os corretores.

### O que é normal ver

- No iPhone, normalmente aparece a **tela de ligação do próprio sistema**, mesmo com o app aberto. O texto do botão de
  recusar dela não pode ser trocado pelo app.
- Quando a tela do app aparece, o botão vermelho diz **"Recusar"** se a conversa é sua e **"Passar"** nos outros
  casos (sem responsável, de outro corretor, ou conversa que o app não carregou). Os dois fazem a mesma coisa: entregam a ligação ao próximo.
- O app não mostra o botão de espera. Se a tela do iPhone oferecer espera, não use.

### Testes

Faça na ordem. Os que passam a ligação a outros corretores ficaram por último. Anote a **hora de cada ligação** e
espere uns 10 segundos entre uma e outra. Nos testes 1 a 8, se a ligação não for atendida no iPhone em cerca de 10
segundos, desligue no outro celular, antes que ela passe adiante.

**Teste 1 — Atender e conversar**

1. Do outro celular, ligue pelo WhatsApp para o número oficial.
   **O que deve acontecer:** o iPhone toca em cerca de 2 segundos e mostra o nome do contato.
2. Atenda logo e conte os segundos entre o toque em atender e o começo do som.
   **O que deve acontecer:** a ligação conecta antes de acabar a vez de 15 segundos, contados desde o começo do toque. Anote quantos segundos levou. Se o som não vier em 20 segundos depois de atendida, o app encerra a ligação sozinho.
3. Fale em um aparelho e escute no outro; depois troque. Afaste os dois para não dar eco.
   **O que deve acontecer:** o som passa nos **dois sentidos**.
4. Toque em **Mudo**, fale no iPhone e tire do mudo.
   **O que deve acontecer:** no mudo, o outro celular não ouve você; depois volta a ouvir.
5. Ligue e desligue o **Viva-voz**.
   **O que deve acontecer:** o som muda para o alto-falante e volta.
6. Desligue **pelo iPhone**.
   **O que deve acontecer:** a ligação termina nos dois aparelhos e some da tela do app.

**Teste 2 — O cliente desliga**

1. Ligue de novo, atenda no iPhone e desligue **no outro celular**.
   **O que deve acontecer:** a ligação termina também no iPhone, em poucos segundos, sem você tocar em nada.

**Teste 3 — O cliente desiste**

1. Ligue e, com o iPhone ainda tocando, desligue no outro celular.
   **O que deve acontecer:** o iPhone para de tocar em poucos segundos e nenhuma tela de ligação fica presa.

**Teste 4 — Modo escuro**

1. Ative o modo escuro do iPhone, ligue, atenda, abra o app e olhe a tela da ligação. Desligue.
   **O que deve acontecer:** textos e botões ficam legíveis. Tire uma foto da tela do que estiver ruim.

**Teste 5 — Internet da operadora (4G/5G)**

1. Com o app já aberto, desligue o Wi-Fi do iPhone. Não feche nem recarregue o app: ele precisa do Wi-Fi para carregar o código. Um aviso de conexão perdida com o servidor de desenvolvimento é normal.
2. Espere uns 10 segundos, ligue e atenda.
   **O que deve acontecer:** igual ao teste 1, com som nos dois sentidos. Anote também o tempo até conectar.
3. Desligue e religue o Wi-Fi.

**Teste 6 — Atender no computador**

1. Abra o painel web com o seu usuário e deixe o app aberto no iPhone.
2. Ligue. Quando os dois tocarem, atenda **no computador**.
   **O que deve acontecer:** o iPhone para de tocar em poucos segundos, e a ligação continua normal no computador.
3. Desligue e feche o painel web.

**Teste 7 — App em segundo plano**

Esta etapa **não cobre** o app em segundo plano ou fechado. O teste serve só para sabermos o que acontece; não conta como falha.

1. Ligue e, com o iPhone tocando, vá para a tela de início.
   **O que observar:** o toque continua ou para? Dá para atender? Desligue no outro celular em até 10 segundos.
2. Volte ao app.
   **O que deve acontecer:** nenhuma ligação encerrada fica presa na tela.

**Teste 8 — Segunda ligação durante a primeira (opcional)**

Precisa de um terceiro celular, com outro número seu. Antes, repita para ele os passos 1 a 3 da preparação.

1. Ligue do segundo celular e atenda no iPhone.
2. Com essa ligação em curso, ligue do terceiro. Como você já está ocupado, a vez dura só 10 segundos.
   **O que deve acontecer:** o iPhone avisa da segunda ligação sem derrubar a primeira.
3. Atenda a segunda logo, escolhendo encerrar a primeira (não a opção de espera). Se não der tempo, desligue no terceiro celular.
   **O que deve acontecer:** a primeira termina e a segunda conecta, com som nos dois sentidos.
4. Desligue tudo.

**Teste 9 — Recusar a própria conversa**

Aqui a ligação **vai para o próximo corretor**, se houver um disponível. Fique com o outro celular na mão.

1. Ligue e toque em **Recusar** no iPhone.
   **O que deve acontecer:** o iPhone para de tocar na hora. A ligação não cai para quem ligou se houver outro corretor na fila; sem ninguém disponível e com mensagem de não atendida configurada, ela é recusada na hora e o cliente recebe a mensagem automática.
2. Desligue logo no outro celular. Anote se a tela era a do iPhone ou a do app e o texto do botão vermelho.

**Teste 10 — Deixar tocar até o fim**

Aqui a ligação também **vai para o próximo corretor**, se houver um disponível. Antes de ligar, confira se a conversa ainda está atribuída a você: o teste 9 pode ter tirado.

1. Ligue e não toque em nada no iPhone.
   **O que deve acontecer:** depois de uns 15 segundos, o iPhone para de tocar sozinho e a tela da ligação some.
2. Desligue logo no outro celular.

Se nenhum corretor atender, o servidor pode mandar na sua conversa de teste a mensagem automática de ligação não atendida, se ela estiver configurada. Nesse caso a conversa fica pendente e sem responsável: atribua de novo antes de qualquer outra ligação.

### Se aparecer uma mensagem de erro

| Mensagem                                                      | O que quer dizer                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "Esta ligação já foi atendida ou passou para outro corretor." | A vez acabou, ou alguém atendeu antes                                                                                                                                                                                                                                    |
| "Não foi possível conectar a ligação."                        | O som não conectou, ou houve falha na Meta. Se apareceu **antes** de conectar, o app passou a ligação ao próximo corretor: desligue já no outro celular. Se a ligação já estava atendida e o som não veio em 20 segundos, o app a encerra sozinho (cai para quem ligou). |
| "O microfone está desativado para o aplicativo"               | Ative o microfone do app nos Ajustes do iPhone                                                                                                                                                                                                                           |

### Anote o resultado

| Teste | O que conferir                                      | Passou? | Hora | O que apareceu |
| ----- | --------------------------------------------------- | ------- | ---- | -------------- |
| —     | Pedido de microfone ao abrir o app                  |         |      |                |
| 1     | Tocou em cerca de 2 segundos, com o nome do contato |         |      |                |
| 1     | Segundos entre atender e ouvir                      |         |      |                |
| 1     | Som nos dois sentidos                               |         |      |                |
| 1     | Mudo                                                |         |      |                |
| 1     | Viva-voz                                            |         |      |                |
| 1     | Desligar pelo iPhone encerra nos dois               |         |      |                |
| 2     | Desligar no outro celular encerra nos dois          |         |      |                |
| 3     | Para de tocar quando o cliente desiste              |         |      |                |
| 4     | Modo escuro legível                                 |         |      |                |
| 5     | 4G/5G: som nos dois sentidos e segundos até ouvir   |         |      |                |
| 6     | Atender no computador para o toque no iPhone        |         |      |                |
| 7     | Segundo plano (só observar)                         |         |      |                |
| 8     | Segunda ligação (opcional)                          |         |      |                |
| 9     | Recusar para o toque e passa adiante                |         |      |                |
| 10    | Para de tocar sozinho em uns 15 segundos            |         |      |                |

**Se algo falhar, envie:** o número do teste, a **hora da ligação**, o que a tela mostrava (de preferência uma foto) e
se o iPhone estava no Wi-Fi ou no 4G/5G. Com a hora dá para procurar a ligação nos registros.

## Ligações pela Meta com o app fechado: teste no aparelho

Este é o roteiro da etapa 2: o iPhone toca, atende e recusa a ligação de WhatsApp com o app **fechado** ou o celular
**bloqueado**. O servidor manda um aviso de ligação pela Apple, e o iPhone abre a própria tela de ligação.

**Resultado em 26/12/2026, no iPhone: funcionou.** Depois do teste, o app recebeu ajustes, como não deixar a tela de
ligação piscar no fim do toque; eles entram no próximo build. No Android ainda não foi testado. O roteiro fica aqui para
repetir o teste quando for preciso.

O teste usa a **produção**, com corretores de verdade trabalhando.

### Antes de testar, nesta ordem

1. **Servidor pronto.** Já feito: a versão com o aviso de ligação está publicada.
2. **Chave da Apple no servidor.** Já feito. Se for preciso refazer: cadastre na configuração do servidor os três valores da chave da Apple, como a equipe
   do servidor orientar. Se a chave ainda não existe, crie-a pelo passo 6 da
   [seção 2](#2-firebase-notificações-push). A chave precisa valer para o ambiente de **produção** da Apple, mesmo neste teste com o app
   "(dev)". Não mande os valores por mensagem nem os grave no repositório.
3. **App novo.** Só um app com a parte nativa da etapa 2 toca fechado. Na máquina Linux, na pasta do projeto e no
   ramo `feat/arqos-ligacoes-ajustes`, gere o build:

   ```bash
   pnpm exec eas build --profile preview --platform ios
   ```

   Abra o link do build no iPhone e instale.
   **O que deve acontecer:** o app novo **toma o lugar** do "Arqos Atendimento (dev)" que está no celular; não ficam os
   dois. Os perfis `preview` e `development` usam o mesmo nome e o mesmo identificador. O app novo já traz o código
   dentro: abre sem o Metro e em qualquer rede, mas não recebe mudanças ao vivo. Para voltar ao desenvolvimento ao vivo,
   instale de novo um build `development`; para ele também tocar fechado, precisa ser um build novo.

4. **Abrir o app uma vez.** Entre com o seu usuário, se o app pedir, e aceite o **microfone** e as **notificações**.
   Espere uns 10 segundos com o app aberto.
   **O que deve acontecer:** as suas conversas aparecem. Nesse tempo o app registra o iPhone para receber ligações; não
   aparece nenhum aviso disso. Sem este passo o celular não toca. Não saia da conta depois.
5. **Uma ligação com o app aberto.** Siga a segurança abaixo, ligue, atenda, confira o som e desligue.
   **O que deve acontecer:** funciona como na etapa 1 e aparece uma ligação só. Se falhar, não siga adiante.

### Segurança: vale para todas as ligações

Valem os mesmos cuidados da etapa 1 ([a ligação pode tocar para corretores](#cuidado-a-ligação-pode-tocar-para-corretores)):

- Use **outro celular**, com um número seu, para ligar. Teste fora do horário de pico.
- Antes de **cada** ligação, confirme que a conversa do teste está aberta e atribuída a **você**. Confira no painel web e
  depois **feche o painel**; conferir pelo app o abriria e estragaria o teste.
- A ligação toca primeiro para o responsável pela conversa. Sem responsável, ou se ele não atender na vez, ela segue
  para um corretor do time por vez ou para o agente padrão, conforme a inbox.
- Se o iPhone não tocar, ou você não atender, **em 10 segundos** desde que o outro celular começou a chamar, desligue no
  outro celular. Os testes 2.8 e 2.9 são a exceção.
- **Se algo travar, desligue no outro celular.** Isso encerra a ligação para todos.
- Se um corretor atender, diga que é um teste e desligue.
- Se o seu usuário for administrador, atender depois que a vez passou ainda pode funcionar e tirar a ligação do corretor
  que estava tocando.
- Deixe desligados o modo Foco e o Não Perturbe, e o volume alto. Espere uns 10 segundos entre as ligações.

### O que é normal ver

- Toca a **tela de ligação do próprio iPhone**, com o nome do contato e o da inbox.
- O toque dura a vez: 15 segundos, ou 10 se você já estiver em outra ligação. Depois para sozinho.
- Atender conecta a ligação do app e o som. Com o celular bloqueado, você pode continuar vendo só a tela do iPhone; a tela
  do app aparece quando você desbloqueia e abre o app.
- **Recusar passa a ligação ao próximo.** Nunca desliga na cara do cliente, se houver outro corretor disponível.
- Se a ligação já não estiver disponível quando você atender, a tela fecha e o app mostra "Esta ligação já foi atendida ou
  passou para outro corretor." Com o celular bloqueado, talvez você não veja a mensagem.
- Se o app não conseguir abrir depois que você atender, a tela de ligação fecha sozinha em até 45 segundos. Não espere:
  desligue no outro celular, porque a vez pode ter passado a outro corretor.

**Pequenos defeitos possíveis.** Anote, mas não contam como falha:

- a tela de ligação piscar rapidamente quando a ligação acaba ainda tocando, com o app aberto;
- uma ligação a mais nos Recentes do iPhone.

O nome e o número do cliente ficam nos Recentes do aplicativo Telefone. Isso é esperado.

### Testes

Faça na ordem e anote a **hora de cada ligação**. Os que passam a ligação a outros corretores ficaram por último.

**Como medir o tempo:** nos testes 2.1 a 2.4, conte os segundos entre o **toque em atender** e o **começo do som**. A
ligação precisa conectar antes de acabar a vez de 15 segundos, que começa a contar no servidor, um pouco antes de o
iPhone tocar. Por isso, atenda logo.

**Teste 2.1 — App em segundo plano**

1. Abra o app e vá para a tela de início, sem fechá-lo. Espere uns 30 segundos.
2. Do outro celular, ligue pelo WhatsApp para o número oficial.
   **O que deve acontecer:** o iPhone toca em poucos segundos, com a tela de ligação do sistema.
3. Atenda logo e conte os segundos até ouvir.
   **O que deve acontecer:** a ligação conecta dentro da vez.
4. Fale em um aparelho e escute no outro; depois troque.
   **O que deve acontecer:** o som passa nos **dois sentidos**.
5. Desligue pelo iPhone.
   **O que deve acontecer:** a ligação termina nos dois aparelhos.

**Teste 2.2 — App fechado**

1. Feche o app por completo: abra a lista de apps recentes e arraste-o para cima.
2. Repita os passos 2 a 5 do teste 2.1, com o iPhone desbloqueado.
   **O que deve acontecer:** igual ao teste 2.1. O tempo até ouvir pode ser maior, porque o app precisa abrir.

**Teste 2.3 — Celular bloqueado**

1. Feche o app por completo, bloqueie o iPhone e espere uns 30 segundos.
2. Ligue e atenda **pela tela bloqueada**, sem desbloquear antes. Conte os segundos até ouvir.
   **O que deve acontecer:** toca, conecta dentro da vez e o som passa nos **dois sentidos**.
3. Desta vez, desligue **no outro celular**.
   **O que deve acontecer:** a ligação termina também no iPhone, em poucos segundos.
4. Se falhar, repita com o app só em segundo plano e o iPhone bloqueado, e anote a diferença.

**Teste 2.4 — Depois de reiniciar o iPhone**

1. Reinicie o iPhone. Desbloqueie com a senha uma vez, **não abra o app** e bloqueie de novo. Espere um minuto.
2. Ligue, atenda e conte os segundos até ouvir. Confira o som nos dois sentidos e desligue.
   **O que deve acontecer:** igual ao teste 2.3.

**Teste 2.5 — O cliente desiste**

1. Com o app fechado e o iPhone bloqueado, ligue. Com o iPhone ainda tocando, desligue no outro celular.
   **O que deve acontecer:** o iPhone para de tocar em poucos segundos e nenhuma tela de ligação fica presa.

**Teste 2.6 — Atender no computador**

1. Abra o painel web com o seu usuário. No iPhone, feche o app e bloqueie a tela.
2. Ligue. Quando os dois tocarem, atenda **no computador**.
   **O que deve acontecer:** o iPhone para de tocar em poucos segundos, e a ligação continua normal no computador.
3. Desligue e feche o painel web.

**Teste 2.7 — Segunda ligação durante a primeira**

Precisa de um terceiro celular, com outro número seu. Antes, mande dele uma mensagem ao número oficial e atribua essa
conversa também a você. Sem ele, pule e anote "não testado".

1. Com o app fechado e o iPhone bloqueado, ligue do segundo celular e atenda.
2. Com essa ligação em curso, ligue do terceiro. A vez agora dura só 10 segundos.
   **O que deve acontecer:** o iPhone avisa da segunda ligação sem derrubar a primeira.
3. Atenda a segunda logo, escolhendo encerrar a primeira, e não a opção de espera. Se não der tempo, desligue no terceiro
   celular.
   **O que deve acontecer:** a primeira termina e a segunda conecta, com som nos dois sentidos.
4. Desligue tudo.

**Teste 2.8 — Recusar pela tela bloqueada**

Aqui a ligação **vai para o próximo corretor**, se houver um disponível. Fique com o outro celular na mão.

1. Com o app fechado e o iPhone bloqueado, ligue. Recuse na tela do iPhone; se não aparecer um botão de recusar, aperte
   duas vezes o botão lateral.
   **O que deve acontecer:** o iPhone para de tocar na hora. O outro celular **continua chamando** se houver outro
   corretor na vez. Sem ninguém disponível e com mensagem de não atendida configurada, a ligação é recusada e o cliente
   recebe a mensagem automática.
2. Desligue logo no outro celular.

**Teste 2.9 — Deixar tocar até o fim**

Também **vai para o próximo corretor**. Confira de novo se a conversa está atribuída a você: o teste 2.8 pode tê-la
deixado pendente e sem responsável.

1. Com o app fechado e o iPhone bloqueado, ligue, não toque em nada e conte os segundos de toque.
   **O que deve acontecer:** o iPhone para de tocar sozinho em uns 15 segundos.
2. Desligue logo no outro celular. Ao terminar, confira a situação da conversa do teste.

**A conferir à parte: corretores do time.** O responsável pela conversa toca mesmo sem estar online. Já um corretor **do
time** só é chamado se o servidor o considerar **online**. Falta conferir se isso continua valendo com o app fechado.
Não teste ligando sem responsável, porque tocaria para a equipe: peça à equipe do servidor para consultar a situação de
um corretor que esteja com o app e o painel fechados.

### Anote o resultado da etapa 2

| Teste | O que conferir                                          | Passou? | Hora | Segundos até ouvir | O que apareceu |
| ----- | ------------------------------------------------------- | ------- | ---- | ------------------ | -------------- |
| —     | App novo instalado, microfone e notificações aceitos    |         |      | —                  |                |
| —     | App aberto: funciona como na etapa 1, uma ligação só    |         |      |                    |                |
| 2.1   | Segundo plano: toca                                     |         |      | —                  |                |
| 2.1   | Segundo plano: atende, som nos dois sentidos            |         |      |                    |                |
| 2.1   | Desligar pelo iPhone encerra nos dois                   |         |      | —                  |                |
| 2.2   | App fechado: toca                                       |         |      | —                  |                |
| 2.2   | App fechado: atende, som nos dois sentidos              |         |      |                    |                |
| 2.3   | Bloqueado: toca                                         |         |      | —                  |                |
| 2.3   | Bloqueado: atende, som nos dois sentidos                |         |      |                    |                |
| 2.3   | Desligar no outro celular encerra nos dois              |         |      | —                  |                |
| 2.4   | Depois de reiniciar, sem abrir o app: toca              |         |      | —                  |                |
| 2.4   | Depois de reiniciar: atende, som nos dois sentidos      |         |      |                    |                |
| 2.5   | O cliente desiste: o iPhone para de tocar               |         |      | —                  |                |
| 2.6   | Atender no computador: o iPhone para de tocar           |         |      | —                  |                |
| 2.7   | Segunda ligação                                         |         |      |                    |                |
| 2.8   | Recusar bloqueado: para na hora e passa adiante         |         |      | —                  |                |
| 2.9   | Para sozinho no fim da vez (anote os segundos)          |         |      | —                  |                |
| —     | Tela piscando ou ligação a mais nos Recentes (observar) |         |      | —                  |                |

**Se algo falhar:** este app não mostra registros internos. Anote a **hora exata da ligação**, porque é com ela que se
procura a ligação nos registros do servidor. Envie também o número do teste, o que a tela mostrava (de preferência uma
foto) e se o iPhone estava no Wi-Fi ou no 4G/5G.

**Se não tocar em nenhum teste:** abra o app, confira se você está na sua conta, espere uns 10 segundos, feche-o e tente
uma vez mais. Se continuar, pare e avise; pode ser o registro do aparelho ou a chave no servidor.

### Android (depois)

Só depois de o iPhone passar. O Android não usa a chave da Apple, mas também precisa da versão nova do servidor e de um
build novo:

```bash
pnpm exec eas build --profile preview --platform android
```

1. Instale o app, que também toma o lugar do "(dev)" instalado. Abra uma vez, entre na conta e aceite microfone e
   notificações. Espere uns 10 segundos.
   **O que deve acontecer:** as suas conversas aparecem.
2. Repita os testes 2.1 a 2.9, com os mesmos cuidados. Feche o app arrastando-o na lista de recentes; não use "Forçar
   parada", que impede qualquer aviso até o app ser aberto de novo.
   **O que deve acontecer:** toca com a tela de ligação do app, em português, e o resto é igual ao iPhone.
3. Observe o que é próprio do Android:
   - com o celular bloqueado, a tela acende e mostra a ligação? No Android 14 ou mais novo, isso depende de uma
     permissão do celular; veja "Toca, mas a tela não acende" abaixo;
   - depois de horas parado, ainda toca? Alguns fabricantes limitam apps em segundo plano para poupar bateria;
   - o texto "Ativar som", no botão de mudo, aparece inteiro?
4. Anote o resultado em uma cópia da mesma tabela, com a marca e a versão do Android.

#### Toca, mas a tela não acende

**Sintoma:** com o celular bloqueado, a ligação toca, mas a tela fica apagada e não há como atender. Foi visto em um
Galaxy A04e com Android 14.

**Causa:** a permissão "Notificações em tela cheia" (`USE_FULL_SCREEN_INTENT`) está desligada para o app. Do Android 14
em diante, o celular pode negá-la mesmo com o app instalado corretamente.

**Como resolver:** o app mostra o aviso "Ative as ligações com a tela bloqueada" nas telas principais, para quem tem
inbox com ligação pela Meta. Toque em "Abrir configurações" e ligue a permissão; ao voltar, o aviso some sozinho. "Agora
não" esconde o aviso só até o app ser aberto de novo.

Para ligar à mão em um Samsung: Configurações > Aplicativos > ⋮ > Acesso especial > Notificações em tela cheia.

## Ligar para o cliente pela Meta: teste no aparelho

Este é o roteiro da etapa 3: ligar para o cliente **de dentro do app**, pelo número oficial, sem usar o telefone do
corretor. O botão de ligar aparece no topo da conversa, nos detalhes do contato e na aba "Ligações".

**Situação em 26/12/2026:** pronto no app, com testes automáticos. Falta gerar o build e testar no iPhone. Nada disto
rodou em aparelho.

O teste usa a **produção**. Comece pelo iPhone; o Android fica para depois.

### Antes de testar a saída

1. **App novo.** O app instalado hoje não tem o botão. Na máquina Linux, na pasta do projeto e no ramo
   `feat/arqos-ligacoes-ajustes`, gere o build:

   ```bash
   pnpm exec eas build --profile preview --platform ios
   ```

   Abra o link do build no iPhone e instale. O app novo **toma o lugar** do "Arqos Atendimento (dev)" instalado.

2. **Um segundo celular, seu, com WhatsApp.** Ele faz o papel do cliente. Os testes 3.7 e 3.9 pedem um terceiro; sem
   ele, pule e anote "não testado".
3. **Conversa do teste.** Do segundo celular, mande uma mensagem ao número oficial. No app, encontre a conversa e
   atribua-a a **você**.
4. **Abra o app no iPhone**, entre com o seu usuário e aceite o microfone e as notificações.
5. **Veja se o botão aparece.** Abra a conversa do teste.
   **O que deve acontecer:** há um telefone no topo da conversa. Se não houver, confira se o contato tem telefone e se a
   inbox tem ligação pela Meta. Sem o botão, pare e avise.

### Segurança ao ligar

- **Nunca teste com o número de um cliente de verdade.** O telefone dele toca, e ele pode receber um pedido de permissão.
- Antes de tocar em ligar, confira o nome e o número no topo da conversa.
- **Se algo travar, desligue ou recuse no segundo celular.** Isso encerra a ligação.
- Espere uns 10 segundos entre as ligações e anote a **hora de cada uma**. Se aparecer "Aguarde, a ligação anterior ainda
  está sendo encerrada.", espere cerca de um minuto.

### O que é normal ver ao ligar

- **Pedido de permissão.** Na primeira ligação para um número, a Meta costuma exigir que o cliente autorize. O telefone
  dele **não toca**: ele recebe uma mensagem do número oficial e precisa tocar para permitir. O app avisa você quando ele
  responder, e você toca em ligar **de novo**. O app não liga sozinho.
- **Botão verde.** Depois que o cliente autoriza, o telefone no topo da conversa fica verde. É um verde
  escuro: na dúvida, compare com uma conversa que ainda não autorizou.
- **A tela.** Primeiro "Ligando…", depois "Chamando…" e, por fim, o tempo da ligação.
- **Quando o tempo começa a contar.** Com o servidor novo, que avisa quando o cliente atende, o tempo começa quando ele
  atende, e a tela mostra "Chamando…" até lá. Com o servidor antigo, começa quando o som conecta, o que pode ser antes de
  ele atender.
- **Não há botão de espera.** Se a tela do iPhone oferecer espera, não use.
- **O botão fica apagado** enquanto há outra ligação tocando ou em curso.

### Testes da saída

Faça na ordem. Em **todos**, olhe também o segundo celular e anote o que ele mostrou: se tocou, que nome apareceu e, se
veio, o texto do pedido de permissão.

**Teste 3.1 — Número que ainda não autorizou**

1. Na conversa do teste, toque no telefone do topo.
   **O que deve acontecer:** o app mostra "Pedido de permissão enviado ao cliente. Você será avisado quando ele
   autorizar." e a tela da ligação some. No segundo celular chega uma mensagem do número oficial pedindo permissão.
2. Se em vez disso o segundo celular **tocar**, ele já tinha autorizado. Anote e siga para o teste 3.2.
3. Se a mensagem não chegar em um minuto, veja na conversa se há um registro dizendo que o pedido não foi enviado. A
   Meta limita quantos pedidos cada número recebe. Anote e tente em outro dia; não fique repetindo.
4. Com o app aberto no iPhone, toque em permitir no segundo celular.
   **O que deve acontecer:** o app avisa "O cliente autorizou a ligação. Toque em Ligar." e o telefone do topo fica verde.
5. Feche o app, abra de novo e volte à conversa.
   **O que deve acontecer:** o telefone continua verde.

**Teste 3.2 — Número que já autorizou: ligar e conversar**

1. Toque no telefone do topo.
   **O que deve acontecer:** aparece "Ligando…" e depois "Chamando…", e o segundo celular toca. Anote se você ouve o som
   de chamada no iPhone.
2. Deixe tocar uns 10 segundos e só então atenda no segundo celular.
   **O que observar:** o tempo começou a contar **antes** ou **depois** de atender?
3. Fale em um aparelho e escute no outro; depois troque.
   **O que deve acontecer:** o som passa nos **dois sentidos**.
4. Teste o **Mudo** e o **Viva-voz**.
   **O que deve acontecer:** no mudo, o segundo celular não ouve você; o viva-voz muda o som para o alto-falante.
5. Desligue **pelo iPhone**, no botão vermelho.
   **O que deve acontecer:** a ligação termina nos dois aparelhos.
6. Ligue de novo, atenda e, desta vez, desligue **no segundo celular**.
   **O que deve acontecer:** a ligação termina também no iPhone, em poucos segundos.

**Teste 3.3 — Você desiste enquanto chama**

1. Ligue e, com o segundo celular tocando, toque no botão vermelho do iPhone.
   **O que deve acontecer:** o segundo celular para de tocar em poucos segundos. Se o servidor não confirmar o fim, o app
   tenta de novo por até 45 segundos; anote se demorou.
2. Ligue de novo e toque no botão vermelho **logo em seguida**, ainda em "Ligando…".
   **O que deve acontecer:** a tela some na hora. O segundo celular não toca, ou toca por um instante e para.

**Teste 3.4 — O cliente recusa**

1. Ligue e recuse no segundo celular.
   **O que deve acontecer:** a tela da ligação some no iPhone e aparece "A ligação foi encerrada.". Se o tempo já tinha
   começado a contar, a tela some sem mensagem.

**Teste 3.5 — O cliente não atende**

1. Ligue e não toque em nada em nenhum dos dois aparelhos. Conte os segundos.
   **O que deve acontecer:** em cerca de 60 segundos o app encerra e mostra "O cliente não atendeu.", e o segundo celular
   para de tocar.
2. Com o servidor antigo, se o tempo já estava contando, o app não sabe que ninguém atendeu e não encerra sozinho: desligue você depois de uns
   70 segundos e anote.
3. Se a ligação cair antes, com "Não foi possível conectar a ligação.", anote em quantos segundos. É um ajuste que
   só este teste revela.

**Teste 3.6 — Pelos detalhes do contato**

1. Na conversa do teste, toque no nome do contato e depois em **Chamada**.
   **O que deve acontecer:** a ligação sai pelo app, como no teste 3.2. O telefone do iPhone **não** abre. Desligue.

**Teste 3.7 — Chega uma ligação enquanto você liga**

Precisa do terceiro celular, com outro número seu. Antes, mande dele uma mensagem ao número oficial e atribua essa
conversa também a você. Vale o cuidado da etapa 1: a ligação que chega
[pode tocar para corretores](#cuidado-a-ligação-pode-tocar-para-corretores).

1. Ligue para o segundo celular e não atenda.
2. Com ele tocando, ligue do terceiro celular para o número oficial.
   **O que deve acontecer:** o iPhone avisa da ligação que chega.
3. Atenda a ligação que chega em até 10 segundos, escolhendo encerrar a outra. Se não der tempo, desligue no terceiro
   celular.
   **O que deve acontecer:** o segundo celular para de tocar e você fala com o terceiro.
4. Desligue tudo.

**Teste 3.8 — Pela aba "Ligações"**

Só faça se o **seu** número de teste estiver na fila. Se só houver clientes de verdade, pule e anote "não testado".

**Antes, confirme que a inbox da fila liga pela Meta.** Se ela usar a ZuckZap (wzz), pule este teste; o roteiro dela é
o do [laboratório](#ligações-por-zuckzap-laboratório). Em um app gerado do ramo `feat/arqos-ligacoes-ajustes`, que não tem
ligação pela ZuckZap, cada toque em "Ligar" faria o telefone do cliente tocar por um instante antes da mensagem de falha.

1. Na aba "Ligações", reserve o seu número de teste e toque em **Ligar**.
   **O que deve acontecer:** a ligação sai pelo app, como no teste 3.2, e o telefone do iPhone não abre. Se aparecer "Não
   foi possível ligar por esta inbox.", a inbox da fila pode estar sem ligação pela Meta: anote.
2. Desligue.
   **O que deve acontecer:** você volta à fila, com o número ainda reservado. Toque em **Liberar**.

**Teste 3.9 — O cliente não autoriza**

Fica por último e pede um número que ainda não autorizou: use o terceiro celular, se ele não tiver autorizado antes.

1. Ligue para ele pela conversa. Quando a mensagem chegar, toque em não permitir.
   **O que deve acontecer:** o app mostra "O cliente não autorizou a ligação." e o telefone do topo não fica verde.

### Se aparecer uma mensagem ao ligar

| Mensagem                                                  | O que quer dizer                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Pedido de permissão enviado ao cliente. (…)"             | O telefone dele não tocou. Espere ele permitir e ligue de novo                                                                                                                                                                                                                                                                                                    |
| "O cliente não atendeu."                                  | Passaram 60 segundos sem o cliente atender (com o servidor antigo, sem o som conectar); o app encerrou                                                                                                                                                                                                                                                            |
| "A ligação foi encerrada."                                | O cliente recusou, ou a ligação terminou antes de conectar                                                                                                                                                                                                                                                                                                        |
| "Não foi possível ligar por esta inbox."                  | A inbox está sem ligação pela Meta, a Meta recusou ou a internet falhou. O app continua conferindo por 45 segundos e encerra a ligação que o servidor tenha feito com atraso. Se a inbox usar a ZuckZap (wzz) e o app for do ramo `feat/arqos-ligacoes-ajustes`, o telefone do cliente pode tocar por um instante. Confira se o segundo celular não ficou tocando |
| "Aguarde, a ligação anterior ainda está sendo encerrada." | O app ainda confirma o fim da ligação anterior para este contato. Espere até um minuto e ligue de novo                                                                                                                                                                                                                                                            |
| "Não foi possível conectar a ligação."                    | O som não conectou, e o app encerrou a ligação                                                                                                                                                                                                                                                                                                                    |
| "Lead sem telefone cadastrado."                           | O lead da fila não tem telefone; o app não tentou ligar                                                                                                                                                                                                                                                                                                           |
| "Seu perfil não permite essa ação."                       | O seu usuário não tem acesso à conversa                                                                                                                                                                                                                                                                                                                           |
| "O microfone está desativado para o aplicativo"           | Ative o microfone do app nos Ajustes do iPhone                                                                                                                                                                                                                                                                                                                    |

### Anote o resultado da etapa 3

| Teste | O que conferir                                   | Passou? | Hora | O que o iPhone mostrou | O que o celular do cliente mostrou |
| ----- | ------------------------------------------------ | ------- | ---- | ---------------------- | ---------------------------------- |
| —     | App novo instalado; telefone no topo da conversa |         |      |                        | —                                  |
| —     | No celular do cliente: toque e nome que aparece  |         |      | —                      |                                    |
| —     | No celular do cliente: texto do pedido           |         |      | —                      |                                    |
| 3.1   | Pedido de permissão chega                        |         |      |                        |                                    |
| 3.1   | Aviso de autorizado e telefone verde             |         |      |                        |                                    |
| 3.2   | Toca, atende, som nos dois sentidos              |         |      |                        |                                    |
| 3.2   | Som de chamada no iPhone enquanto toca           |         |      |                        | —                                  |
| 3.2   | O tempo começou antes ou depois de atender?      |         |      |                        | —                                  |
| 3.2   | Mudo e viva-voz                                  |         |      |                        |                                    |
| 3.2   | Desligar em cada um encerra nos dois             |         |      |                        |                                    |
| 3.3   | Desistir enquanto chama: para de tocar           |         |      |                        |                                    |
| 3.3   | Desistir em "Ligando…"                           |         |      |                        |                                    |
| 3.4   | Cliente recusa                                   |         |      |                        |                                    |
| 3.5   | Cliente não atende (anote os segundos)           |         |      |                        |                                    |
| 3.6   | Pelos detalhes do contato                        |         |      |                        |                                    |
| 3.7   | Ligação que chega enquanto você liga             |         |      |                        |                                    |
| 3.8   | Pela aba "Ligações"                              |         |      |                        |                                    |
| 3.9   | Cliente não autoriza                             |         |      |                        |                                    |
| —     | Tela e botão legíveis no modo claro e no escuro  |         |      |                        | —                                  |

**Se algo falhar, envie:** o número do teste, a **hora exata**, uma foto da tela dos dois aparelhos e se o iPhone estava
no Wi-Fi ou no 4G/5G. Não envie o número de telefone.

## Ligações por ZuckZap (laboratório)

Este é o roteiro das ligações pela **ZuckZap** (wzz), o outro caminho de WhatsApp da Arqos: receber, atender e ligar com o
app **aberto**. O som passa por uma peça nova do servidor, o **conversor**, que traduz o áudio da ZuckZap para o do app.

**Situação em 26/12/2026:** a ligação foi testada no laboratório, em um iPhone. A **troca de rede** no meio da ligação
(testes 4.12 a 4.18) está pronta no app, com testes automáticos, e falta testar no aparelho: precisa de um build novo e do
laboratório ligado de novo. No Android, nada da ZuckZap foi testado ainda.

O teste **não usa a produção**: usa um laboratório, que é um Chatwoot descartável, com uma conta de teste.

### Antes de testar no laboratório

1. **Dados do laboratório.** Quem cuida do servidor entrega na hora do teste o endereço e o usuário de teste. Não os
   anote neste documento. Confirme com essa pessoa:
   - o endereço abre em `https`, com certificado válido; o app não aceita outro tipo;
   - o TURN (o serviço que repassa o som quando a rede bloqueia) pode ser alcançado pelo celular. O túnel que publica o
     endereço do laboratório não leva o som;
   - quem faz o papel do contato. Se for um celular de verdade, use só um **seu ou da equipe**. Se for a ZuckZap
     **simulada**, não há segundo celular: essa pessoa faz a ligação chegar, atender e desligar, e você ouve a sua
     própria voz de volta.
2. **App novo.** O build precisa do OK do responsável. Na máquina Linux, no ramo `feat/arqos-ligacoes-zuckzap-rede`:

   ```bash
   pnpm exec eas build --profile preview --platform ios
   pnpm exec eas build --profile preview --platform android
   ```

   Instale em cada celular. O app novo toma o lugar do "Arqos Atendimento (dev)". O perfil `development` também serve; o de
   produção não, porque não tem "Alterar URL" nem o diagnóstico.

3. **Aponte o app para o laboratório.** Anote antes o endereço que você usa hoje, para voltar no fim.
   1. No app, vá em **Configurações** e toque em **Sair**.
   2. Na tela de login, toque em **Alterar URL**, embaixo do botão de entrar.
   3. Em "URL de instalação", escreva o endereço do laboratório e toque em **Conectar**.
   4. Entre com o usuário de teste e aceite o microfone.
4. **Veja se o conversor está ligado.** Abra a conversa do teste, na inbox da ZuckZap.
   **O que deve acontecer:** há um telefone no topo da conversa. Se não houver, confira se o contato tem telefone, feche
   o app por completo e abra de novo, para ele perguntar outra vez ao servidor: se a resposta foi que não há conversor, o app
   aberto só pergunta de novo depois de 2 horas. Se continuar sem o botão, pare e avise.
5. **Atribua a conversa a você** e fique com o status online.

### Como abrir o diagnóstico

1. Vá em **Configurações** e role até o fim.
2. **Segure o dedo** no texto da versão, a última linha da tela.
   **O que deve acontecer:** abre "Ações de Depuração", com a parte "Diagnóstico de ligação".

| Na tela                        | O que é                                                                                           | O que anotar      |
| ------------------------------ | ------------------------------------------------------------------------------------------------- | ----------------- |
| "Forçar retransmissão (relay)" | Obriga o som a passar pelo TURN. Vale só para a ZuckZap                                           | Ligada ou não     |
| "Tempo de ida e volta"         | Quanto o som demora entre o app e o conversor, ida e volta (RTT)                                  | Número, em ms     |
| "Perda"                        | Parte do som que não chegou                                                                       | Número, em %      |
| "Variação (jitter)"            | Quanto o ritmo de chegada do som oscila                                                           | Número, em ms     |
| "Rota"                         | Caminho do som: primeiro o lado do celular, depois o do conversor, e o tipo de rede               | O texto, completo |
| "Reconexões"                   | Quantas vezes o app refez a conexão do som, e quanto demorou cada uma. Só aparece se houve alguma | O texto, completo |

Na rota, `relay` quer dizer que aquele lado passa pelo TURN; `host`, `srflx` e `prflx` são caminhos sem ele.

- **Anote logo depois de cada ligação.** O app mede a cada 5 segundos e guarda só a última medida. Converse pelo menos 30
  segundos. Cada ligação nova apaga os números da anterior: depois de uma de menos de 5 segundos, aparece "Nenhuma ligação
  medida ainda.".
- **Como ler "Reconexões":** `2 (1.8 s, 2.4 s)` quer dizer duas reconexões, a primeira em 1,8 segundo e a segunda em 2,4. O
  tempo vai da perda da conexão até o som conectar de novo. Só entram as que deram certo: a que derrubou a ligação não é
  contada. As de quando o contato ainda não tinha atendido também contam.
- Os números não mudam com a tela aberta: feche e abra de novo.
- Antes da primeira ligação, ou depois de sair da conta, também aparece "Nenhuma ligação medida ainda.".
- A chave de retransmissão vale a partir da **próxima** ligação e **desliga sozinha** quando o app é
  fechado ou quando você sai da conta.

### O que é normal ver no laboratório

- **Com o app fechado não toca.** O laboratório não tem credencial de push, e o servidor ainda não manda aviso de ligação da
  ZuckZap. Deixe o app aberto na tela.
- **Um silêncio curto logo depois de atender**, enquanto o som conecta. Anote quantos segundos.
- **"Reconectando…" ao trocar de rede no meio da ligação**, com alguns segundos de silêncio. O app tenta por até 20
  segundos; se não conseguir, encerra. Nos testes 4.1 a 4.11, troque de rede só entre uma ligação e outra.
- **Não há pedido de permissão ao cliente** nem telefone verde: isso é só da Meta.
- **Uma ligação por vez.** O conversor do protótipo só aguenta uma: não teste com dois celulares ao mesmo tempo.
- **Não há botão de espera.** Se a tela do iPhone oferecer espera, não use.

### Testes no laboratório

Faça tudo no iPhone e depois repita no Android. **Deixe os testes 4.11 e 4.17 para o fim**, porque são em produção; os
outros são no laboratório. Espere uns 10 segundos entre as ligações e anote a **hora de cada uma**.
"Contato" é o segundo celular ou a pessoa que cuida da ZuckZap simulada. Se algo travar, desligue pelo contato.

**Teste 4.1 — Receber, atender e conversar**

1. Com o app aberto, o contato liga para a linha do laboratório.
   **O que deve acontecer:** o celular toca e mostra o nome do contato.
2. Toque em **Atender** e conte os segundos até o som.
   **O que deve acontecer:** a ligação conecta. Se o som não vier em 20 segundos, o app encerra sozinho.
3. Fale em um aparelho e escute no outro; depois troque. Pergunte ao contato se ele ouve a própria voz de volta.
   **O que deve acontecer:** o som passa nos **dois sentidos**, sem eco. Na ZuckZap simulada, ouvir a sua voz é o certo.
4. Teste o **Mudo** e o **Viva-voz**.
   **O que deve acontecer:** no mudo o contato não ouve você; o viva-voz muda o som para o alto-falante.
5. Desligue **pelo app**.
   **O que deve acontecer:** a ligação termina nos dois lados.
6. Abra o diagnóstico e anote os quatro valores.

**Teste 4.2 — O contato desliga**

1. O contato liga, você atende e **ele** desliga.
   **O que deve acontecer:** a ligação termina no app em poucos segundos, sem você tocar em nada.
2. O contato liga e desiste com o app ainda tocando.
   **O que deve acontecer:** o app para de tocar, e nenhuma tela fica presa.

**Teste 4.3 — Passar ou recusar**

1. O contato liga e você toca no botão vermelho: **"Recusar"** se a conversa é sua, **"Passar"** nos outros casos.
   **O que deve acontecer:** o app para de tocar na hora, e a ligação segue para o próximo da fila, se houver.
2. Atribua a conversa a você de novo, se ela tiver mudado. O contato liga e você não toca em nada.
   **O que deve acontecer:** o app para de tocar sozinho quando a sua vez acaba, em cerca de 15 segundos.
3. Atribua de novo, se preciso. O contato liga e você atende **quase no fim** da vez.
   **O que deve acontecer:** a ligação conecta, talvez com um silêncio maior, ou o app avisa que ela não está mais
   disponível. Anote qual dos dois.

**Teste 4.4 — Ligar pela conversa**

1. Na conversa do teste, toque no telefone do topo.
   **O que deve acontecer:** aparece "Ligando…" e depois "Chamando…", e o contato recebe a ligação.
2. O contato deixa tocar uns 10 segundos e só então atende.
   **O que deve acontecer:** o tempo começa a contar **só quando ele atende**, com diferença de poucos segundos. Se contar
   antes, anote: é falha.
3. Conversem, com som nos dois sentidos. Desligue pelo app, abra o diagnóstico e anote os valores.
4. Ligue de novo e, desta vez, o **contato** desliga.
   **O que deve acontecer:** a ligação termina também no app.

**Teste 4.5 — Desistir, ser recusado e não ser atendido**

1. Ligue e toque no botão vermelho com o contato tocando.
   **O que deve acontecer:** o contato para de tocar em poucos segundos.
2. Ligue e toque no botão vermelho logo em seguida, ainda em "Ligando…".
   **O que deve acontecer:** a tela some. O contato não toca, ou toca por um instante e para.
3. Ligue, e o contato recusa.
   **O que deve acontecer:** a tela some e aparece "A ligação foi encerrada.".
4. Ligue, e ninguém toca em nada.
   **O que deve acontecer:** em cerca de 60 segundos o app encerra e mostra "O cliente não atendeu.". Se a ZuckZap encerrar
   antes, aparece "A ligação foi encerrada."; anote em quantos segundos.

**Teste 4.6 — Ligar pela aba "Ligações" (Fila)**

Só faça se o laboratório tiver a fila com o número do teste. Se não tiver, anote "não testado".

1. Reserve o número em **Vou ligar** e toque em **Ligar**.
   **O que deve acontecer:** igual ao teste 4.4, com o tempo contando só quando o contato atende. O telefone do celular não
   abre.
2. Desligue.
   **O que deve acontecer:** você volta à fila, com o número ainda reservado. Toque em **Não atendeu, liberar**.

**Teste 4.7 — A ZuckZap recusa a ligação**

1. Peça a quem cuida do servidor para fazer a ZuckZap recusar a próxima ligação, e ligue.
   **O que deve acontecer:** a tela some e o app mostra o **texto que veio do servidor**, em português. Copie o texto. Se
   aparecer só "Não foi possível ligar por esta inbox.", o servidor não mandou texto; anote também.

**Teste 4.8 — Internet da operadora (4G/5G)**

1. Desligue o Wi-Fi do celular, sem ligação em curso, e espere uns 10 segundos.
2. Repita os testes 4.1 e 4.4.
   **O que deve acontecer:** o mesmo resultado do Wi-Fi. Anote os valores e a operadora.

**Teste 4.9 — Com retransmissão forçada**

1. Abra o diagnóstico e ligue "Forçar retransmissão (relay)". Não feche o app depois disso.
2. Repita os testes 4.1 e 4.4, no 4G e depois no Wi-Fi.
   **O que deve acontecer:** funciona igual, e a rota **começa por `relay`**. Se começar por outra palavra, a chave não valeu:
   confira se continua ligada e repita.
3. Desligue a chave.

**Teste 4.10 — Inbox sem conversor**

1. Peça para desligarem o conversor da inbox. Feche o app por completo e abra de novo: ele guarda por um tempo a resposta
   de que há conversor.
   **O que deve acontecer:** o telefone some do topo da conversa.
2. O contato liga.
   **O que deve acontecer:** o app **não toca**. O painel web continua recebendo essa ligação.
3. Peça para religarem o conversor e abra o app de novo.

**Teste 4.11 — A Meta continua funcionando**

Este e o 4.17 são os únicos em **produção**, porque o código é compartilhado.

1. Em **Configurações**, toque em **Sair**. Em **Alterar URL**, volte ao endereço que você anotou e entre com o seu usuário.
2. Siga a [preparação](#preparação) e os [cuidados](#cuidado-a-ligação-pode-tocar-para-corretores) da Meta e faça o
   teste 1 de lá.
3. Siga os [cuidados ao ligar](#segurança-ao-ligar) e faça o teste 3.2.
   **O que deve acontecer:** as duas ligações funcionam como nos roteiros da Meta.

Os testes 4.12 a 4.18 são os da troca de rede. Na primeira vez, siga a
[ordem da primeira sessão](#troca-de-rede-ordem-da-primeira-sessão).

**Teste 4.12 — Trocar de rede no meio da ligação**

Volte ao laboratório, se já tiver feito o 4.11. Confira que o 4G/5G está ligado e funcionando.

1. Com o Wi-Fi ligado, o contato liga, você atende e vocês conversam por uns 30 segundos.
2. Desligue o Wi-Fi do celular e conte os segundos de silêncio.
   **O que deve acontecer:** aparece "Reconectando…" e, depois, o som volta nos **dois sentidos**. O tempo da ligação
   continua de onde estava, sem recomeçar.
3. Ligue o Wi-Fi de novo e espere o celular voltar para ele.
   **O que deve acontecer:** o mesmo do passo 2.
4. Repita os passos 2 e 3 até completar **três idas e voltas**, na mesma ligação. A cada troca, anote quanto demorou para
   aparecer "Reconectando…", os segundos de silêncio e se veio outra reconexão logo em seguida.
   **O que deve acontecer:** o som volta todas as vezes, e o app não fecha sozinho. Se a ligação ficar **muda** depois de
   reconectar, pare e avise.
5. Desligue, abra o diagnóstico e anote a linha "Reconexões".

**Teste 4.13 — Trocar de rede com mudo, viva-voz e tela bloqueada**

Faça uma ligação para cada item, trocando de Wi-Fi para 4G/5G no meio dela.

1. Ligue o **Mudo** e troque de rede.
   **O que deve acontecer:** o mudo continua ligado, e o contato não ouve você em momento nenhum. Tire o mudo: ele volta a
   ouvir.
2. Ligue o **Viva-voz** e troque de rede.
   **O que deve acontecer:** o som volta no alto-falante.
3. **Bloqueie a tela** e troque de rede; por exemplo, saia do alcance do Wi-Fi.
   **O que deve acontecer:** o som volta, e a ligação continua na tela de ligação do sistema.

**Teste 4.14 — Modo avião**

Confira que o modo avião desligou também o Wi-Fi; em alguns celulares ele continua ligado.

1. No meio de uma ligação, ligue o modo avião por **5 segundos** e desligue.
   **O que deve acontecer:** aparece "Reconectando…", e a ligação volta quando a rede volta.
2. Em outra ligação, ligue o modo avião por **30 segundos**.
   **O que deve acontecer:** em cerca de 20 segundos o app encerra e mostra "A ligação caiu por falta de conexão.". Do lado
   do contato, a ligação termina em até uns 30 segundos.

**Teste 4.15 — Trocar de rede com o contato ainda tocando**

1. Ligue para o contato e, com ele tocando, troque de rede. Ele não atende ainda.
   **O que deve acontecer:** aparece "Reconectando…" e, depois, "Chamando…" de novo. O contato continua tocando.
2. Ligue de novo, troque de rede e peça ao contato para atender **enquanto aparece "Reconectando…"**.
   **O que deve acontecer:** a ligação passa a contar o tempo, e o som vem nos dois sentidos quando a conexão volta.

**Teste 4.16 — Encerrar durante "Reconectando…"**

Para ter tempo, ligue o modo avião: "Reconectando…" fica na tela por até 20 segundos.

1. No meio de uma ligação, ligue o modo avião e desligue a ligação **pelo app**.
   **O que deve acontecer:** a tela fecha na hora, e o sinal de microfone em uso, no alto do celular, apaga. Desligue o
   modo avião.
2. Em outra ligação, ligue o modo avião no seu celular e peça ao **contato** para desligar enquanto aparece
   "Reconectando…". Desligue o modo avião logo em seguida, antes dos 20 segundos.
   **O que deve acontecer:** sem rede, o app ainda não sabe que a ligação acabou. A tela fecha quando a rede volta, e o sinal
   de microfone apaga.
3. Em outra ligação, bloqueie a tela, ligue o modo avião e desligue **pela tela de ligação do sistema**.
   **O que deve acontecer:** o mesmo do passo 1.

**Teste 4.17 — Trocar de rede em uma ligação da Meta**

Em **produção**, logo depois do 4.11, com os mesmos cuidados.

1. No meio de uma ligação da Meta, troque de Wi-Fi para 4G/5G.
   **O que deve acontecer:** o mesmo de antes desta etapa: a ligação **pode cair**. "Reconectando…" não aparece.

**Teste 4.18 — Outros casos da troca de rede**

No laboratório, uma ligação para cada item. Os passos 1 a 3 são só do Android.

1. Troque de rede **duas vezes** na mesma ligação.
   **O que deve acontecer:** a notificação da ligação em curso continua lá depois de cada troca, e o contato ouve você também
   depois da segunda.
2. Com um **fone Bluetooth** em uso, troque de rede.
   **O que deve acontecer:** o som volta no fone.
3. Sem trocar de rede, deixe a **tela apagada por 2 minutos**.
   **O que deve acontecer:** a conversa segue sem cortes, "Reconectando…" não aparece, e o diagnóstico não mostra
   "Reconexões".
4. Troque de um **Wi-Fi para outro Wi-Fi**. Depois, em outra ligação, troque de rede com uma **VPN** ligada.
   **O que deve acontecer:** o som volta. Anote quanto demorou para aparecer "Reconectando…": aqui o celular pode avisar
   tarde, ou não avisar.
5. Nas configurações do celular, aumente a **letra** ao máximo, minimize a ligação e troque de rede.
   **O que deve acontecer:** "Reconectando…" cabe na barra da ligação minimizada, sem esconder os botões.

### Troca de rede: ordem da primeira sessão

Os casos mais arriscados vêm primeiro. **No iPhone:**

1. **4.12**, passos 1 e 2: Wi-Fi para 5G com a ligação em curso. Se ficar **muda** depois de "Reconectando…", pare tudo e avise.
2. **4.12**, passos 3 a 5: três idas e voltas na mesma ligação, anotando qualquer segunda reconexão.
3. **4.13**: mudo e viva-voz; depois, tela bloqueada.
4. **4.14**: modo avião por 5 e por 30 segundos.
5. **4.15**: o contato ainda tocando.
6. **4.16**: encerrar de cada lado e pela tela de ligação do sistema.

**No Android:** repita os seis e faça o **4.18**, passos 1 a 3.

**Nos dois:** o **4.18**, passos 4 e 5.

**Por último, em produção:** o **4.17**, a ligação da Meta.

### Se aparecer uma mensagem no laboratório

| Mensagem                                                      | O que quer dizer                                                                                                                                                                                |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Não foi possível conectar a ligação."                        | Ao receber, antes de atender de fato: o conversor ou o TURN falhou, e o app passou a ligação adiante. Depois de atender, ou ao ligar: o som não conectou em até 20 segundos, e o app a encerrou |
| "Esta ligação já foi atendida ou passou para outro corretor." | A vez acabou ou alguém atendeu antes. Também aparece quando a resposta do servidor ao atender se perde; veja os limites, abaixo                                                                 |
| "Não foi possível ligar por esta inbox."                      | A inbox está sem conversor, o TURN não respondeu ou o servidor recusou sem dizer o motivo                                                                                                       |
| Um texto diferente dos desta tabela, ao ligar                 | É o motivo mandado pelo servidor quando a ZuckZap recusa. Copie                                                                                                                                 |
| "A ligação foi encerrada."                                    | O contato recusou, ou a ligação terminou antes de ele atender                                                                                                                                   |
| "A ligação caiu por falta de conexão."                        | A rede caiu ou mudou, e o app não conseguiu refazer a conexão do som: passaram 20 segundos ou o servidor recusou                                                                                |
| "O cliente não atendeu."                                      | Passaram 60 segundos sem o contato atender                                                                                                                                                      |
| "Aguarde, a ligação anterior ainda está sendo encerrada."     | Espere até um minuto e ligue de novo                                                                                                                                                            |
| "Seu perfil não permite essa ação."                           | O usuário de teste não tem acesso à inbox ou à conversa                                                                                                                                         |
| "O microfone está desativado para o aplicativo"               | Ative o microfone do app nas configurações do celular                                                                                                                                           |

### Limites conhecidos desta etapa

- **O app precisa estar aberto.** Fechado, não toca.
- **Trocar de rede:** o app refaz a conexão por até 20 segundos, só nas ligações da ZuckZap. Nas da Meta, a ligação pode
  cair. Falta testar no aparelho; os casos que ainda escapam estão em
  [fase5-ligacoes-apos-upstream.md](fase5-ligacoes-apos-upstream.md#adiados-nas-revisões-da-troca-de-rede).
- **Linha sem conversor é ignorada:** o app não toca nem mostra o botão. O painel web segue como hoje.
- **Se o app abrir sem internet**, o botão só aparece depois que a conexão volta. Se demorar, saia do app e volte.
- **Resposta perdida ao atender.** Se a internet falhar bem na hora, o app pergunta ao servidor quem atendeu. Para isso, o
  servidor precisa gravar **qual aparelho** atendeu. Se gravar, a ligação continua no celular. Enquanto não gravar, o app
  fecha a tela com "Esta ligação já foi atendida ou passou para outro corretor.", mesmo que tenha sido você, e o contato
  fica em silêncio até o conversor desligar, em cerca de 30 segundos.

### Anote o resultado do laboratório

Use uma cópia para o iPhone e outra para o Android, com o modelo e a versão do sistema.

| Teste | O que conferir                                                   | Passou? | Hora | O que apareceu |
| ----- | ---------------------------------------------------------------- | ------- | ---- | -------------- |
| —     | Telefone no topo da conversa                                     |         |      |                |
| 4.1   | Toca, atende, som nos dois sentidos, sem eco                     |         |      |                |
| 4.1   | Mudo e viva-voz                                                  |         |      |                |
| 4.1   | Desligar pelo app encerra nos dois                               |         |      |                |
| 4.2   | Contato desliga; contato desiste                                 |         |      |                |
| 4.3   | Passar ou recusar                                                |         |      |                |
| 4.3   | Para de tocar sozinho no fim da vez                              |         |      |                |
| 4.3   | Atender quase no fim da vez                                      |         |      |                |
| 4.4   | Ligar pela conversa, som nos dois sentidos                       |         |      |                |
| 4.4   | O tempo só conta depois que o contato atende                     |         |      |                |
| 4.5   | Desistir, ser recusado, não ser atendido                         |         |      |                |
| 4.6   | Ligar pela Fila                                                  |         |      |                |
| 4.7   | Texto da recusa da ZuckZap                                       |         |      |                |
| 4.8   | 4G/5G: receber e ligar                                           |         |      |                |
| 4.9   | Retransmissão forçada: rota começa por `relay`                   |         |      |                |
| 4.10  | Sem conversor: sem botão e sem toque                             |         |      |                |
| 4.11  | Meta: receber e ligar                                            |         |      |                |
| 4.12  | Wi-Fi → 4G/5G e volta, três vezes: som nos dois sentidos         |         |      |                |
| 4.12  | O tempo da ligação não recomeça                                  |         |      |                |
| 4.13  | Troca de rede com mudo                                           |         |      |                |
| 4.13  | Troca de rede com viva-voz                                       |         |      |                |
| 4.13  | Troca de rede com a tela bloqueada                               |         |      |                |
| 4.14  | Modo avião por 5 s: a ligação volta                              |         |      |                |
| 4.14  | Modo avião por 30 s: encerra em cerca de 20 s, com aviso         |         |      |                |
| 4.15  | Troca de rede ainda chamando; atender durante "Reconectando…"    |         |      |                |
| 4.16  | Encerrar dos dois lados durante "Reconectando…"; microfone apaga |         |      |                |
| 4.16  | Encerrar pela tela de ligação do sistema                         |         |      |                |
| 4.17  | Meta: troca de rede, como antes                                  |         |      |                |
| 4.18  | Android: segunda reconexão e notificação da ligação              |         |      |                |
| 4.18  | Android: fone Bluetooth                                          |         |      |                |
| 4.18  | Android: 2 minutos de tela apagada, sem "Reconectando…"          |         |      |                |
| 4.18  | De um Wi-Fi para outro; com VPN                                  |         |      |                |
| 4.18  | Letra grande na barra da ligação minimizada                      |         |      |                |

Medidas, uma linha por ligação dos testes 4.1, 4.4, 4.8 e 4.9:

| Teste | Hora | Rede e operadora | Relay forçado? | Segundos até o som | RTT (ms) | Perda (%) | Jitter (ms) | Rota | Nota do som (1 a 5) |
| ----- | ---- | ---------------- | -------------- | ------------------ | -------- | --------- | ----------- | ---- | ------------------- |
|       |      |                  |                |                    |          |           |             |      |                     |

Trocas de rede, uma linha por troca dos testes 4.12 a 4.15 e 4.18:

| Teste | Hora | De qual rede para qual | Segundos até "Reconectando…" | Segundos de silêncio | "Reconexões" no diagnóstico |
| ----- | ---- | ---------------------- | ---------------------------- | -------------------- | --------------------------- |
|       |      |                        |                              |                      |                             |

**Para aprovar o conversor**, a equipe do servidor propôs um critério que inclui pelo menos 10 ligações, todas com som nos dois
sentidos, tempo de ida e volta de até 200 ms no 4G (em 95% das medidas) e nota média 4 ou mais. O responsável ainda pode
mudar esses valores, e a lista completa está no desenho do servidor. O app mostra só a última medida de cada ligação; os
95% saem dos registros do app e do conversor.

**Se algo falhar, envie:** o número do teste, a **hora exata**, uma foto da tela, os valores do diagnóstico e a rede usada.
Não envie o endereço do laboratório, a senha nem números de telefone.

**No fim**, confirme que o app voltou ao endereço de produção (teste 4.11).

## Ligações pelo número alternativo: teste no aparelho

A inbox pode ter um **número alternativo** só para ligações, pela ZuckZap ou pela Meta. Quando o principal não consegue
ligar, o app mostra uma caixa e pergunta o que fazer. O que esta etapa faz, o contrato com o servidor e as decisões
do Felipe, com a que falta, estão em [fase5-ligacoes-apos-upstream.md](fase5-ligacoes-apos-upstream.md#etapa-5-ligar-pelo-número-alternativo).

**Situação em 27/12/2026:** pronto no app, no ramo `feat/arqos-provedor-secundario`, só com testes automáticos. Nada foi
testado em aparelho nem contra o servidor de verdade. O número alternativo vale **só para ligações**: a parte das mensagens
(fase 2) não foi feita, e até lá uma mensagem de texto mandada a ele não aparece no app.

### Antes de testar o número alternativo, nesta ordem

Cada passo precisa do OK do responsável.

1. **Servidor publicado** com o provedor secundário, e com o conversor da ZuckZap ligado.
2. **Instância do número novo** criada na ZuckZap.
3. **Build novo** deste ramo em cada celular de teste.
4. **Número alternativo cadastrado na inbox de teste**, no painel web.

**Em produção, só ative o número alternativo depois que os celulares da equipe tiverem este build:** um build antigo não
atende a ligação que chega por ele.

Use só um segundo celular **seu ou da equipe** como contato, e nunca o de um cliente. Valem os cuidados de
[Segurança ao ligar](#segurança-ao-ligar).

### Testes do número alternativo

Confira cada caixa no modo claro e no escuro. Quando o teste diz que **nada foi enviado**, olhe o segundo celular: não chega
pedido e ele não toca.

**Teste 5.0 — Primeiro de todos: inbox SEM número alternativo, com o build novo**

Confirma que nada mudou para quem não usa o número alternativo. Refaça os testes de ligação que já existem, em uma inbox com
o principal da Meta e em outra com o principal da ZuckZap:

1. **Ligue** para o segundo celular e **receba** uma ligação dele, em cada inbox.
   **O que deve acontecer:** o mesmo de antes, com som nos dois sentidos, e nenhuma caixa aparece.
2. **Troque de rede** no meio de uma ligação de cada inbox.
   **O que deve acontecer:** na ZuckZap, o mesmo do teste 4.12. Na Meta, o mesmo que já acontecia antes deste build.
3. **Atenda com o celular bloqueado**, em cada inbox.
   **O que deve acontecer:** o mesmo de antes deste build.

Se algo mudou, pare e avise antes de seguir para os outros testes.

**Teste 5.1 — Principal da Meta, lead que ainda não autorizou (caixa 1)**

O número alternativo é da ZuckZap. A Meta limita os pedidos a cerca de um por dia para cada número: deixe "Pedir autorização"
para o fim.

1. Toque em ligar.
   **O que deve acontecer:** aparece "O lead ainda não autorizou ligações", com três botões, e nada foi enviado. **Não toque
   em nada por 10 segundos, no Android e no iPhone:** a caixa precisa continuar aberta. Se ela fechar sozinha depois de uns
   2 segundos, anote e avise.
2. Toque no **(i)**.
   **O que deve acontecer:** abre a explicação do número alternativo, dentro da caixa.
3. Toque em **Cancelar**. Ligue de novo e feche tocando fora da caixa; no Android, também com o botão voltar.
   **O que deve acontecer:** a caixa fecha, e nada foi enviado.
4. Ligue de novo e toque em **Usar número alternativo**.
   **O que deve acontecer:** o segundo celular toca uma vez só, mostrando o **outro número**. O som passa nos dois sentidos, e
   a ligação fica registrada na mesma conversa.
5. Ligue de novo e toque em **Pedir autorização**.
   **O que deve acontecer:** chega um pedido, um só, e o app avisa. O segundo celular não toca.
6. Autorize no segundo celular e ligue de novo.
   **O que deve acontecer:** a ligação sai pela Meta, sem caixa.

**Teste 5.2 — Principal com falha (caixa 3)**

Primeiro, com o principal da ZuckZap. Peça a quem cuida do servidor para desconectar a linha principal **de teste**; depois, em outra rodada, para deixar o acesso
dela inválido.

1. Toque em ligar.
   **O que deve acontecer:** aparece "A linha principal está desconectada do WhatsApp" ou "A linha principal está com o acesso
   inválido".
2. Toque em **Cancelar**.
   **O que deve acontecer:** nada foi enviado.
3. Ligue de novo e toque em **Usar número alternativo**.
   **O que deve acontecer:** a ligação sai pelo outro número, com som nos dois sentidos.

Depois, com o principal da **Meta**, o alternativo da ZuckZap e um lead que já autorizou. Peça a quem cuida do servidor para
fazer a ligação pela Meta falhar por outro motivo que não a autorização (`provider_error`), na inbox **de teste**:

4. Toque em ligar.
   **O que deve acontecer:** aparece "Não foi possível completar a ligação pela linha principal", e o segundo celular não
   toca. Se aparecer só o aviso "Não foi possível completar a ligação.", o servidor não mandou a oferta: anote e avise.
5. Toque em **Cancelar**.
   **O que deve acontecer:** nada foi enviado.
6. Ligue de novo e toque em **Usar número alternativo**.
   **O que deve acontecer:** o segundo celular toca uma vez só, pelo outro número, com som nos dois sentidos.

**Teste 5.3 — Número alternativo da Meta (caixa 2): só testes automáticos**

Não há um segundo número da Meta para testar. Se um dia houver, confira:

1. Na caixa 1 ou na 3, toque em **Usar número alternativo**.
   **O que deve acontecer:** a primeira caixa fecha e abre "Ligação pela Meta". **No iPhone, confira com atenção**: a segunda
   caixa precisa aparecer, e a tela não pode travar.
2. Toque em **Cancelar**; em outra ligação, em **Continuar**.
   **O que deve acontecer:** cancelar não envia nada. Continuar liga ou, sem autorização para esse número, manda o pedido e
   avisa.
3. Com a ZuckZap principal fora do ar, ligue.
   **O que deve acontecer:** aparece "O serviço da linha principal está fora do ar".

**Teste 5.4 — Ligação que chega pelo número alternativo**

1. Com o app aberto, ligue do segundo celular para o número alternativo e atenda.
   **O que deve acontecer:** toca, o som passa nos dois sentidos, e a ligação cai na mesma conversa.
2. Repita com o celular **bloqueado**.
   **O que deve acontecer:** anote o que aconteceu. Nas ligações da ZuckZap, tocar com o app fechado depende de o servidor
   mandar o aviso ao celular.

**Teste 5.5 — Troca de rede em uma ligação do número alternativo da ZuckZap**

1. Ligue pelo número alternativo e, no meio da ligação, troque de Wi-Fi para 4G/5G. Depois repita com uma ligação recebida.
   **O que deve acontecer:** o mesmo do teste 4.12: "Reconectando…", e o som volta nos dois sentidos.

**Teste 5.6 — Outros casos da caixa**

1. Aumente a **letra** do celular ao máximo e abra a caixa 1 com o (i) aberto.
   **O que deve acontecer:** dá para ler tudo e alcançar todos os botões, rolando se for preciso.
2. Toque em ligar e, enquanto espera, **abra outro painel** do app, desses que sobem de baixo da tela.
   **O que deve acontecer:** o painel fecha, e a caixa aparece e funciona. Se não aparecer, espere alguns segundos e ligue de novo: o app não
   pode ficar travado nem ligar sozinho.
3. Com a caixa aberta, **receba uma ligação**; em outra vez, **saia do app** e volte.
   **O que deve acontecer:** a caixa fecha, e nada foi enviado.
4. Toque duas vezes seguidas em **Usar número alternativo**.
   **O que deve acontecer:** sai uma ligação só.
5. Abra a caixa a partir da aba **"Ligações"** e dos detalhes do contato.
   **O que deve acontecer:** o mesmo do topo da conversa.
6. **Só no Android, na primeira ligação depois de instalar o app** (ou depois de tirar a permissão do microfone nos ajustes do
   celular): ligue por uma inbox que vai oferecer o número alternativo e permita o microfone quando o Android perguntar.
   **O que deve acontecer:** depois da permissão, a caixa aparece e funciona.

### Limites conhecidos do número alternativo

- **App recém-aberto, ainda sem a lista de inboxes:** se a resposta ao atender se perder, o app pode encerrar uma ligação em
  que o servidor não gravou o aparelho.
- **Recusa da Meta sem `code`, de um servidor antigo:** aparece só "Não foi possível ligar por esta inbox.".
- **Escolha interrompida, sem aviso:** se chegar uma ligação ou o app sair da frente, a caixa fecha e o app não diz nada.
- **"Pedir autorização" interrompido, com o lead já autorizado:** se a caixa fechar antes de o servidor responder que o lead
  já tinha autorizado, o app não avisa nem liga. O corretor toca em ligar de novo.

### Anote o resultado do número alternativo

| Teste | O que conferir                                            | Passou? | Hora | O que apareceu |
| ----- | --------------------------------------------------------- | ------- | ---- | -------------- |
| 5.0   | Inbox sem alternativo, Meta: ligar e receber              |         |      |                |
| 5.0   | Inbox sem alternativo, ZuckZap: ligar e receber           |         |      |                |
| 5.0   | Inbox sem alternativo: troca de rede                      |         |      |                |
| 5.0   | Inbox sem alternativo: atender com o celular bloqueado    |         |      |                |
| 5.1   | A caixa continua aberta por 10 s, no Android e no iPhone  |         |      |                |
| 5.1   | Caixa 1 e o (i), no claro e no escuro                     |         |      |                |
| 5.1   | Cancelar e tocar fora: nada enviado                       |         |      |                |
| 5.1   | Usar número alternativo: toca uma vez, som nos dois lados |         |      |                |
| 5.1   | Pedir autorização: chega um pedido só                     |         |      |                |
| 5.1   | Já autorizado: liga sem caixa                             |         |      |                |
| 5.2   | Linha principal desconectada                              |         |      |                |
| 5.2   | Linha principal com acesso inválido                       |         |      |                |
| 5.2   | Principal da Meta com falha que não é autorização         |         |      |                |
| 5.3   | Alternativo da Meta: só testes automáticos                | —       | —    | —              |
| 5.4   | Recebida pelo alternativo, app aberto                     |         |      |                |
| 5.4   | Recebida pelo alternativo, celular bloqueado              |         |      |                |
| 5.5   | Troca de rede: ligação feita e ligação recebida           |         |      |                |
| 5.6   | Letra grande                                              |         |      |                |
| 5.6   | Outro painel aberto                                       |         |      |                |
| 5.6   | Ligação que chega e saída do app com a caixa aberta       |         |      |                |
| 5.6   | Toque duplo                                               |         |      |                |
| 5.6   | Pela aba "Ligações" e pelos detalhes do contato           |         |      |                |
| 5.6   | Android: primeira ligação, com o pedido do microfone      |         |      |                |

## Onde fica cada coisa

| O quê                                              | Onde                                                                                                           |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Usuário Expo, project ID                           | Constantes `EAS_OWNER` / `EAS_PROJECT_ID` no `app.config.ts`                                                   |
| `google-services.json`, `GoogleService-Info.plist` | Pasta fora do repositório + variáveis do EAS (tipo arquivo)                                                    |
| Conta de serviço do Firebase (JSON)                | Somente no servidor cw-arqos (`ARQOS_FIREBASE_*`)                                                              |
| Chave APNs `.p8`                                   | Firebase (Cloud Messaging) e servidor cw-arqos (ligações com o app fechado); guarde o original em local seguro |
| Certificados/perfis Apple                          | Gerenciados pelo EAS (`npx eas-cli@latest credentials`)                                                        |
