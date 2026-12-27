# Fase 5 (ligações no app): o que falta depois da atualização

Data: 25/12/2026; situação atualizada em 27/12/2026. A fase 5 é o corretor receber e fazer ligações dentro do app Arqos Atendimento.

**Resumo:** o app oficial 4.11.7, já juntado ao nosso, traz as telas de ligação, o toque com celular bloqueado e o
áudio. Mas ele fala com o sistema de ligações do Chatwoot, e a Arqos usa outro, feito em casa. A etapa 1 ligou as telas
prontas ao nosso servidor para **receber ligações da Meta com o app aberto**, e a etapa 2, para **tocar com o app
fechado**: as duas passaram no teste no iPhone. A etapa 3, **ligar para o cliente**, está pronta no app e espera um build
novo e o teste. A etapa 4, **ligações pela ZuckZap (wzz)** com o app aberto, foi testada no laboratório, em um
iPhone; a troca de rede no meio dessas ligações está pronta no app e falta testar no aparelho. A etapa 5, **ligar pelo
número alternativo da inbox**, está pronta no app e ainda não foi testada em aparelho. Depois falta validar no Android.

## Situação em 27/12/2026

| Etapa                             | Situação                                                                                         |
| --------------------------------- | ------------------------------------------------------------------------------------------------ |
| 1. Receber pela Meta, app aberto  | **Testada no iPhone em 26/12/2026: todos os itens passaram**                                     |
| 2. Receber pela Meta, app fechado | **Testada no iPhone em 26/12/2026: funcionou.** Os ajustes feitos depois entram no próximo build |
| 3. Ligar para o cliente pela Meta | Pronta no app; **faltam o build e o teste no aparelho**                                          |
| 4. ZuckZap (wzz), app aberto      | **Testada no laboratório, no iPhone, em 26/12/2026**; falta o Android                            |
| 4. Troca de rede na ligação wzz   | Pronta no app; **falta testar no aparelho**                                                      |
| 5. Número alternativo da inbox    | Pronta no app, só com testes automáticos; **faltam o servidor, o build e o teste no aparelho**   |
| Demais                            | Não começadas; veja "Etapas que faltam"                                                          |

### Etapa 1: app aberto

