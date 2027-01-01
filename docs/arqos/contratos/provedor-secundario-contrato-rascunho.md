> **Rascunho superado, guardado só como histórico.** O contrato em vigor é a seção 4 de `docs/superpowers/specs/2026-12-27-provedor-secundario-design.md`, no repositório `cw-arqos`.

# Provedor secundário de ligações: proposta do servidor (rascunho 2)

De: cw-zuckzap (servidor + painel web). Para: cw-mobileapp-dev. 27/12/2026.
Base lida: `cw-arqos` em `origin/develop` (7.32.1). Nada foi construído. Nomes abertos a mudança.

## 1. O que já existe

### Ajuda
- `InboundConversationResolver` acha a conversa pela inbox da config. Se a linha secundária pertence à inbox principal, a ligação de volta cai na conversa aberta do lead sem código novo.
- `StreamProxy` (áudio do painel) já leva o `config_id` no grant. Funciona com duas linhas.
- `accept`, `pass`, `terminate`, `status` e `rtc_offer` acham a conversa por `inbox_id` + `call_id`. O servidor pode descobrir a linha sozinho.
- A Meta recusa o `connect` sem autorização com o código 138006, e nada é discado.
- `ApiError#request_sent?` já separa "não chegou à ZuckZap" de "chegou e não respondeu".

### Atrapalha
- `whatsapp_calling_configs` tem índice único em `inbox_id`, e `Inbox` tem `has_one`.
- Muitos pontos leem `inbox.whatsapp_calling_config` para saber como tratar uma ligação em curso: os dois serviços de saída, `CallCloser`, `RingStepJob`, `HangupUnregisteredCallJob`, `pending`, `RtcBridgeCalls` e o controller inteiro. Todos têm de passar a usar a linha da ligação.
- O webhook da ZuckZap é por inbox (`/webhooks/wzz_calling/:inbox_id`). Com zuck+zuck, ele não sabe qual linha chamou.
- Hoje o `connect` da Meta sem autorização já envia o pedido ao lead, sozinho, e responde 202 mesmo quando esse envio falha. Para o box existir, é preciso parar antes de enviar.
- O estado da autorização é um só por conversa (`call_permission_status`), e o aviso de aprovação procura a conversa por telefone na conta toda, sem olhar inbox nem linha.
- A saída pela Meta não grava `call_provider` na conversa. Pode sobrar `wzz` da ligação anterior.
- Erro da Meta que não seja autorização sai hoje como 500, sem código.
- A conversa guarda uma ligação por vez. Se o lead ligar pela secundária durante uma ligação pela primária, uma sobrescreve a outra. Precisa de proteção.

## 2. Modelo proposto

- Segunda linha na mesma tabela, com a coluna `line` (`primary` | `secondary`) e índice único em `[inbox_id, line]`. `inbox.whatsapp_calling_config` continua sendo a primária.
- Time da roleta, agente padrão e mensagem de não atendida ficam só na primária e valem para as duas linhas.
- `offer_alternate` (booleano) é da inbox e só tem efeito com secundária ativa. Pelo pedido, ele controla o box de "lead não autorizou". Na falha da ZuckZap, basta haver secundária ativa.
- A conversa ganha `call_line`, gravado na discagem e na chegada, e limpo a cada ligação nova.
- O webhook da ZuckZap mantém a URL e escolhe a linha pelo token.
- As vagas do conversor são uma só reserva para todas as linhas (30 hoje), não por linha.

## 3. Contrato

Regra geral: tudo é acréscimo. Cliente que não manda campo novo recebe o comportamento de hoje, para builds e abas antigas continuarem funcionando.

### Item 1: configuração
Em `inbox.whatsapp_calling_config`:
```json
{ "provider": "meta", "enabled": true, "rtc_bridge": false, "offer_alternate": true,
  "secondary": { "provider": "wzz", "enabled": true, "rtc_bridge": true } }
```
- `secondary` é `null` sem linha secundária. Nenhuma credencial aparece aqui.
- `GET whatsapp_calls/rtc_config?line=secondary`: sem `line`, vale a primária. É o único ponto de áudio sem `call_id`, por isso precisa da linha.

### Item 2: discagem
`POST conversations/:id/whatsapp_calls/connect`
```json
{ "line": "primary", "device_id": "...", "sdp": "...", "supports_alternate": true }
```
- `line` ausente = `primary`.
- `sdp` segue obrigatório quando a linha escolhida é Meta, e ignorado na ZuckZap. O cliente sabe o tipo pelo item 1.
- `supports_alternate: true` diz que o cliente sabe mostrar o box. Sem ele, o servidor age como hoje.

Resposta 200: `{ call_id, conversation_id, inbox_id, line, provider, pickup_event }`. `provider` é o da linha usada.

### Item 3: lead não autorizou
Resposta 202:
```json
{ "permission_required": true, "permission_requested": false, "code": "permission_required",
  "line": "primary", "provider": "meta", "conversation_id": 1, "inbox_id": 1,
  "alternate": { "line": "secondary", "provider": "wzz" } }
```
- `alternate` preenchido: nada foi enviado ao lead, e o cliente mostra o box.
- `alternate: null`: o pedido já foi enviado, como hoje, e `permission_requested` diz se o envio deu certo.
- O cliente não decide nada pela configuração: mostra o box só quando `alternate` vem.

"Pedir autorização" vira ação própria: `POST conversations/:id/whatsapp_calls/request_permission` com `{ "line": "primary" }`.
- 200: `{ permission_requested: true, line }`.
- 422: `code` `permission_rate_limited` ou `permission_request_failed`.

