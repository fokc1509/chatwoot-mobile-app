# Ligações Meta de saída (etapa 3) — desenho

Data: 26/12/2026. Aprovado pelo Felipe em 26/12/2026.

## Intenção

O corretor liga para o cliente de dentro do app, pela inbox com ligação Meta, sem usar o telefone pessoal. A entrada (app aberto e fechado) já funciona e foi testada no iPhone em 26/12.

## Objetivos, não objetivos, o que seria fracasso

- Objetivo: botão "Ligar" na conversa e na Fila de Ligações, com o fluxo de permissão da Meta, igual ao painel web.
- Não objetivo: áudio wzz; saber o instante exato em que o cliente atende (exige servidor); discar sozinho após a permissão.
- Fracasso: ligação de saída acionar a roleta ou a mensagem de não atendida (um `pass` numa chamada de saída faz isso no servidor); chamada presa tocando no cliente sem o corretor saber; liberar o discador do telefone do corretor.

## Restrições

- Só no app (JavaScript); o servidor já tem `connect`. Um pedido de segurança ao servidor (abaixo) não bloqueia o app.
- Sem efeito para quem não tem inbox com ligação Meta nem para as chamadas de voz do app oficial.
- Nunca chamar rota do app oficial para chamada Arqos.

## Caminhos considerados

1. **Espelhar o painel web só no app (escolhido).** Usa o que o servidor já oferece; "em chamada" quando o áudio conecta.
2. Esperar o servidor ganhar aviso de atendimento e estado de permissão antes de construir. Melhor experiência, mas atrasa o teste; fica para depois do primeiro uso.
3. Reaproveitar o fluxo de saída do app oficial trocando só as rotas. Não serve: ele depende de ids e eventos que o servidor Arqos não tem.

## Contrato do servidor (v4.20.2-arqos7.28.0)

- `POST conversations/:display_id/whatsapp_calls/connect` com `{ sdp }` (oferta criada pelo app).
  - 200 `{ call_id, conversation_id, inbox_id, provider: 'meta' }`.
  - 202 `{ permission_required: true, conversation_id, inbox_id }`: o servidor já mandou o pedido de permissão ao cliente.
  - 401 recusa de permissão; 404 conversa não encontrada; 500 sem corpo útil (ligação desligada na inbox, contato sem telefone, erro da Meta).
- Evento `whatsapp_call.answer` `{ call_id, sdp, account_id, conversation_id }` ao usuário que ligou (todos os aparelhos dele).
- Evento `whatsapp_call.terminated` `{ call_id, status, duration, conversation_id, account_id }`.
- Evento `whatsapp_call.permission_update` `{ conversation_id, inbox_id, account_id, status }`, com `status` APPROVED ou DENIED, ao corretor que pediu.
- Encerrar: `POST inboxes/:id/whatsapp_calls/terminate { call_id, device_id }`.
- Estado na conversa (`additional_attributes`): `call_sid`, `call_direction: 'outbound'`, `call_status`, `call_agent_id`, `call_permission_status`.
- Não há aviso de atendimento nem tempo limite de toque no servidor.

## Comportamento do app

1. **Onde aparece.** Botão de ligar no topo da conversa quando a inbox tem ligação Meta (`hasArqosMetaCalling`), o contato tem telefone e não há chamada em curso. Na Fila de Ligações, o "Ligar" do lead reservado inicia a mesma ligação pela conversa do lead; o discador do telefone deixa de ser usado.
2. **Quem pode.** Quem enxerga a conversa, como no web. Recusa do servidor (401) mostra o aviso de permissão já existente.
3. **Ligar.** Microfone e oferta; `connect` (limite de 20 s). Com 200 a chamada entra no estado "Chamando…", com a tela de chamada do app e a chamada de saída registrada no sistema (CallKit/Android) como as do app oficial. A resposta do cliente chega pelo evento `answer`; quando o áudio conecta, a chamada vira "em chamada" e o tempo começa a contar.
4. **Resposta que chega antes do retorno do `connect`** é guardada e aplicada em seguida. Se a resposta trouxer `a=setup:actpass`, o app troca para `active` antes de aplicar (o app oficial faz o mesmo).
5. **Limites.** Sem áudio conectado em 60 s desde o `connect`: o app encerra (`terminate`) e avisa "O cliente não atendeu.". Depois de aplicada a resposta, vale o limite de 20 s da etapa 1 para o áudio conectar.
6. **Encerrar.** Em qualquer momento depois do 200: `terminate`. Antes do retorno do `connect`: o app desiste e, se o retorno chegar com `call_id`, manda `terminate`. `connect` sem resposta (rede, tempo esgotado, 5xx que não seja 500): o app consulta a conversa (até 3 vezes, a cada 3 s) e manda `terminate` se ela mostrar chamada de saída tocando, deste usuário.
7. **Nunca `pass` numa chamada de saída.** Todos os caminhos que hoje passam a vez (botão vermelho antes de conectar, liberar a chamada local ao atender outra, falha ao conectar) mandam `terminate` quando a chamada é de saída. A consulta de pendentes não remove chamada de saída.
8. **Permissão.** Com 202 o app libera o microfone e avisa "Pedido de permissão enviado ao cliente. Você será avisado quando ele autorizar.". Com APPROVED: aviso "O cliente autorizou a ligação. Toque em Ligar." e o botão da conversa fica destacado; o corretor toca de novo. Com DENIED: "O cliente não autorizou a ligação.". O estado de espera vive só enquanto o app está aberto; ao abrir uma conversa, `call_permission_status` da conversa serve de indicação inicial.
9. **Erros.** 500 ou falha: "Não foi possível ligar por esta inbox."; o cliente encerra ou recusa (`terminated` antes de conectar): "A ligação foi encerrada." sem tratar como erro.
10. **Outros aparelhos do mesmo corretor** recebem o evento `answer`; quem não tem aquela chamada de saída local ignora.

## Decisões do Felipe (26/12/2026)

- Não liberar a ligação pelo telefone do corretor: sem discador. Alternativa futura quando a Meta não servir: ligar pela inbox wzz (etapa do áudio wzz).
- Pode ligar quem enxerga a conversa.

## Decisões do Claude

- Sem discagem automática após a permissão; o corretor toca de novo (igual ao web).
- Limite de 60 s de toque no app, já que o servidor não tem.
- Na fila, se a ligação pelo app não for possível, o app mostra o aviso e não abre o discador.
- Troca de `actpass` por `active` na resposta.

## Pedidos ao servidor

- Segurança, agora: `pass` não deve agir em chamada de saída (hoje seguiria a roleta e, no fim da fila, o fluxo de não atendida).
- Depois do primeiro teste, se fizer falta: aviso de atendimento (a Meta manda em `statuses[]`), distinguir "pedido de permissão enviado" de "falhou" no 202, erros estruturados no `connect`, guardar a resposta SDP para recuperação, e considerar o corretor ocupado na roleta durante chamada de saída.

## Em aberto, só o teste resolve

- Se o áudio conecta antes de o cliente atender (o tempo começaria cedo) e se há tom de chamada.
- Se a resposta da Meta é aceita pelo WebRTC do app.
- Status reais de recusa e de não atendimento; chegada da resposta de permissão (telefones com nono dígito).
- Se a inbox da fila tem ligação Meta ligada.
