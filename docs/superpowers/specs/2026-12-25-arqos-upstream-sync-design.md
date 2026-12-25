# Atualização do fork para o app oficial do Chatwoot — design

Data: 2026-12-25 · Aprovado pelo Felipe em 25/12/2026 (caminho A; templates da Arqos no lugar dos do oficial).

## Intenção

O fork parte do app oficial 4.4.0 (commit `3c5c307d`, 17/03/2026). O oficial está na 4.11.7 (`upstream/develop`, 124
commits, Expo 57, React Native 0.86, React 19) e já traz ligações de voz no celular (Twilio e WhatsApp por WebRTC,
CallKit, toque com tela bloqueada, push VoIP), que são quase toda a fase 5 do roteiro. Atualizar antes de construir a
fase 5 evita refazer do zero o que o oficial já tem e alinha o app com o servidor (`v4.20.2-arqos7.27.4`).

## Objetivos

1. Ramo `feat/arqos-upstream-sync` com `upstream/develop` juntado a `feat/arqos-acoes` num merge único.
2. Tudo o que as fases 1 a 4 e o complemento de 25/12 entregaram continua funcionando igual.
3. Verificação sem aparelho passando: Jest, tipos, lint, `expo-doctor`, `expo prebuild` e empacotamento do JavaScript
   para Android e iOS.
4. Relatório do que sobra da fase 5 (ligações com wzz/Meta e roleta da Arqos) depois do merge.

## Não-objetivos

- Adaptar as ligações do oficial à Arqos (é o novo escopo da fase 5, decidido depois do relatório).
- Gerar builds no EAS, enviar ao GitHub, publicar, mexer no servidor. Builds novos só com OK do Felipe.
- Teste em aparelho (decisão do Felipe de 25/12/2026).
- Apagar código do oficial que a Arqos não usa.

## Anti-objetivos

- Perder comportamento da Arqos em silêncio num conflito resolvido "pelo lado do oficial".
- Reverter correções do oficial num conflito resolvido "pelo nosso lado".
- Identidade do Chatwoot (nome, ícone, `com.chatwoot.app`, scheme `chatwootapp`, projeto EAS do Chatwoot) vazando
  para o app da Arqos.
- Dois caminhos de template visíveis ao mesmo tempo para o corretor.
- Mudança que quebre o push do app Arqos (`app_id` próprio) ou exija mexer nas chaves globais de Firebase do servidor.

## Abordagens

- **A — merge único de `upstream/develop` num ramo novo (escolhida pelo Felipe).** Conflitos resolvidos uma vez
  (24 arquivos, cerca de 55 trechos na simulação), histórico e PRs #1 e #2 preservados.
- B — rebase dos ramos empilhados sobre o oficial. Reescreve ramos já enviados e repete conflitos commit a commit.
- C — partir do oficial e portar as fases de novo. Refaz trabalho já revisado.

## Regras de resolução

1. **Estrutura do oficial, comportamento da Arqos.** Onde os dois lados mudaram o mesmo trecho, parte-se da versão do
   oficial e reaplica-se por cima o que a Arqos acrescentou. Nenhuma das duas metades some.
2. **Identidade e configuração: Arqos.** `app.config.ts` e `appVariant.ts` mantêm nome "Arqos Atendimento" e variante
   dev, identificadores `br.com.arqos.atendimento[.dev]`, schemes `arqosatendimento[-dev]`, `EAS_PROJECT_ID`/`EAS_OWNER`
   da Arqos, ícones da Arqos, servidor padrão `https://atendimento.arqos.online`, pt-BR como idioma inicial, arquivos
   do Firebase por variável de ambiente. Plugins, permissões e modos de segundo plano novos do oficial (WebRTC, VoIP,
   canais de notificação, módulo `modules/chatwoot-calls`) entram.
3. **`eas.json`: perfis da Arqos** (`development`, `development-simulator`, `preview`, `production`), com o que o
   oficial exigir de novo.
4. **Dependências: versões do oficial.** O `package.json` do oficial é a base; somam-se só as dependências e
   `overrides` que a Arqos acrescentou e ainda forem necessários (por exemplo `expo-dev-client`; a fixação
   `@expo/cli>tar: 6.2.1` só se o problema ainda existir no Expo 57). `pnpm-lock.yaml` é regenerado, não mesclado.
