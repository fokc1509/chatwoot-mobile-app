# Provedor secundário de ligações no app: desenho

Data: 27/12/2026. Estado: construído no app, no ramo `feat/arqos-provedor-secundario`. O contrato em vigor é a seção 4 do
desenho do servidor (veja "Contrato com o servidor"). Falta o Felipe aprovar os textos do app.

## O que o Felipe pediu

Nas configurações de chamadas da inbox haverá um "provedor secundário" (ZuckZap ou Meta; pode ser do
mesmo tipo do primário, com outro número). No uso:

- Primário Meta e o lead ainda não autorizou ligações: box "O lead ainda não autorizou ligações:
  deseja pedir autorização ou usar número alternativo?", com um (i) que explica o número alternativo.
  O box é uma opção da inbox; desligada, vale o comportamento de hoje.
- Primário ZuckZap que falha por token ou por WhatsApp desconectado: oferecer a ligação pelo número
  alternativo.
- Número alternativo pela Meta: avisar que a ligação será completada pela Meta e precisa de
  autorização do lead, e perguntar se continua.

Regras respondidas por ele em 27/12: lead já autorizado liga direto pela Meta, sem box; primário
ZuckZap com secundário Meta só oferece a alternativa na falha por token ou desconexão; todas as
linhas ocupadas só avisa; se o lead retornar para o número alternativo, a ligação cai na mesma
conversa.

## Por que

Hoje o corretor que liga pela Meta fica parado enquanto o lead não autoriza. O número alternativo
deixa a ligação sair na hora, e tudo continua registrado na mesma conversa.

## Objetivos e limites

- Objetivo: os três boxes no app, a discagem pela linha escolhida e o atendimento de ligação que
  chega pelo número alternativo, iguais ao painel web em regra e em texto.
- Fora desta fase no app: a tela de configuração do provedor secundário (fica no painel web) e
  mensagens de texto pelo número alternativo.
- Não pode acontecer: mudar o comportamento de inbox sem secundária; discar duas vezes; enviar pedido
  de autorização ao lead sem o corretor escolher; mostrar o box quando a opção da inbox está desligada.

## Caminhos considerados

1. **O servidor decide, o app só mostra (escolhido).** O app manda `supports_alternate: true` no
   `connect`; o box só aparece quando a resposta traz `alternate`. A regra fica num lugar só e a web
   e o app não divergem. Custo: depende de o servidor sair primeiro.
2. O app decide pela configuração da inbox. Funciona sem servidor novo para parte dos casos, mas
   duplica a regra em três lugares e erra quando a configuração no aparelho está velha.
3. Tela de escolha de linha antes de toda ligação. Simples, mas contraria o pedido: o corretor só
   deve ver a alternativa quando a principal não serve.

## Contrato com o servidor

O contrato em vigor é a seção 4 do desenho do servidor,
`docs/superpowers/specs/2026-12-27-provedor-secundario-design.md` no repositório `cw-arqos`. O arquivo
`docs/arqos/contratos/provedor-secundario-contrato-rascunho.md` é só histórico. Os textos estão em
`docs/arqos/contratos/provedor-secundario-textos.md`. Resumo do que o app usa:

- `connect` com `line` (`primary` | `secondary`), `device_id`, `supports_alternate: true` e, em linha
  Meta, `sdp`. A resposta 200 traz `line` e `provider` da linha usada.
- 202 com `alternate: { line, provider }`: nada foi enviado ao lead; o app mostra o box 1.
  202 com `alternate: null`: o pedido já foi enviado, como hoje.
- `POST conversations/:id/whatsapp_calls/request_permission { line }` → `permission_status`
  `requested` (caso normal) ou `approved` (o app disca em seguida).
- 422 com `code`, `dialed` e `alternate` na falha da linha; `alternate` preenchido só em
  `line_token_invalid`, `line_disconnected`, com secundária Meta em `provider_unreachable` e, quando o
  servidor decide, em `provider_error` (falha da Meta que não é autorização; decisão de 27/12).
- `incoming`, `pending` e `permission_update` ganham `line`; ausente vale `primary`.
- `rtc_config?line=`; os demais pedidos de uma ligação seguem com `inbox_id` + `call_id`.

Atualização de 27/12 13:09 (sessão do servidor):

