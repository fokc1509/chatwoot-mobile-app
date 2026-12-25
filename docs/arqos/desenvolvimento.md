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
| Expo                        | 52     | 57 (57.0.7)                                                |
| React Native                | 0.76.9 | 0.86.0                                                     |
| React                       | 18.3.1 | 19.2.3                                                     |
| Node na máquina de trabalho | —      | 20.19.4+, 22.13+, 24.3+ ou 25+ (exigência do React Native) |
| iPhone                      | —      | iOS 16.4 ou mais novo                                      |
| Android (versão de destino) | 35     | 36; o mínimo segue 24 (Android 7)                          |

**Os builds de desenvolvimento antigos não servem para este ramo.** Eles têm as partes nativas do Expo 52. É preciso
gerar builds novos (seção 3), e só com o OK do Felipe.

O que os builds novos trazem de nativo:

- **Ligações:** o módulo `modules/chatwoot-calls`, WebRTC e Twilio.
- **Permissões no Android:** microfone, tela cheia de chamada, serviço em primeiro plano, Bluetooth e gerenciar
  ligações. A loja do Google pode pedir declarações sobre elas (a conferir na publicação).
- **iPhone em segundo plano:** áudio e VoIP, além dos avisos comuns.

As ligações do app oficial ainda não funcionam com as inboxes da Arqos. O que falta está em
[fase5-ligacoes-apos-upstream.md](fase5-ligacoes-apos-upstream.md).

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
- O Expo 57.0.7 com React Native 0.86.0 tem um defeito de consumo de memória. Está corrigido a partir do Expo 57.0.9
  com React Native 0.86.2. A correção ficou fora deste ramo por decisão e deve entrar antes da publicação.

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
- **iPhone** (exige a conta Apple, no Developer Program, ativa; nenhum build para iPhone físico foi feito ainda):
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

## Onde fica cada coisa

| O quê                                              | Onde                                                          |
| -------------------------------------------------- | ------------------------------------------------------------- |
| Usuário Expo, project ID                           | Constantes `EAS_OWNER` / `EAS_PROJECT_ID` no `app.config.ts`  |
| `google-services.json`, `GoogleService-Info.plist` | Pasta fora do repositório + variáveis do EAS (tipo arquivo)   |
| Conta de serviço do Firebase (JSON)                | Somente no servidor cw-arqos (`ARQOS_FIREBASE_*`)             |
| Chave APNs `.p8`                                   | Firebase (Cloud Messaging); guarde o original em local seguro |
| Certificados/perfis Apple                          | Gerenciados pelo EAS (`npx eas-cli@latest credentials`)       |