5. **Templates: os da Arqos.** A tela e o envio da fase 3 (pelo n8n, igual à web da Arqos) continuam sendo o único
   caminho visível. A entrada "WhatsApp templates" do oficial no menu de anexos e a folha `WhatsAppTemplatesList`
   deixam de ser oferecidas; o código do oficial fica no repositório, intocado, atrás de uma única constante
   (`ARQOS_HIDE_UPSTREAM_TEMPLATES`, valor fixo `true`) para os próximos merges.
6. **Ligações do oficial: entram como estão.** Só aparecem quando a inbox informa `voiceEnabled`; nada é adaptado
   nem escondido. Não podem interferir na aba "Ligações" da Arqos (a Fila de Ligações), que continua igual.
7. **Login:** o que o oficial acrescentou (verificação de aparelho por código, MFA, redefinição de senha) entra; o
   servidor padrão da Arqos e o preparo do SSO da Arqos permanecem.
8. **Traduções:** `en.json` é união dos dois lados; `pt_BR.json` mantém todas as chaves da Arqos e recebe as do oficial.

## O que precisa continuar funcionando (lista de conferência)

- Fase 1: identidade e variantes; abre em português no servidor da Arqos; registro de push com `app_id` do app;
  preparo do SSO.
- Fase 2: aba "Ligações" só para quem tem acesso; fila, filtros, reservar, ligar pelo discador, puxar, liberar,
  resumo; selo de motivo.
- Fase 3: botão "Templates" na conversa conforme a permissão da inbox; escolha, preenchimento e envio pelo n8n;
  imagens de `waba-images`; erros em português.
- Fase 4 e complemento: botões do follow-up clicáveis com seus modais; menus de ações das inboxes comerciais
  (Descartar, Adiar, Mover p/ IA, Agendar visita, Aguardando lançamento, Retomar) no cabeçalho, na tela de ações e no
  menu da lista; faixa Aprovar/Negar; `AttendanceFlowProvider` em volta do navegador.
- Inboxes não comerciais: comportamento do oficial.

## Verificação

- `pnpm install` limpo com o lockfile regenerado.
- `pnpm test`: todas as suítes da Arqos (616 testes em 25/12) e as do oficial passando.
- `pnpm exec tsc --noEmit` e `pnpm lint`: sem erro que o `upstream/develop` puro não tenha (medir a linha de base no
  oficial antes).
- `npx expo-doctor`; `npx expo prebuild --clean` para Android e iOS com `APP_VARIANT` de desenvolvimento e de
  produção (em diretório descartável ou com `android/`/`ios/` fora do commit); conferir no resultado os
  identificadores, nomes e schemes da Arqos.
- `npx expo export` (ou equivalente) para Android e iOS, para pegar erro de importação que o Jest não vê.

## Restrições

- Trabalhar só em `~/dev/cw-mobileapp`, ramo `feat/arqos-upstream-sync`. Nada de push, PR, build no EAS ou
  credenciais.
- Os builds de desenvolvimento atuais (Expo 52) deixam de servir para este ramo.
- O `CLAUDE.md` do repositório mantém as regras da Arqos; o que o oficial tiver mudado nesse arquivo entra abaixo delas.

## Fica com quem constrói

- A resolução trecho a trecho, seguindo as regras acima.
- Adaptar o código da Arqos a APIs que mudaram no oficial (React 19, navegação, tema, componentes renomeados).
- Onde exatamente fica a constante que esconde os templates do oficial.

## Relatório da fase 5 (objetivo 4)

Documento `docs/arqos/fase5-ligacoes-apos-upstream.md`: o que o oficial entrega (fluxos, provedores, push VoIP,
requisitos nativos), o que o servidor `v4.20.2-arqos7.27.4` oferece do lado dele, o que a Arqos faz diferente (wzz,
roleta de 15 segundos, toque simultâneo na web, discador como reserva) e a lista do que falta, com o que depende de
servidor, de conta Apple e de build.