- Modelo definido pelo Felipe às 13:36 (substitui o anterior): a linha alternativa é um número novo,
  cadastrado dentro da própria caixa, e pertence só a ela. Para o app continua
  `secondary: { provider, enabled, rtc_bridge } | null`.
- Duas fases. Fase 1 (este desenho): só ligações. Fase 2, em outro plano: mensagens pela linha
  alternativa (linha em cada mensagem e escolha da linha na resposta); não construir ainda.
- 202 com `alternate: null` e `permission_requested: false`: o envio do pedido falhou; o app não
  mostra "pedido enviado", mostra o aviso de `permission_request_failed`.
- A Meta limita a um pedido de autorização por 24 h: `permission_rate_limited` é caso comum.
- Token inválido da ZuckZap confirmado (HTTP 401 → `line_token_invalid`); WhatsApp desconectado
  ainda não observado.

## Como o app fica

- **Linha da ligação.** Cada ligação no app passa a ter `line`. A discagem começa sempre pela
  primária; a secundária só é usada depois de o corretor escolher num box.
- **Box 1 (lead não autorizou).** Aparece no 202 com `alternate`. "Pedir autorização" chama
  `request_permission` e mostra o aviso de pedido enviado (ou disca, se já aprovado). "Usar número
  alternativo" disca pela secundária; se ela for Meta, passa antes pelo box 2. O (i) abre o texto
  explicativo, com a variante conforme o tipo da alternativa.
- **Box 2 (alternativa pela Meta).** "Continuar" disca pela secundária com SDP; se o lead não
  autorizou nesse número, o servidor já envia o pedido e o app mostra o aviso de hoje.
- **Box 3 (linha principal falhou, ZuckZap ou Meta).** Aparece no 422 com `alternate`. Título conforme o
  `code`. "Usar número alternativo" disca pela secundária (pelo box 2, se for Meta).
- **Avisos.** `code` conhecido usa o texto do app; desconhecido usa o `error` do servidor; sem os
  dois, o aviso genérico de hoje. `line_changed` avisa e recarrega a inbox.
- **Conversor por linha.** O estado do conversor passa a ser guardado por conta + inbox + linha, e
  `rtc_config` é pedido com a linha da ligação. O registro do aparelho para tocar e o aviso de tela
  cheia consideram as duas linhas.
- **Ligação recebida pelo número alternativo.** Entra pelo mesmo caminho de hoje; o app escolhe o
  fluxo de áudio pelo `provider` do item e pede o conversor com a `line` dele.
- **Autorização por linha.** O estado de autorização e os avisos de aprovada ou negada passam a ser
  por conversa + linha.
- **Fila de ligações e outros pontos de discagem** usam o mesmo fluxo, então os boxes valem neles.
- **Aparência.** Os boxes seguem o padrão dos diálogos do app, em modo claro e escuro.

## Decisões minhas (o Felipe pode mudar)

- Fechar um box sem escolher não envia nada e não disca.
- A reconexão na troca de rede vale para a ligação pela secundária do mesmo jeito.

## Decisões do Felipe em 27/12

- Falha da Meta por outro motivo que não autorização: oferece a alternativa no box 3, com título
  próprio, quando o servidor manda a oferta; sem ela, só avisa. O app não deduz a oferta.
- Aviso depois de pedir autorização: fica o texto de hoje (`PERMISSION_REQUESTED`).
- Nome do (i) para o leitor de tela: "Sobre o número alternativo", aprovado.

## Em aberto

- Aprovação explícita do Felipe para o conjunto dos textos dos boxes.
- Respondido pelo Felipe em 27/12 (via sessão do servidor): com o servidor da ZuckZap fora do ar (`provider_unreachable`) a alternativa só é oferecida
  quando é Meta, com título próprio no box 3; secundária Meta aprovada como no contrato.
- Mensagem de texto pelo número alternativo: fase 2.
- O que a ZuckZap responde com token inválido ou WhatsApp desconectado (a sessão do servidor vai
  testar); disso depende reconhecer esses dois casos.
- A secundária só é ativada em produção depois que os aparelhos tiverem o build novo: um build antigo
  não atende ligação recebida pela secundária.

## Teste

Testes automáticos contra o contrato em cada combinação (meta+zuck, zuck+zuck, zuck+meta, meta+meta,
sem secundária, opção do box desligada, servidor antigo que ignora os campos novos). Em aparelho,
quando o servidor tiver uma inbox de teste com secundária.