"Usar número alternativo" é um `connect` novo com `line: "secondary"`.

### Item 4: falha da ZuckZap
Resposta 422, mantendo `error` em texto para os clientes antigos:
```json
{ "error": "...", "code": "line_disconnected", "dialed": false,
  "line": "primary", "alternate": { "line": "secondary", "provider": "wzz" } }
```

| `code` | HTTP | `dialed` | `alternate` |
|---|---|---|---|
| `line_token_invalid` | 422 | false | sim, se houver |
| `line_disconnected` | 422 | false | sim, se houver |
| `call_in_progress` | 422 | false | nunca |
| `calls_disabled` | 422 | false | nunca |
| `provider_unreachable` | 422 | false | a decidir (pergunta C) |
| `dial_unconfirmed` | 422 | null | nunca: pode ter discado |
| `lines_busy` | 503 | false | nunca (regra 3) |
| `provider_error` | 422 | false | nunca, até o Felipe responder |

O `connect` pela secundária nunca devolve `alternate`.

**Não verificado:** o que a ZuckZap responde no `/call/dial` com token inválido e com o WhatsApp desconectado. A documentação não diz. Pretendo confirmar com uma instância de teste e, se a resposta for ambígua, consultar `/session/status` depois da falha.

### Item 5: secundária Meta
- Com `alternate.provider == "meta"`, o cliente mostra o aviso "será completada pela Meta" antes de discar. Confirmado, manda `connect` com `line: "secondary"` e SDP.
- Lead já autorizado nesse número: a ligação sai (200). Não autorizado: o pedido é enviado na hora e volta 202 com `alternate: null`, porque o agente já confirmou.
- `whatsapp_call.permission_update` ganha `line` e `provider`. A autorização passa a ser guardada por linha.

### Item 6: ligação recebida
- `whatsapp_call.incoming` e `pending`: `inbox_id` da inbox principal, `provider` da linha da ligação e `line`.
- `accept`, `pre_accept`, `pass`, `terminate`, `status`, `stream_grant` e `rtc_offer` não mudam: `inbox_id` + `call_id`.
- Push: `provider: "whatsapp"` e `backend: "arqos"` não mudam. Posso acrescentar `line`, se o app precisar dela antes do `pending`. Diga se precisa.
- A atividade na conversa passa a dizer a linha quando for a secundária.

## 4. Divisão

Aceito a divisão. Acréscimos:
- **Comigo:** o encaminhamento no n8n das ligações e mensagens do número secundário, com backup e OK do Felipe.
- **Com você:** o `connect` com `line` e `supports_alternate`, os boxes, `rtc_config` por linha e a autorização por linha no app.
- **Ordem:** servidor primeiro, só com acréscimos, depois os clientes. Assim o app pode ser testado contra o servidor real.
- **Textos:** você propõe pt-BR e en de cada `code` e dos dois boxes, e eu uso os mesmos na web.

## 5. Perguntas novas para o Felipe (faço por aqui; não repita)

- **A. Número que já é de outra inbox.** Se a secundária de uma inbox for um número que já é de outra caixa, para onde vai quem liga para ele? Sugestão: quem recebeu ligação da primeira inbox por esse número volta para a conversa dela; os outros caem na outra caixa.
- **B. Mensagem de texto no número alternativo.** O lead pode responder escrevendo para ele. A regra 4 fala só de ligação.
- **C. Servidor da ZuckZap fora do ar.** Não é token nem desconexão. Duas linhas ZuckZap ficam no mesmo servidor, então só uma secundária Meta ajudaria.
- **D. Secundária Meta.** O pedido de autorização chega ao lead em outro chat, com outro número, e precisa do template aprovado também nessa conta.

Continua com você a pergunta sobre falha da Meta por outro motivo.

## 6. Ajustes aceitos da cw-mobileapp-dev (rascunho 2; valem sobre o texto acima)

- **a. Builds antigos:** `rtc_config` sem `line` responde sempre pela primária. A secundária só é ativada em produção depois de os aparelhos terem o build novo.
- **b.** `connect` em linha Meta sem `sdp`: 422, `code: line_changed`, `dialed: false`, sem `alternate`. O cliente recarrega a inbox.
- **c.** Falha da Meta que não é autorização: 422, `code: provider_error`. `dialed: false` só quando a Meta respondeu com erro; sem resposta, `dial_unconfirmed` com `dialed: null`.
- **d.** 202 do `connect` pela secundária Meta: `line: secondary`, `alternate: null` e `permission_requested`.
- **e.** `request_permission` 200 devolve `permission_status`: `requested` ou `approved`. `approved` = nada foi enviado, o cliente pode discar. Depende de a consulta de autorização da Meta funcionar nas nossas contas: a confirmar.
- **f. Uma ligação por conversa:**
  - Saída com ligação viva na conversa: 422 `call_in_progress`, sem discar.
  - Entrada com ligação viva: o servidor não sobrescreve. Recusa a segunda no provedor como ocupado e registra na conversa.
  - Ligação "viva" tem prazo (os mesmos da fila: 2 min tocando, 2 h em andamento), para um término perdido não bloquear a conversa.
- **g.** `permission_update` sem `line` = primária.
- Push sem `line`. O app decide pelo `pending`.
- Exibição: `code` conhecido usa a tabela de textos; desconhecido usa `error`; nenhum, aviso genérico.
