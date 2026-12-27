# Ligações por ZuckZap (wzz) no app — desenho

Data: 26/12/2026. Situação: proposto, aguardando aprovação do Felipe. O contrato do servidor também está proposto (sessão do servidor, `cw-arqos`: `docs/superpowers/specs/2026-12-26-conversor-webrtc-wzz-design.md`); se ele mudar, este desenho muda junto.

## Para que serve

O Felipe quer que uma inbox API com ligação por ZuckZap funcione no app como a Meta já funciona: pouco uso no Atendimento hoje, importante no Relacionamento. É também a base de áudio para a etapa seguinte (inbox Meta com linha ZuckZap acoplada).

## Objetivos

- Receber e atender ligação wzz com o app aberto, com áudio nos dois sentidos.
- Iniciar ligação wzz pela conversa e pela fila, com o contador começando quando o contato atende.
- Passar, recusar e encerrar como na Meta.
- Modo de laboratório na variante de desenvolvimento: forçar retransmissão (relay) e ver RTT, perda, jitter e tipo de rota.

## Fora desta etapa

- Tocar com o app fechado ou suspenso (o servidor ainda não manda push de ligação para wzz).
- Troca de rede no meio da ligação (reoferta): segunda etapa.
- Linha ZuckZap acoplada a inbox Meta; coexistência; Call SDK da ZuckZap; vídeo.
- Áudio PCM no app: linha wzz sem conversor continua ignorada pelo app.

## O que não pode acontecer

- Regressão nas ligações pela Meta (os arquivos são compartilhados).
- Chamada atendida ficar aberta sem áudio e sem ser encerrada.
- Derrubar a ligação do cliente por falha anterior ao atendimento (vale a regra da Meta: antes de assumir, `pass`).
- Oferta enviada sem candidato de retransmissão, ou queda para o STUN do Google em wzz.

## Abordagens consideradas

1. **Conversor no servidor, app reaproveita o motor WebRTC (escolhida).** Mudança pequena no app, um motor de áudio só, painel web intacto. Depende de um serviço novo no servidor e de TURN.
2. **Áudio PCM nativo no app.** Não depende do servidor, mas exige captura, reprodução, cancelamento de eco e buffer próprios em iOS e Android, e um segundo motor de áudio convivendo com CallKit/Telecom. Fica como plano B se o protótipo do conversor reprovar.
3. **Call SDK da ZuckZap.** WebRTC de verdade, mas só para navegador, em Beta, com serviço de mídia por linha e migração obrigatória do painel. Descartado por ora.

Decisão do Felipe em 26/12/2026: seguir pela 1, começando por protótipo.

## Contrato usado pelo app (proposto pelo servidor)

As regras finais estão em "Contract amendments", no [plano](../plans/2026-12-26-arqos-ligacoes-zuckzap.md), e na Etapa 4 de [fase5-ligacoes-apos-upstream.md](../../arqos/fase5-ligacoes-apos-upstream.md); valem sobre o texto abaixo.

- `GET inboxes/:id/whatsapp_calls/rtc_config` → `{ enabled, ice_servers, expires_at }`. `enabled: false`: o app ignora chamadas wzz dessa inbox. `enabled: true` com lista vazia: erro.
- `POST inboxes/:id/whatsapp_calls/rtc_offer { call_id, sdp, device_id, offer_id }` → `200 { call_id, sdp, offer_id }`. Finais: 404, 409, 422. Repetíveis com o mesmo `offer_id` (até 2 vezes): 502 e tempo esgotado.
- **Entrada:** `whatsapp_call.incoming` (provider `wzz`, sem sdp) → `rtc_config` → usuário atende → `createOffer` → `rtc_offer` → aplica a resposta → `accept { call_id, device_id }` quando a conexão chega a `connected` ou 3 s depois da resposta, o que vier antes. `accept` responde `{ rtc: "active" }` ou `{ rtc: "none" }`; com `none`, novo `rtc_offer` com `offer_id` novo, e `terminate` se falhar. Sem `pre_accept`.
- **Saída:** `rtc_config` → `createOffer` → `connect` sem sdp → `{ call_id, provider: 'wzz', pickup_event: true }` → `rtc_offer` → aplica a resposta → `whatsapp_call.accepted`. Sem etapa de permissão e sem `whatsapp_call.answer`.
- **Fim:** `terminate` e `whatsapp_call.terminated` como hoje. `pending` lista wzz; entradas com direção de saída são ignoradas.

## Como o app muda

- **Tipos e mapeamento** (`src/services/voice/arqos`): a chamada ganha o modo de mídia (`meta` ou `wzz`); eventos wzz deixam de ser descartados quando a inbox tem conversor.
- **Serviço**: `rtcConfig` (com cache até `expires_at`) e `rtcOffer` (com `offer_id` e repetição).
- **Negociação wzz** (módulo novo): a sequência de entrada e a de saída acima, separadas do fluxo da Meta para não mexer nele.
- **Motor WebRTC**: recebe `ice_servers` por chamada; em wzz só encerra a coleta de candidatos com um candidato de retransmissão; aceita `iceTransportPolicy: 'relay'`.
- **Salvaguardas**, mapeadas da Meta:
  - falha antes do `accept` → `pass`; depois → `terminate`;
  - resposta perdida do `accept` → consulta da conversa; `in-progress` com este usuário conta como assumida;
  - vigia de áudio de 20 s contado a partir do `accept` (o conversor espera 30 s);
  - saída: sempre `terminate`, nunca `pass`; consultas de chamada pendente em 0/5/15/45 s;
  - contador da saída: conexão pronta e `accepted`, com a consulta da conversa como plano B.
- **Seletores e botão**: "tem ligação Arqos" passa a valer para Meta ou wzz com conversor; o que é só da Meta (push VoIP, etapa de permissão) continua preso à Meta. O aviso de tela cheia do Android vale para os dois.
- **Depuração** (variante de desenvolvimento): chave de relay forçado e estatísticas (RTT, perda, jitter, par de candidatos) no registro e na tela de depuração.

## Testes

- Jest para mapeamento, serviço, negociação (ordem das chamadas, repetição, `rtc: none`, falhas antes e depois do `accept`), seletores e regra de coleta de candidatos. As especificações que hoje afirmam que wzz é ignorado mudam.
- Toda a suíte da Meta continua passando sem alteração de comportamento.
- No aparelho, iPhone e Android, contra o laboratório do servidor (Chatwoot descartável, sem credenciais de push): receber, atender, iniciar, encerrar dos dois lados, passar, áudio em Wi-Fi e em 4G com relay forçado.

## Dependências e riscos

- Só começa depois de o Felipe aprovar o plano do servidor; o teste exige o laboratório dele e uma build nova de desenvolvimento (cada um com OK do Felipe).
- O plano B do contador na saída depende do tratamento de `v1.call.accept` publicado no servidor.
- Qualidade em rede móvel só se conhece no protótipo; se reprovar, reavaliar a abordagem 2.

## Deixado para quem implementa

Nomes internos, divisão exata dos arquivos e o formato da tela de depuração, seguindo os padrões do código Arqos existente.