Cobre receber ligações da **Meta** com o app **aberto**, no ramo `feat/arqos-ligacoes-meta`, sem mudança no servidor nem
nas partes nativas. O roteiro e o resultado estão em
[desenvolvimento.md](desenvolvimento.md#ligações-pela-meta-teste-no-aparelho). O teste achou um problema no servidor, já
passado à equipe dele: no fim da fila, sem ninguém atender e sem mensagem de não atendida configurada, a ligação não é
encerrada para quem ligou.

O que a etapa 1 faz:

- toca no app na vez do corretor e para quando a vez acaba, o cliente desiste ou outra pessoa atende;
- atende, com mudo e viva-voz, e desliga;
- passa a ligação ao próximo: o botão diz "Recusar" se a conversa é do corretor e "Passar" nos outros casos;
- para de tocar poucos segundos depois de o corretor atender no painel web, porque o app consulta o servidor enquanto toca;
- pede o microfone ao abrir o app, e não na hora de atender.

**Quando algo falha ao atender:** quando o corretor atende e a resposta do servidor não chega, o app tira a ligação da
tela, consulta a conversa (até 3 vezes, a cada 3 s) e só a encerra se o servidor mostrar que ela ficou com ele. Erro
antes de tomar a ligação passa a vez; som que não conecta em 20 s encerra a ligação.

### Etapa 2: app fechado

O app toca, atende e recusa com o app fechado ou o celular bloqueado; testado no iPhone em 26/12/2026. O roteiro está em
[desenvolvimento.md](desenvolvimento.md#ligações-pela-meta-com-o-app-fechado-teste-no-aparelho).

O que a etapa 2 faz no app:

- registra o celular para receber o aviso de ligação, também para as inboxes da Arqos com ligação pela Meta;
- toca com o app fechado ou o celular bloqueado, pelo tempo da vez (15 ou 10 segundos), e para sozinho;
- ao atender, busca a ligação no servidor e conecta o som; se ela já não estiver disponível, avisa e fecha a tela;
- ao recusar pela tela do sistema, passa a ligação ao próximo;
- para de tocar quando o servidor avisa que a ligação foi atendida, passou ou terminou;
- mostra em português, com o nome Arqos Atendimento, os textos das telas nativas.

**Ajustes feitos depois do teste** (ramo `feat/arqos-ligacoes-ajustes`, ainda não conferidos em aparelho):

- a tela do iPhone não deve mais piscar, nem deixar uma ligação a mais nos Recentes, quando a ligação acaba tocando;
- ligação de outra conta avisa "Esta ligação é de outra conta. Troque de conta para atender.", uma vez só;
- atender durante outro atendimento pede para aguardar;
- atender que falhou aparece como falha na tela do iPhone, e não como atendida em outro aparelho;
- qualquer erro do serviço entre o app e o servidor ao atender é tratado como "sem resposta", e o app confere a ligação.

### Etapa 3: ligar para o cliente

Pronta no app, no ramo `feat/arqos-ligacoes-ajustes`, sem mudança nas partes nativas. **Ainda não rodou em aparelho.** O
roteiro está em [desenvolvimento.md](desenvolvimento.md#ligar-para-o-cliente-pela-meta-teste-no-aparelho).

O que a etapa 3 faz:

- liga pelo número oficial a partir do topo da conversa, dos detalhes do contato e da aba "Ligações";
- se o cliente ainda não autorizou, o servidor manda o pedido a ele, e o app avisa quando ele responde; o corretor toca
  em ligar de novo;
- o telefone no topo da conversa fica verde quando o cliente autorizou;
- encerra sozinho se o cliente não atender em 60 segundos (com o servidor antigo, se o som não conectar nesse tempo);
- começa a contar o tempo quando o cliente atende, se o servidor avisar. **Pronto no app, esperando o servidor**, que
  precisa mandar `pickup_event: true` na resposta de `connect` e o evento `whatsapp_call.accepted`. Se o evento se
  perder, o app descobre consultando a conversa. Com o servidor antigo, o tempo começa quando o som conecta, como no
  teste em aparelho. Nomes em `src/services/voice/arqos/arqosPickupContract.ts`;
- se o servidor não confirmar o fim da ligação, confere e tenta encerrar de novo: na hora e aos 5, 15 e 45 segundos;
- encerra na hora uma ligação que o servidor tenha feito por outro provedor (wzz) e avisa que não foi possível ligar;
- não faz outra ligação para o mesmo contato enquanto a anterior ainda está sendo encerrada; pede para aguardar.

**Decisões tomadas em 26/12/2026:**

- **sem discador:** o "Ligar" da fila não abre mais o telefone do corretor. Se a ligação pelo app não for possível, ele só
  avisa. No futuro, a alternativa será ligar pela inbox wzz;
- pode ligar quem enxerga a conversa.

**O que só o teste responde:** se o tempo começa a contar antes de o cliente atender (**começa**, visto no aparelho; por
isso o aviso acima), se o corretor ouve o som de chamada, se os limites de tempo do app estão bons e se a inbox da fila tem
ligação pela Meta.

### Etapa 4: ligações pela ZuckZap (wzz)

Pronta no app em 26/12/2026, no ramo `feat/arqos-ligacoes-zuckzap`, sem mudança nas partes nativas. **A ligação
foi testada no laboratório, em um iPhone, em 26/12/2026.** No Android, ainda não. O roteiro está em
[desenvolvimento.md](desenvolvimento.md#ligações-por-zuckzap-laboratório) e o desenho, em
[2026-12-26-arqos-ligacoes-zuckzap-design.md](../superpowers/specs/2026-12-26-arqos-ligacoes-zuckzap-design.md).

O que a etapa 4 faz, com o app aberto:

- toca, atende, passa e encerra ligações da ZuckZap, nas mesmas telas da Meta;
- liga pela conversa, pelos detalhes do contato e pela Fila; o tempo só conta quando o contato atende;
- mostra o texto do servidor quando a ZuckZap recusa a ligação;
- ignora a linha sem conversor: não toca e não mostra o botão;
- nas versões de desenvolvimento, mostra as medidas da ligação e permite forçar a retransmissão;
- mantém a ligação em uma troca de rede ou queda curta (veja abaixo).

**Troca de rede no meio da ligação: pronta no app; falta testar no aparelho.** Está no ramo
`feat/arqos-ligacoes-zuckzap-rede`, sem mudança nas partes nativas, e o desenho, em
[2026-12-26-arqos-ligacoes-zuckzap-troca-de-rede-design.md](../superpowers/specs/2026-12-26-arqos-ligacoes-zuckzap-troca-de-rede-design.md).
Vale para a ligação já atendida e para a de saída que ainda chama. O app mostra "Reconectando…", refaz a conexão do som e
mantém o mudo, o viva-voz e o tempo. Se não conseguir em 20 s, encerra e avisa "A ligação caiu por falta de conexão.". As
ligações da Meta não mudam.

**Do que depende:**

- **do conversor**, a peça do servidor que traduz o áudio da ZuckZap para WebRTC, com TURN. Ele **ainda não está publicado
  em produção**: lá, `rtc_config` e `rtc_offer` respondem 404, e o app ignora a ZuckZap. O som das ligações da ZuckZap no app,
  e com ele toda esta etapa, só pode ser testado no laboratório, que é um Chatwoot descartável;
- **do aviso de que o contato atendeu:** já está em produção. O PR #193 do servidor foi integrado, e a versão
  `v4.20.2-arqos7.30.0` manda `pickup_event` e `whatsapp_call.accepted` nas ligações da ZuckZap. Se o aviso se perder, o app
  descobre consultando a situação da ligação;
- **de o servidor gravar qual aparelho atendeu** (`call_device_id`). Sem isso, uma resposta perdida ao atender fecha a tela
  no app, e o contato fica em silêncio até o conversor desligar, em cerca de 30 segundos;
- de um build novo, com OK do dono.

#### Contrato combinado com o servidor

Vale esta versão; onde o desenho divergir, ele está desatualizado. Os endereços ficam dentro da conta.

| Pedido                                                                                      | Resposta                                                                                                  |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `GET inboxes/:id/whatsapp_calls/rtc_config`                                                 | `{ enabled, ice_servers, expires_at }`. Com `enabled: false` ou 404, o app ignora a inbox na wzz          |
| `POST inboxes/:id/whatsapp_calls/rtc_offer`, com `call_id`, `sdp`, `device_id` e `offer_id` | `{ call_id, sdp, offer_id }`. O `device_id` é obrigatório                                                 |
| `POST inboxes/:id/whatsapp_calls/accept`, com `call_id` e `device_id`                       | `{ rtc: "active" }`, ou `{ rtc: "none" }` se falta conectar o som                                         |
| `POST conversations/:id/whatsapp_calls/connect`, sem `sdp`                                  | `{ call_id, conversation_id, inbox_id, provider: "wzz", pickup_event: true }`; 422 traz o texto da recusa |
| `GET inboxes/:id/whatsapp_calls/status?call_id=…`                                           | `{ state }`: `calling`, `ringing`, `connecting`, `active` (atendida) ou `ended`                           |

- **Receber:** aviso `whatsapp_call.incoming` → `rtc_config` → o corretor atende → `rtc_offer` → `accept`. O `accept` sai
  quando o som conecta, 3 s depois da resposta do `rtc_offer` ou 1 s antes do fim da vez, o que vier primeiro.
- **Sem conversor:** o app guarda essa resposta por 2 horas, para cada conta e inbox, até sair da conta ou fechar o app. Só
  depois pergunta de novo.
- **Pouco tempo de vez:** o `rtc_offer` não segura a vez. Se faltarem menos de 4 s, o app manda o `accept` primeiro e conecta
  o som depois. Se já tinha mandado uma oferta e ainda não teve resposta, repete a mesma, com o mesmo `offer_id` e o mesmo SDP.
  Um `offer_id` novo só vai com uma conexão nova, depois de fechar a antiga.
- **Ligar:** `rtc_config` → `connect` → `rtc_offer` → aviso `whatsapp_call.accepted`. Como reserva, o app consulta `status` a
  cada 4 s, só depois de aplicar a resposta do `rtc_offer`; antes disso, o `status` pode dizer `ended` sem a ligação ter
  acabado. Com `ended`, fecha a tela e manda `terminate` por garantia. Não há pedido de permissão.
- **Linhas ocupadas ou conversor fora do ar:** o app manda `device_id` no `connect` (também na Meta), se conseguir lê-lo. Com
  ele, o servidor confere **antes de discar**: 503 se todas as linhas estão ocupadas, 502 se o conversor está fora do ar, com o
  texto em `error`. O app mostra o texto e fecha a tela, sem repetir o `connect` nem mandar `terminate`. Sem esse texto (página
  HTML), mostra o aviso de sempre e consulta a conversa, porque o telefone pode tocar. **Falta publicar no servidor**; os
  antigos ignoram o campo.
- **Fila sem saber a inbox:** o app consulta a conversa antes de ligar. Se a consulta falhar e a conta tiver inbox da Meta, liga
  pela Meta; se o servidor ligar pela ZuckZap, o app encerra. Sem inbox da Meta, a ligação não sai.
- **Repetição:** o `rtc_offer` é repetido até 2 vezes, com o mesmo `offer_id`, quando não há resposta ou ela é 502, 503, 504
  ou 520 a 524. Os outros erros são finais, inclusive o 500. A repetição para no fim da vez ou, depois de atender e ao ligar,
  em 20 s.
- **Falha antes de atender:** `pass`, e a ligação segue para o próximo. **Depois de atender, ou ao ligar:** `terminate`.
- **409 no `rtc_offer`:** a ligação acabou ou foi atendida em outro lugar. O app só fecha a tela, sem `pass` nem
  `terminate`.
- **422 no `accept`:** `terminate`, porque a ZuckZap pode ter atendido.
- **Resposta perdida ou erro 500 no `accept`:** o app consulta a conversa. A ligação é dele se estiver em curso, com este
  usuário e este aparelho em `call_device_id`. Se ainda estiver tocando para ele, manda `pass`. Se estiver com outro, só
  fecha a tela.
  Depois de um 500, se estiver com este usuário e faltar a chave `call_device_id`, manda `terminate`: o servidor parou antes de
  gravar o aparelho. A chave com valor nulo é outra coisa: quer dizer que foi atendida no painel web.
- **`call_device_id` só vale para a wzz.** Em ligação da Meta, o app ignora a chave, que pode ter sobrado de outra ligação.
- **`whatsapp_call.accepted` depois de `whatsapp_call.terminated`:** ignorado.
- **Sem som:** o app encerra em 20 s; o conversor, em 30 s sem o app.
- **Troca de rede:** o app fecha a conexão antiga, abre outra e manda um `rtc_offer` com `offer_id` **novo**, na mesma ligação.
  As repetições dessa oferta usam o mesmo `offer_id`. Tudo cabe em 20 s contados da perda; sem rede, o app espera ela voltar
  dentro desse prazo. Com 409, fecha a tela sem mandar pedido. Outro erro final, ou o fim do prazo: `terminate`.

#### O que fica fora da etapa 4

- **Tocar com o app fechado:** o servidor ainda não manda push de ligação da wzz.
- **Linha da ZuckZap acoplada a uma inbox da Meta**, e a convivência das duas na mesma inbox. (Feito na etapa 5, só para
  ligações.)
- **Áudio PCM direto no app:** é o plano B, se o conversor for reprovado no teste.

#### Adiados nas revisões da etapa 4

- **Viva-voz:** se o corretor o desligar nos segundos em que o som é refeito depois de atender, ele pode voltar ligado;
- **Microfone ao abrir:** o app o pede a quem tem inbox da ZuckZap com ligação, mesmo que ela não tenha conversor. Esperar essa
  resposta atrasaria o registro das notificações;
- **Botão ausente:** se a consulta do conversor falhar, como ao abrir sem internet, o botão só aparece quando o app pergunta de
  novo: quando a conexão com o servidor volta, quando o corretor sai do app e volta, ou quando chega uma ligação;
- **Ligação de outra conta:** se o app não conhece a inbox e a ligação ainda toca, ele não manda nada, e a vez acaba
  sozinha;
- **App fechado à força entre `connect` e `rtc_offer`:** o conversor ainda não conhece a ligação e não a encerra. O servidor
  precisa vigiar isso antes de liberar aos corretores;
- **Registro de depuração:** o registro de áudio que já existia mostra endereços IP. Só roda no perfil `development`.

#### Adiados nas revisões da troca de rede

- **Troca antes de a ligação ser do app:** ao receber, se a rede mudar antes do `accept`, ou ao ligar, com o `connect` ainda
  em aberto, o app não percebe a troca. Só reage depois, se a conexão falhar ou o tempo acabar. A partir daí ele já vigia a
  rede, mesmo com a primeira oferta ainda sem resposta: se a rede mudar, abandona essa oferta e manda uma nova;
- **Primeira oferta que falha de vez:** se as 3 tentativas rápidas (cerca de 1 s) falharem antes de o celular avisar que
  perdeu a rede, a ligação termina com "Não foi possível conectar a ligação.", em vez de reconectar;
- **Aviso errado de "sem internet":** se o celular disser que está sem rede quando o app começa a vigiar a ligação e nunca
  corrigir isso, uma ligação que funciona é encerrada em 20 s;
- **Rede que some e volta com a conexão boa:** o app refaz a conexão uma vez mesmo assim, com um silêncio curto;
- **Viva-voz:** se o corretor sair do viva-voz pelo app e, na mesma reconexão, escolhê-lo na tela do sistema, o app não o pede
  de novo.

#### O que só o aparelho responde na troca de rede

Nada desta parte foi testado em aparelho. O teste precisa do laboratório do servidor ligado de novo; o roteiro são os testes
4.12 a 4.18 de [desenvolvimento.md](desenvolvimento.md#testes-no-laboratório), na
[ordem da primeira sessão](desenvolvimento.md#troca-de-rede-ordem-da-primeira-sessão). Falta saber:

- **iPhone, som depois de reconectar:** a ligação pode ficar muda nos dois sentidos, porque o iPhone só libera o áudio uma vez
  por ligação. Se acontecer, parar e avisar antes de mexer no código;
- **iPhone, tela bloqueada:** o sistema pode suspender o app enquanto não há som, e os tempos atrasam. Se o app acordar depois
  dos 20 s, encerra a ligação em vez de tentar de novo;
- **Android, segunda reconexão da mesma ligação:** conferir se o contato continua ouvindo o corretor e se o app não fecha;
- **Viva-voz:** o celular pode sair dele sozinho quando o som recomeça. O app o liga de novo, mas uma saída de som escolhida na
  tela do sistema durante a reconexão pode ser desfeita;
- **Demora do aviso de rede:** o celular pode avisar tarde, ou não avisar, como de um Wi-Fi para outro ou com VPN. O app
  também observa a própria conexão; medir o tempo até "Reconectando…";
- **Oferta antiga que chega depois da nova:** o app cancela o pedido de uma reconexão abandonada, mas ele pode já ter saído do
  celular e tomar o lugar da nova no conversor. A conexão nova falha, e o app reconecta
  outra vez: observar uma segunda reconexão logo após a primeira;
- **Sem rede aos 20 s:** o `terminate` não sai do celular. O app fecha a tela, e o conversor desliga em 30 s: conferir se o
  lado do contato termina sozinho.

### Etapa 5: ligar pelo número alternativo

Pronta no app em 27/12/2026, no ramo `feat/arqos-provedor-secundario`, sem mudança nas partes nativas. **Só tem testes
automáticos: nada desta etapa rodou em aparelho nem contra o servidor de verdade.** O roteiro está em
[desenvolvimento.md](desenvolvimento.md#ligações-pelo-número-alternativo-teste-no-aparelho) e o desenho, em
[2026-12-27-arqos-provedor-secundario-design.md](../superpowers/specs/2026-12-27-arqos-provedor-secundario-design.md).

A inbox pode ter um segundo número só para ligações, o **número alternativo**, pela Meta ou pela ZuckZap. Ele é cadastrado
no painel web. O que a etapa 5 faz no app:

- toda ligação começa pelo número principal. O alternativo só é usado depois que o corretor escolhe em uma caixa;
- **caixa 1, o lead ainda não autorizou ligações pela Meta:** oferece pedir autorização, usar o número alternativo ou
  cancelar. O (i) explica o que é o número alternativo. Se o lead já tinha autorizado, "Pedir autorização" liga na hora;
- **caixa 2, o número alternativo é da Meta:** avisa que a ligação sai pela Meta e precisa da autorização do lead, e
  pergunta se continua;
- **caixa 3, a linha principal falhou:** oferece o número alternativo. Na ZuckZap, por estar desconectada, com o acesso
  inválido ou, se o alternativo for da Meta, com o serviço fora do ar. Na Meta, por outro motivo que não a autorização
  (`provider_error`), quando o servidor manda a oferta;
- as três caixas mostram, acima do título, o nome do lead da ligação ou, sem nome, o telefone: o corretor pode já estar em
  outra conversa quando a caixa abre;
- fechar uma caixa não manda nada ao lead e não liga. A caixa também fecha, sem ligar, se chegar uma ligação, se o app sair
  da frente ou se o corretor sair da conta. Se ele já tinha tocado em "Pedir autorização", o pedido enviado segue valendo;
- se a caixa não puder aparecer, o app mostra o aviso genérico de que não foi possível ligar;
- toca e atende a ligação que chega pelo número alternativo, e a mantém em uma troca de rede quando ele é da ZuckZap;
- guarda a autorização do lead separada para cada número. O telefone verde no topo da conversa vale só para o principal;
- vale no topo da conversa, nos detalhes do contato e na aba "Ligações".

Quem decide oferecer o número alternativo é o servidor: a caixa só aparece quando a resposta traz `alternate`. Inbox sem
número alternativo, ou servidor antigo, funciona como antes.

#### O que o app usa do contrato

O contrato em vigor é a seção 4 do desenho do servidor, no repositório `cw-arqos`:
`docs/superpowers/specs/2026-12-27-provedor-secundario-design.md`. Os textos combinados e o rascunho anterior estão em
[contratos/](contratos/). `line` é `primary` (o número principal) ou `secondary` (o alternativo); ausente, vale `primary`.

| Onde                                                       | Campos que o app usa                                                                                                                                                    |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inbox, em `whatsapp_calling_config`                        | `secondary: { provider, enabled }`. O app não lê `offer_alternate`: com a opção desligada, o servidor não manda `alternate`                                             |
| `GET inboxes/:id/whatsapp_calls/rtc_config`                | Manda `line=secondary` para o conversor do número alternativo; sem `line`, é o do principal                                                                             |
| `POST conversations/:id/whatsapp_calls/connect`            | Manda `line`, `supports_alternate: true`, `device_id` e, só na Meta, `sdp`                                                                                              |
| Resposta 200 do `connect`                                  | `call_id`, `inbox_id`, `line`, `provider` e `pickup_event`. Se `line` ou `provider` não forem os pedidos, o app encerra a ligação e avisa                               |
| Resposta 202 do `connect`                                  | `permission_requested`, `permission_error`, `line` e `alternate: { line, provider }`. Com `alternate`, nada foi mandado ao lead; sem ele, o servidor já tentou o pedido |
| Recusa do `connect`                                        | `code`, `dialed`, `alternate` e `error`. Um `code` conhecido usa o texto do app; um desconhecido, o de `error`; sem os dois, o aviso genérico                           |
| `POST conversations/:id/whatsapp_calls/request_permission` | Manda `line`; lê `permission_requested` e `permission_status` (`requested` ou `approved`) e, na recusa, `code` e `error`                                                |
| `whatsapp_call.incoming` e `whatsapp_calls/pending`        | `line` e `provider`, que é o da linha da ligação                                                                                                                        |
| `whatsapp_call.permission_update`                          | `line`                                                                                                                                                                  |

`rtc_offer`, `accept`, `pre_accept`, `pass`, `terminate` e `status` não mudaram. O app nunca repete o `connect` nem o pedido
de autorização por conta própria.

`permission_error`, na resposta 202, é opcional e só vale com `permission_requested: false` e sem `alternate`. Com
`permission_rate_limited`, o app avisa que o pedido já foi enviado há pouco e passa a esperar a resposta do lead naquela
linha. Com `permission_request_failed`, nulo, ausente ou desconhecido, avisa que não foi possível pedir e não espera nada.

#### Ordem para liberar

1. Publicar o servidor.
2. Criar a instância do número novo na ZuckZap.
3. Instalar o build novo do app nos celulares.
4. Cadastrar o número alternativo na inbox de teste e seguir o roteiro.

**Em produção, só ative o número alternativo depois que os celulares tiverem o build novo:** um build antigo não atende a
ligação que chega por ele. Publicar o servidor, gerar o build e ativar o número precisam do OK do dono.

#### O que fica fora da etapa 5

- **Mensagens pelo número alternativo (fase 2): não foi feita.** Até lá, uma mensagem de texto mandada ao número alternativo
  não aparece no app;
- **Cadastrar o número alternativo pelo app:** só no painel web.

#### Limites conhecidos da etapa 5

- **App recém-aberto, ainda sem a lista de inboxes:** se a resposta ao atender se perder, vale a regra antiga, e o app pode
  encerrar uma ligação em que o servidor não gravou o aparelho;
- **Recusa da Meta sem `code`, de um servidor antigo:** aparece só o aviso genérico, sem o motivo;
- **Escolha interrompida, sem aviso:** se chegar uma ligação ou o app sair da frente, a caixa fecha e o app não diz nada;
- **"Pedir autorização" interrompido, com o lead já autorizado:** se a caixa fechar antes de o servidor responder que o lead
  já tinha autorizado, o app não avisa nem liga. O corretor toca em ligar de novo.

#### Decisões do Felipe em 27/12/2026

- **Aviso depois de pedir autorização:** fica o de hoje, "Pedido de permissão enviado ao cliente. Você será avisado quando
  ele autorizar.";
- **Nome do (i) para o leitor de tela:** aprovado, "Sobre o número alternativo";
- **Falha da Meta por outro motivo que não a autorização:** o app oferece o número alternativo, na caixa 3, quando o
  servidor manda a oferta. Sem a oferta, só avisa, como antes.

#### Decisão pendente do Felipe

- **Textos das caixas:** falta a aprovação explícita do conjunto, em
  [provedor-secundario-textos.md](contratos/provedor-secundario-textos.md).

### A resolver antes de liberar aos corretores

Vindos da etapa 1:

- se o mesmo usuário atender no painel web segundos depois de uma resposta perdida no app, o app pode encerrar essa
  ligação da web;
- medir o peso, no servidor, da consulta de ligações pendentes, feita a cada 3 s enquanto um celular toca;
- o iPhone lista a ligação do cliente, com nome e número, nos Recentes do aplicativo Telefone.

Adiados nas revisões da etapa 2 (casos raros):

- **Desligar no celular uma ligação atendida no computador:** se o corretor tocou em atender no celular, mas a ligação
  ficou com o computador, desligar a tela que sobrou no celular pode encerrar a do computador;
- **iPhone, app reiniciado no meio da ligação:** desligar depois disso pode não encerrar a ligação para o cliente;
- **Android, app derrubado pelo sistema no meio da ligação:** desligar pela notificação não avisa o servidor, e a ligação
  pode continuar aberta para o cliente;
- **Android, botão de mudo:** o texto "Ativar som" pode aparecer cortado em alguns celulares.

Decisão pendente do dono:

- **O discador do telefone ainda abre em dois lugares:** nos detalhes do contato, fora das conversas com ligação pela Meta
  (a partir de uma conversa de outra inbox, da busca, ou quando o botão de ligar não aparece), e nos links de telefone
  (`tel:`) dentro das mensagens. Falta decidir se saem também.

### Etapas que faltam

Os itens são os da tabela em "O que falta".

1. **Testar a etapa 3 no iPhone:** gerar o build novo e seguir o roteiro (itens 3 e 11).
2. **Servidor avisar o momento em que o cliente atende:** o app já está pronto para o aviso; falta o servidor enviá-lo.
3. **Terminar os testes da etapa 4 (wzz) no laboratório:** seguir os testes 4.12 a 4.18 do roteiro no iPhone, e o roteiro
   todo no Android, com um build novo e o laboratório ligado de novo. A etapa 4 troca o áudio nativo do item 4, que fica como
   plano B. Depois vem o toque com o app fechado.
4. **Testar a etapa 5:** seguir a "Ordem para liberar" e o roteiro dela.
5. **Validar no Android**, incluindo a tela cheia e os limites de bateria dos fabricantes (item 5).
6. **Resolver os itens adiados** da lista acima.
7. **Conferir quem a roleta chama com o app fechado:** o corretor do time só é chamado se o servidor o considerar online
   (item 9a).

O restante deste documento é o levantamento feito **antes** da etapa 1; as notas indicam o que mudou de mais importante. Onde
ele divergir desta seção, vale esta seção.

**Como ler este documento**

- Foi feito lendo código. Nenhuma ligação foi testada em aparelho, e a configuração de produção não foi consultada.
- "App" é este repositório, no ramo `feat/arqos-upstream-sync` (a etapa 1 está em `feat/arqos-ligacoes-meta`, a 2, em `feat/arqos-ligacoes-push`, a 3, em `feat/arqos-ligacoes-ajustes`, a 4, em `feat/arqos-ligacoes-zuckzap` e `feat/arqos-ligacoes-zuckzap-rede`, e a 5, em `feat/arqos-provedor-secundario`). "Servidor" é o `cw-arqos` na versão
  `v4.20.2-arqos7.27.4`, a que foi lida; todos os caminhos marcados "servidor" são dessa versão. Em 26/12/2026, a produção está na
  `v4.20.2-arqos7.30.0`.
- "Hipótese" marca o que não dá para confirmar no código. "Não encontrei" diz o que foi procurado.

Termos usados:

| Termo     | O que é                                                                                                  |
| --------- | -------------------------------------------------------------------------------------------------------- |
| Meta      | Ligação pelo WhatsApp oficial da empresa (API da Meta)                                                   |
| wzz       | Ligação pelo ZuckZap, o outro caminho de WhatsApp que a Arqos usa                                        |
| Roleta    | A fila que toca um corretor de cada vez                                                                  |
| Push      | O aviso que o servidor manda ao celular, mesmo com o app fechado                                         |
| Push VoIP | O tipo especial de push do iPhone para ligações                                                          |
| CallKit   | A tela de ligação do próprio iPhone                                                                      |
| WebRTC    | A tecnologia de áudio ao vivo usada pela Meta                                                            |
| Build     | Gerar o app instalável. Mudança nas partes nativas (as que falam com o sistema do celular) exige um novo |

## O que o app oficial já entrega

- **Receber e fazer ligações** por dois provedores: Twilio e WhatsApp da Meta.
  Fontes: `src/services/voice/callEngine.ts`, `src/store/call/callService.ts`.
- **Telas prontas:** ligação tocando, ligação em curso, barra para voltar à ligação, mudo, espera, viva-voz e troca de
  saída de áudio. Fonte: `src/screens/call/`.
- **Toque com o celular bloqueado no Android:** o push de ligação abre uma tela de chamada antes mesmo de o app
  carregar. Fonte: `modules/chatwoot-calls/android/src/main/java/com/chatwoot/calls/CallMessagingService.kt`.
- **Toque com o celular bloqueado no iPhone:** o push VoIP abre a tela de ligação do próprio iPhone.
  Fonte: `modules/chatwoot-calls/ios/CallKitManager.swift`.
- **Cancelar o toque:** o app já entende o aviso "pare de tocar", usado quando outra pessoa atende.
  Fontes: os mesmos dois arquivos.
- **Botão de ligar** no cabeçalho da conversa e nos detalhes do contato, com o discador como opção no contato
  (fora das conversas com ligação pela Meta).
  Fontes: `src/screens/chat-screen/components/chat-header/ChatHeaderContainer.tsx`,
  `src/screens/contact-details/utils/contactCallOptions.ts`.

**A condição para tudo isso aparecer:** a inbox precisa ser do tipo Twilio ou WhatsApp e o servidor precisa dizer que a
voz está ligada nela (`voiceEnabled`). Fonte: `src/utils/inboxUtils.ts`.

**Conversas antigas:** podem guardar mensagens de ligação criadas por uma versão anterior do servidor. O app agora as
mostra no balão de ligação do app oficial, sem o botão "Retornar ligação". Se a produção ainda tem mensagens assim, não
foi verificado. Fonte: `src/utils/voiceCallUtils.ts`.

As permissões e exigências nativas já entram nos projetos Android e iOS gerados: microfone, tela cheia de chamada,
áudio e VoIP em segundo plano, iOS 16.4 ou mais novo. O código nativo já foi
compilado nos builds de desenvolvimento de Android e de iPhone físico, mas nenhuma ligação foi testada neles.

## O que o servidor da Arqos oferece hoje

O servidor tem **dois sistemas de ligação separados**.

**1. O do Chatwoot, com o qual o app já sabe falar.** Atende inboxes do tipo Twilio e WhatsApp e depende do recurso
`channel_voice`, que vem desligado de fábrica. Se alguma conta de produção o ligou, não foi verificado.
Fontes (servidor): `enterprise/app/controllers/api/v1/accounts/whatsapp_calls_controller.rb`,
`app/models/channel/whatsapp.rb`, `config/features.yml`.

**2. O da Arqos, com o qual o app só fala desde a etapa 1, e só para receber pela Meta.** Atende inboxes do tipo API, por Meta ou por wzz.
Fontes (servidor): `app/controllers/api/v1/accounts/arqos_whatsapp_calls_controller.rb`,
`app/models/whatsapp_calling_config.rb`, `app/views/api/v1/models/_inbox.json.jbuilder`.

O sistema da Arqos já tem quase todas as operações de que o app precisa:

- atender, passar adiante, desligar, iniciar ligação e consultar a situação (esta, só na wzz);
- listar as ligações que estão tocando para o corretor, com os dados do áudio;
- dar acesso ao áudio da wzz sem expor a senha dela (servidor: `app/services/wzz_calling/stream_proxy.rb`).

### O aviso no celular ainda não existe

(Nota de 26/12/2026: a etapa 2 trata disto. O app já se registra com o `app_id`, e separa dev de produção; o envio pelo
servidor está em construção. O texto abaixo é o levantamento anterior.)

- **Ligação da Arqos só avisa navegador.** Quando toca, o servidor manda push apenas para quem ativou avisos no
  navegador. Celular fica de fora. Fonte (servidor):
  `app/services/whatsapp_calling/call_push_notification_service.rb`.
- **O registro de iPhone para push VoIP é guardado, mas nunca usado.** O servidor aceita e grava a assinatura
  `apns_voip` (o cadastro que diz para qual aparelho enviar). Fontes (servidor): `app/models/notification_subscription.rb`,
  `enterprise/app/builders/enterprise/notification_subscription_builder.rb`.
- **Não encontrei nada que envie push VoIP.** Procurei por `apns` e `voip` em `app`, `lib`, `config` e `enterprise`, e
  por bibliotecas de push da Apple no `Gemfile`. O envio de notificações comuns ignora esse tipo de assinatura, tanto
  pelo Firebase (o serviço do Google que entrega os pushes comuns) quanto pelo repasse do Chatwoot. Fontes (servidor):
  `app/services/notification/push_notification_service.rb`, `lib/chatwoot_hub.rb`.
- **Também não encontrei quem envie o push de ligação do Android** (`voice_call.incoming` com o app fechado). O
  servidor só emite esse aviso pela conexão ao vivo, que exige app ou navegador aberto. Fonte (servidor):
  `enterprise/app/services/whatsapp/incoming_call_service.rb`.

**Um push VoIP chegaria hoje ao app `br.com.arqos.atendimento`? Não.** Faltam quatro coisas:

1. O servidor não tem quem envie, nem credencial da Apple para isso.
2. O app só registra o iPhone se houver inbox com voz do tipo Twilio ou WhatsApp. Inbox da Arqos não conta.
   Fonte: `src/screens/call/hooks/useVoipTokenRegistration.ts`.
3. O registro (o cadastro do aparelho no servidor) não leva o `app_id`, a etiqueta que separa o app Arqos do oficial no push comum. Sem ela o servidor não
   sabe para qual app enviar. Fonte: `src/store/settings/settingsActions.ts` (`saveVoipToken`).
4. Hipótese: sem a etiqueta, as versões dev e produção no mesmo iPhone usariam o mesmo registro, e uma apagaria a
   outra. Isso se apoia num comentário do código (`src/utils/pushUtils.ts`) e não foi testado.

O Firebase não resolve isso: push VoIP precisa ir direto à Apple, com a chave da conta Apple e endereçado ao
identificador do app. (Regra da Apple; não vem do nosso código.)

## Onde a Arqos é diferente

### wzz e Meta, conforme a inbox

Cada inbox escolhe um provedor. Fonte (servidor): `app/models/whatsapp_calling_config.rb`.

- **Meta:** usa WebRTC, o mesmo tipo de áudio que o app oficial já faz. O motor de áudio deve servir. Mudam os
  endereços no servidor, os avisos e a ordem dos passos para atender. Fontes: `src/services/voice/webrtcEngine.ts`;
  servidor: `app/javascript/dashboard/composables/useWhatsappCall.js`.
- **wzz:** o áudio não é WebRTC. São pedaços de som sem compressão passando por uma conexão com o nosso servidor. O app
  não tem nada que toque e grave som assim; seria a maior peça nova. (Mudou em 26/12/2026: um conversor no servidor
  transforma esse som em WebRTC, e o app reaproveita o motor de áudio da Meta. Veja a etapa 4.) Fontes (servidor):
  `app/javascript/dashboard/api/channel/wzzPcmClient.js`, `app/services/wzz_calling/stream_bridge.rb`.

Desde a etapa 1, o app reconhece os avisos de ligação recebida da Arqos (`whatsapp_call.incoming`, `.withdrawn` e
`.terminated`); na etapa 1, só para a Meta, e na etapa 4, também para a wzz com conversor. Antes, só conhecia os do Chatwoot (`voice_call.*`). Fonte: `src/utils/actionCable.ts`.

### Roleta de 15 segundos

A ligação toca primeiro para o responsável pela conversa, depois para um corretor do time por vez. São 15 segundos cada
(10 se o responsável já está em outra ligação). Sem time configurado, toca o agente padrão. Fontes (servidor):
`app/services/whatsapp_calling/call_ringer.rb`, `app/services/whatsapp_calling/ring_candidates.rb`.

Isso cria algumas diferenças em relação ao app oficial:

- **Quem entra na roleta.** O time só inclui quem está com o status "online" e cumpre uma de duas condições: tem o app
  ou o painel web aberto (sinal nos últimos 20 segundos, valor padrão), ou está com a opção **"Marcar offline
  automaticamente"** desligada. Essa chave fica no painel web, no menu do perfil. O sinal é da pessoa, não do aparelho:
  com só o painel aberto, o corretor é chamado, mas hoje só o navegador toca. Fontes (servidor):
  `lib/online_status_tracker.rb`, `app/services/whatsapp_calling/ring_candidates.rb`,
  `app/javascript/shared/helpers/BaseActionCableConnector.js`,
  `app/javascript/dashboard/components-next/sidebar/SidebarProfileMenuStatus.vue`.
- **Fora dessa regra:** o responsável pela conversa toca mesmo sem estar online. O agente padrão, usado quando não há
  time, também, mas é pulado se estiver ocupado em outra ligação.
- **Os corretores já devem estar com a opção desligada.** É o que dizem as anotações do servidor de agosto e novembro de
  2026; falta conferir em produção, porque um usuário novo nasce com ela ligada. Se for assim, quem está com o status
  "online" já é chamado hoje com tudo fechado, sem nada tocar no celular. Fontes (servidor):
  `docs/followups/runbooks/2026-08-18-roleta-rotacao-justa.md`,
  `docs/superpowers/specs/2026-11-01-roleta-quando-rodar-design.md`, `app/services/followups/runners/action.rb`,
  `db/schema.rb`.
- **O lado ruim da opção desligada:** o corretor é chamado a qualquer hora, até ele mesmo se marcar como offline ou
  ocupado. Cada corretor que não puder atender custa ao cliente mais 15 segundos de espera, e isso provavelmente já
  acontece hoje (hipótese). O push de ligação (itens 5 e 6) ajuda, porque faz o celular tocar.
- **Mexer nisso também muda quem recebe leads.** A mesma lista de disponíveis é usada pela roleta de leads e pela
  atribuição automática de conversas do Chatwoot. Religar a opção, ou o corretor se marcar como offline, afeta as três
  coisas. Fontes (servidor): `app/services/followups/roleta/alocacao.rb`, `app/services/followups/runners/action.rb`,
  `app/services/auto_assignment/agent_assignment_service.rb`, `app/models/concerns/inbox_agent_availability.rb`.
- **O tempo é curto para celular bloqueado.** O app oficial conta com 60 segundos de toque; aqui são 15, e o push gasta
  parte disso (hipótese: quanto gasta, só medindo no aparelho). Os 60 segundos também
  estão fixos na parte nativa, então alinhar com a roleta exige mudar o app e gerar um build novo. Fontes:
  `src/screens/call/constants/ringTimeouts.ts`, `modules/chatwoot-calls/ios/CallKitManager.swift`,
  `modules/chatwoot-calls/android/src/main/java/com/chatwoot/calls/CallMessagingService.kt`.
- **"Recusar" precisa virar "Passar".** (Feito na etapa 1 na tela do app; a tela do iPhone tem texto próprio.) Na Arqos o corretor nunca desliga na cara do cliente; ele passa a vez. O app
  oficial tem Recusar. O servidor também precisa mandar "pare de tocar" ao celular a cada troca.

### Toque simultâneo na web e no celular

Você já decidiu (outubro/2026): toca nos dois e fica com quem atender primeiro. Com a roleta, isso quer dizer a web e o
celular **do corretor da vez**, não o time inteiro.

- **Metade já funciona:** o aviso ao vivo vai para a conta do corretor, então chega a tudo o que ele tiver aberto. O
  servidor também não deixa atender duas vezes. Fonte (servidor): `app/services/whatsapp_calling/call_ringer.rb`.
- **Falta:** quando o corretor atende num aparelho, o outro **não é avisado** e segue tocando até o tempo acabar. O
  servidor só retira o toque quando quem atendeu foi outra pessoa. Fonte: o mesmo arquivo, em `answered!`. A etapa 1
  contorna isso no app aberto, consultando o servidor enquanto toca; o painel web continua sem aviso.
- **Cuidado ao corrigir:** o painel web, ao receber "retire o toque", apaga a ligação da tela mesmo que ela tenha sido
  atendida ali. O aviso precisa dizer em qual aparelho foi atendida, e o painel precisa respeitar isso. Fontes
  (servidor): `app/javascript/dashboard/helper/actionCable.js`,
  `app/javascript/dashboard/stores/arqosWhatsappCalls.js`.

### Discador como reserva e a aba "Ligações"

> **Mudou em 26/12/2026:** o discador saiu. O "Ligar" da fila agora liga pelo app; veja a etapa 3, acima. O texto abaixo é o
> levantamento de antes.

A aba "Ligações" (fase 2) e as ligações do app oficial fazem coisas diferentes:

|                    | Aba "Ligações" da Arqos                                                | Ligações do app oficial                |
| ------------------ | ---------------------------------------------------------------------- | -------------------------------------- |
| Para que serve     | Escolher **para quem** ligar: fila de leads, reserva, puxar e resumo   | **Fazer** e receber a ligação          |
| Por onde a voz vai | Telefone comum, pelo discador do celular                               | Internet, dentro do app                |
| Fonte              | `src/screens/ligacoes/`, `src/store/ligacao/`, `src/utils/leadCall.ts` | `src/screens/call/`, `src/store/call/` |

- **Elas se completam.** O botão Ligar da fila passa por um único ponto do código (`src/utils/leadCall.ts`), já
  preparado para trocar o discador pela ligação da inbox.
- **Sobreposição:** só o nome. Há "Ligações" na aba e botões de ligar na conversa. Nada precisa ser retirado.
- **Reserva:** você já decidiu a ordem: primeiro a ligação WhatsApp da inbox; se falhar, o discador. Ligação pelo
  discador não passa pelo servidor, então a roleta não sabe que o corretor está ocupado.
- **Autorização da Meta:** se o cliente ainda não autorizou ligações, o servidor não liga. Ele tenta mandar ao
  cliente um pedido de permissão; se o envio falhar, a resposta ao app não diz; fica só um registro na conversa. O app precisa tratar isso como caso próprio. Fonte (servidor):
  `app/services/whatsapp_calling/outbound_call_service.rb`.

## O que falta

Andamento em 26/12/2026:

- **Item 1:** feito para Android e iPhone físico. A etapa 2 exige builds novos.
- **Item 2 (só Meta) e a parte de receber do item 3:** feitos e testados no iPhone.
- **A parte de ligar do item 3 e o item 11:** feitos no app, sem o discador; faltam o build e o teste.
- **Item 4:** trocado pelo conversor no servidor (etapa 4). Testado no laboratório, no iPhone; faltam o
  teste da troca de rede e o Android.
- **Itens 6, 7 e 8, e a parte do app no item 10:** feitos e testados no iPhone.
- **Item 5:** a parte do app está implementada, sem teste em aparelho Android.
- **Item 9c:** o app já segue o tempo de toque que o servidor mandar; a duração da vez não mudou.
- **Item 12:** os textos das telas nativas estão em português; os logos e ícones não foram trocados nesta etapa.

Os tamanhos são aproximados e supõem reaproveitar as telas do app oficial e o servidor atual:

- **Pequeno:** ajuste localizado, sem peça nova.
- **Médio:** várias partes que precisam combinar, com testes.
- **Grande:** peça nova, com rodadas de teste em aparelho.

| #   | Item                                                                                                                                    | Onde                                            | Tamanho                                | Depende de                           |
| --- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | -------------------------------------- | ------------------------------------ |
| 1   | Gerar builds de desenvolvimento novos (Android primeiro); os antigos não servem para este ramo                                          | build                                           | Pequeno, se compilar de primeira       | Seu OK                               |
| 2   | Reconhecer as inboxes da Arqos e os avisos `whatsapp_call.*`; mostrar a ligação nas telas prontas                                       | app                                             | Médio                                  | 1, para testar                       |
| 3   | Atender, passar, desligar e ligar pela **Meta**, incluindo o pedido de permissão                                                        | app                                             | Médio                                  | 2                                    |
| 4   | Áudio da **wzz**: tocar e gravar o som no formato dela, sem eco, com o app em segundo plano                                             | app (nativo), build                             | Grande                                 | 2 e um build novo                    |
| 5   | Push de ligação no **Android**, com "pare de tocar", só para quem usa o app Arqos; conferir a permissão de tela cheia                   | servidor; app, se for preciso pedir a permissão | Médio                                  | 2                                    |
| 6   | Push VoIP no **iPhone**: envio direto à Apple, também com "pare de tocar", com credencial guardada no servidor                          | servidor                                        | Médio                                  | 7, 8 e seu OK para a credencial      |
| 7   | Registro do iPhone: enviar o `app_id`, separar dev de produção e valer para as inboxes da Arqos                                         | app, servidor                                   | Pequeno                                | 2                                    |
| 8   | Chave de push da Apple (`.p8`), registro dos iPhones e primeiro build para iPhone físico                                                | conta Apple, build                              | Médio                                  | Conta Apple ativa e seu OK           |
| 9a  | Conferir em produção quem está com a opção "Marcar offline automaticamente" desligada                                                   | servidor, só consulta                           | Sem código                             | Seu OK para a consulta               |
| 9b  | Se você escolher, criar uma regra nova de quem é chamado, por exemplo por horário de trabalho                                           | servidor                                        | Médio                                  | 9a; pergunta 2                       |
| 9c  | Tempo de toque: ajustar os 15 segundos da roleta e alinhar os 60 segundos fixos do app                                                  | servidor, app (nativo), build                   | Pequeno                                | Pergunta 3                           |
| 10  | Parar de tocar no outro aparelho do mesmo corretor quando ele atende                                                                    | servidor, painel web, app                       | Médio                                  | 2; com o app fechado, 5 e 6          |
| 11  | Botão Ligar da Fila de Ligações usar a inbox ~~e cair no discador se falhar~~ (superado: sem discador, decisão do dono em 26/12/2026)   | app                                             | Pequeno                                | 3 ou 4; perguntas 1 e 4              |
| 12  | Marca e idioma: trocar logo e nome do Chatwoot e traduzir as telas nativas de chamada, hoje em inglês                                   | app (nativo), build                             | Pequeno                                | Build novo                           |
| 13  | Testar em rede de operadora e, se o áudio da Meta falhar, contratar ou montar um servidor TURN (repassa o áudio quando a rede bloqueia) | servidor                                        | Pequeno para testar; médio se precisar | 3                                    |
| 14  | Atualizar Expo e React Native para corrigir o consumo de memória, antes de publicar                                                     | app, build                                      | Médio                                  | Nada; melhor antes dos testes finais |

Detalhes que sustentam a tabela:

- **Itens 5 e 6, sem afetar a equipe:** o envio deve ir só a registros com o `app_id` da Arqos, isto é, aparelhos
  cadastrados pelo nosso app. O app oficial não envia essa etiqueta, então nada muda para quem o usa. As chaves gerais do Firebase não podem ser tocadas.
- **Item 5, risco:** do Android 14 em diante, o celular pode negar a tela cheia de chamada. O código verifica essa
  permissão, mas não encontrei em `src` nem em `modules` nada que a peça ao corretor. Negada, aparece só a notificação.
  Testar em aparelho com Android 14 ou mais novo. Fonte:
  `modules/chatwoot-calls/android/src/main/java/com/chatwoot/calls/CallMessagingService.kt`.
- **Item 6:** o app já sabe tratar o "pare de tocar" no iPhone; falta o servidor enviar. Fonte:
  `modules/chatwoot-calls/ios/CallKitManager.swift` (`handleIncomingPush`).
- **Item 8:** a conta Apple existe desde 25/12/2026. O build de desenvolvimento para iPhone físico já existe; ainda não há chave de push. A
  mesma chave `.p8` pode servir ao Firebase (avisos comuns) e ao envio VoIP (hipótese a confirmar na criação).
- **Item 8, risco:** nosso app usa o `expo-dev-client` (a peça que recebe o código ao vivo durante o desenvolvimento), que o oficial não usa, junto com o
  novo jeito de o app abrir no iPhone. O app abriu no primeiro build para iPhone físico.
- **Item 12:** o logo aparece no alto da tela de ligação (`src/screens/call/components/ChatwootMark.tsx`). O nome vai na
  identificação enviada ao servidor (`src/services/APIService.ts`) e o ícone na notificação e na tela do iPhone
  (`modules/chatwoot-calls/`). Textos como "Incoming call" e "Answer" estão fixos em inglês nesse módulo. Restam
  referências a `app.chatwoot.com` em `src/screens/auth/ConfigURLScreen.tsx` e
  `src/store/settings/settingsSelectors.ts`, que não atrapalham as ligações.
- **Item 13:** web e app usam só STUN, um serviço que descobre o endereço do aparelho na internet, mas não repassa áudio. Não encontrei TURN no
  código do servidor. Que a rede das operadoras vá exigi-lo é hipótese. A wzz não precisa: o áudio já passa pelo
  servidor. (Mudou com a etapa 4: pelo conversor, a wzz no app precisa de TURN.) Fontes: `src/services/voice/webrtcEngine.ts`; servidor:
  `app/javascript/dashboard/api/channel/whatsappWebRTCClient.js`.
- **Item 14:** o defeito existe no Expo 57.0.7 com React Native 0.86.0. A correção veio no Expo 57.0.9 com React
  Native 0.86.2 e entrou no app em 26/12/2026 (Expo 57.0.7 → 57.0.34, React Native 0.86.0 → 0.86.3). Falta um build
  para confirmar.

**Ordem recomendada:** Android antes do iPhone, porque não depende da Apple. Primeiro os itens 1 e 2, depois o provedor
que você escolher (3 ou 4), depois 5, 9b (se você escolher), 9c e 10. O item 9a pode ser feito já. O iPhone (6, 7 e 8) vem em seguida, reaproveitando tudo.

## Perguntas para o dono

1. **Quais inboxes devem tocar no app primeiro?** (Respondida em 25/12/2026: Meta primeiro; a wzz fica para depois.) Você já decidiu que Meta e wzz entram, conforme a inbox. A pergunta é
   a ordem. Se as primeiras forem só da Meta, o áudio da wzz (o item grande) pode ficar para depois. Se houver uma da
   wzz, ele vem antes. A Fila de Ligações usa a inbox comercial: ela terá ligação?
2. **Quem está com tudo fechado deve continuar sendo chamado pela roleta?** Pelas anotações do servidor, isso já
   acontece com quem está com o status "online" (a conferir, item 9a). As opções são:

   - **manter como está:** o corretor cuida do próprio status e pode ser chamado a qualquer hora;
   - **religar "Marcar offline automaticamente":** na vez do time, só é chamado quem tem o app ou o painel web
     aberto. O responsável pela conversa e o agente padrão tocam mesmo assim;
   - **criar uma regra nova**, por exemplo só no horário de trabalho.

   Atenção: religar a opção também muda quem recebe leads e conversas. Na regra nova, é preciso decidir se ela vale só
   para ligações ou também para isso.

3. **Quanto tempo deve tocar para cada corretor?** Hoje são 15 segundos. Podemos aumentar para todos ou só para quem
   será chamado no celular. Mais tempo por pessoa significa cliente esperando mais.
4. **Se o cliente ainda não autorizou ligação pela Meta, o que o app faz?** (Respondida em 26/12/2026: não abre o
   discador; avisa que o pedido foi enviado e avisa de novo quando o cliente responder.) ~~Abre o discador na hora ou pergunta antes ao corretor?~~ Nos dois casos o servidor tenta enviar ao cliente a mensagem pedindo permissão.

## Pendências de publicação

- Confirmar se a conta Apple é de pessoa física ou de empresa. Isso define em nome de quem o app aparece e como ele
  chega aos corretores; não muda o que será construído.
