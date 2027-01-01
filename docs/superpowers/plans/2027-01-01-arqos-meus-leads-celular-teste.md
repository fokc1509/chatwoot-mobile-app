# Meus leads no celular: roteiro de teste nos aparelhos

Para quem testa com o celular na mão. Cada linha tem uma ação e o que deve acontecer. São três partes, nesta ordem:

1. **Teste rápido** (linhas 1 a 12): os caminhos principais, usando só o lead A. Se algo falhar aqui, pare e avise.
2. **Teste completo** (linhas 13 a 44): o resto do dia a dia.
3. **Situações mais raras** (linhas 45 a 58): pode ficar para outro dia.

**Como marcar.** Cada linha tem uma coluna para o iPhone e outra para o Android. Onde há ☐, faça a linha nesse aparelho: troque
por ✅ se deu certo ou por ❌ se não deu. Onde há um traço (—), não precisa fazer nesse aparelho. Anote os ❌ no fim da folha,
com o número da linha.

## Antes de começar

> **Atenção: o app de teste fala com o servidor de produção, o mesmo que a equipe usa.** Mensagem enviada chega de verdade, e
> visita, descarte e pedido à supervisão ficam registrados de verdade. Faça ações **só com os leads de teste**. Nos outros
> leads, só olhe a lista: não abra, não responda e não use nenhum botão.

Para o Teste rápido:

- ☐ Um iPhone e um Android, com a versão do app que a equipe usa hoje já instalada e com as notificações permitidas. De
  preferência, um deles de tela pequena. **Não instale a versão nova ainda**: isso é a linha 1.
- ☐ **Acesso do corretor**: o usuário e a senha de um corretor comum (não administrador) que já pode usar a interface nova, com
  ligações liberadas. Ele já deve estar dentro do app nos dois aparelhos.
- ☐ Um computador aberto na interface nova, com o mesmo corretor.
- ☐ O **lead A**, da tabela abaixo, e o telefone dele à mão.

Para as outras duas partes, também:

- ☐ **Segundo acesso**: outro usuário, que não vai ligar a interface nova. Serve para ver que nada mudou para ele.
- ☐ **Acesso da supervisão**, usado só nas linhas 44 e 58, e alguém da supervisão avisado de que vão chegar pedidos de teste.
- ☐ Um **corretor de teste** para receber o lead A na linha 58. Não use um corretor de verdade: ele receberia o lead.
- ☐ **Os outros leads de teste**, combinados com o Felipe, todos com telefones nossos, e esses telefones à mão para escrever
  como lead.
- ☐ **As visitas das linhas 30 e 44 combinadas antes com o Felipe**: elas vão também para o CRM.

| Lead | Como ele precisa estar                                                                     |
| ---- | ------------------------------------------------------------------------------------------ |
| A    | Em conversa com o corretor, com mensagem recebida hoje                                     |
| B    | O corretor já respondeu, e a última mensagem do lead tem mais de 24 horas                  |
| C    | Recém-chegado, ainda sem nenhuma mensagem do corretor. **Prepare só na hora da linha 47**  |
| D    | Com uma visita que já passou                                                               |
| E, F | Podem sair da carteira: o E será passado à IA, e o F, descartado                           |
| G    | Em conversa com o corretor, sem ter sido mantido antes; serve para os pedidos à supervisão |
| H    | Igual ao G; serve para a interface antiga                                                  |
| I    | Já fez a visita, e ela está registrada como realizada                                      |

## Teste rápido

Só com o lead A. Na linha 12, as 30 mensagens são numeradas (1, 2, 3…) e saem do telefone dele.

| Nº  | O que fazer                                                                                                  | O que deve acontecer                                                                                    | iPhone | Android |
| --- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | :----: | :-----: |
| 1   | Instale a versão nova por cima da atual, **sem sair da conta** e sem apagar o app. Abra                      | Continua dentro da conta, na tela antiga, com a aba Conversas. Nada mudou                               |   ☐    |    ☐    |
| 2   | Em Configurações, ligue "Nova interface"                                                                     | A aba Leads entra no lugar de Conversas                                                                 |   ☐    |    ☐    |
| 3   | Compare a lista do celular com a do computador                                                               | Os mesmos grupos, com as mesmas quantidades                                                             |   ☐    |    ☐    |
| 4   | Pelo telefone do lead A, mande uma mensagem ao corretor                                                      | Em segundos, o A aparece em "Precisam de você"                                                          |   ☐    |    ☐    |
| 5   | Abra o lead A                                                                                                | Aparecem nome, empreendimento, etapa, próxima ação e a conversa                                         |   ☐    |    ☐    |
| 6   | Escreva meia frase, vá à aba Ficha e volte à Conversa                                                        | A meia frase continua lá                                                                                |   ☐    |    ☐    |
| 7   | Complete a frase e envie                                                                                     | Ela aparece uma vez na conversa e chega ao telefone do lead                                             |   ☐    |    ☐    |
| 8   | Ligue para o lead A pela tela dele                                                                           | A ligação começa; ao desligar, a tela do lead está lá                                                   |   ☐    |    ☐    |
| 9   | Volte à lista. No cartão do A, toque no despertador, escolha "Amanhã às 9h", anote algo e toque em "Lembrar" | Aviso "Lembrete marcado"; no computador, o lembrete do A está no mesmo dia, às 9h, com a mesma anotação |   ☐    |    ☐    |
| 10  | Abra de novo o lembrete e toque em "Remover lembrete"                                                        | Aviso "Lembrete removido"; o cartão volta a ficar sem lembrete                                          |   ☐    |    ☐    |
| 11  | Feche o app por completo, escreva como lead A e toque na notificação                                         | O app abre direto na tela do lead A                                                                     |   ☐    |    ☐    |
| 12  | Com a conversa do A aberta, vá para outro app por 10 minutos, mande as 30 mensagens, volte e role para cima  | Os números de 1 a 30 aparecem em ordem, sem faltar nenhum                                               |   ☐    |    ☐    |

## Teste completo

### Entrar, sair e trocar de interface

| Nº  | O que fazer                                                                       | O que deve acontecer                                                                            | iPhone | Android |
| --- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | :----: | :-----: |
| 13  | Com a "Nova interface" ligada, saia da conta e entre de novo com o mesmo corretor | A aba Leads já está lá: a escolha ficou guardada                                                |   ☐    |    ☐    |
| 14  | Saia, entre com o segundo acesso e passe pelas abas, sem responder nada           | Tudo como antes: a aba Conversas continua lá. No máximo, há a opção "Nova interface", desligada |   ☐    |    ☐    |
| 15  | Saia, volte para o corretor, desligue a opção e ligue de novo                     | A tela antiga volta inteira; depois, a nova volta                                               |   ☐    |    ☐    |

### A lista

| Nº  | O que fazer                                                                                  | O que deve acontecer                                                                                     | iPhone | Android |
| --- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | :----: | :-----: |
| 16  | Role a lista até o fim e volte                                                               | Rola sem travar nem deixar buracos; os vendidos ficam no fim                                             |   ☐    |    ☐    |
| 17  | No meio da lista, toque em outro grupo na barra de cima                                      | Só aquele grupo aparece, a partir do primeiro lead                                                       |   ☐    |    ☐    |
| 18  | Busque um lead pelo nome, sem acento, e depois limpe a busca                                 | O lead aparece, mesmo se estiver em Parados; limpa, a lista volta completa                               |   ☐    |    ☐    |
| 19  | Com o lead A em "Precisam de você" e à vista no celular, responda a ele pelo computador      | O A muda de grupo, e a lista fica parada onde estava                                                     |   ☐    |    ☐    |
| 20  | Ponha o celular no modo escuro e olhe a lista, um lead de teste e uma janela dele            | Tudo se lê bem, sem texto apagado nem fundo branco                                                       |   ☐    |    ☐    |
| 21  | Ponha a letra do celular no maior tamanho e olhe a lista, um lead de teste e uma janela dele | O texto quebra de linha, sem corte nem sobreposição; só a última fala e a anotação podem terminar em "…" |   ☐    |    ☐    |

Volte a letra e as cores ao normal antes de seguir.

### A tela do lead

| Nº  | O que fazer                                                                                                                          | O que deve acontecer                                                                                                                                                                                                     | iPhone | Android |
| --- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----: | :-----: |
| 22  | No lead A, toque na caixa de resposta                                                                                                | O teclado sobe sem cobrir a caixa; em cima ficam só o nome e os botões                                                                                                                                                   |   ☐    |    ☐    |
| 23  | Volte à lista arrastando da borda da tela (no Android, pelo gesto de voltar)                                                         | Volta à lista, no ponto em que estava                                                                                                                                                                                    |   ☐    |    ☐    |
| 24  | Com o lead A aberto, ligue do telefone dele para o corretor e atenda                                                                 | O som funciona dos dois lados; ao desligar e tocar em voltar, vai à lista, e não a outra tela igual do A                                                                                                                 |   ☐    |    ☐    |
| 25  | Volte à lista, vá para outro app por mais de um minuto e retorne. Com a lista na tela, ligue do telefone do lead A e atenda          | Nos dois aparelhos, durante a ligação, dá para abrir a conversa do A. Só no Android, confira também antes de atender: o botão vermelho diz "Recusar", e não "Passar" (no iPhone, quem toca é a tela do próprio aparelho) |   ☐    |    ☐    |
| 26  | Com a conversa do A aberta, ligue o modo avião, mande pelo telefone dele 30 mensagens numeradas, religue a internet e role para cima | Os números de 1 a 30 aparecem em ordem, sem faltar nenhum                                                                                                                                                                |   ☐    |    ☐    |

### Lembrar depois

| Nº  | O que fazer                                                                                                                       | O que deve acontecer                                                                                                  | iPhone | Android |
| --- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | :----: | :-----: |
| 27  | No lead A, em "Mais ações", "Lembrar depois", escolha "Escolher data", gire a roda e toque em "Lembrar" **com ela ainda girando** | O cartão mostra a data que foi gravada, que pode ser a de antes do giro. Compare com o computador: as duas são iguais |   ☐    |    —    |
| 28  | Abra o A, vá em "Mais ações", "Mudar lembrete" (ou "Lembrar depois", se não houver um) e escolha outra data e hora                | O cartão mostra a data nova                                                                                           |   ☐    |    ☐    |

### As outras ações

Ficam em "Mais ações", na tela do lead. Só com os leads de teste. Cada uma deve ter o mesmo resultado que tem no computador.

| Nº  | O que fazer                                                                                         | O que deve acontecer                                                                                  | iPhone | Android |
| --- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | :----: | :-----: |
| 29  | No lead A, em "Mais ações", abra e cancele cada opção que abre uma janela                           | A lista de ações fecha antes de cada janela abrir; nada trava                                         |   ☐    |    ☐    |
| 30  | No lead A, agende uma visita para amanhã. **Ela vai também para o CRM: combine antes com o Felipe** | Aviso de visita confirmada; o A vai para "Visita marcada", também no computador                       |   ☐    |    ☐    |
| 31  | No lead B, toque em "Retomar contato" ou, se não houver, na caixa de resposta. Não envie nada       | Como passaram 24 horas, o app leva aos modelos de mensagem ou diz que só cabe um modelo               |   ☐    |    ☐    |
| 32  | No lead D, toque em "Voltar ao atendimento" e confirme                                              | Aviso "Acompanhamento da visita encerrado"; o D continua com o corretor                               |   ☐    |    —    |
| 33  | No lead G, toque em "Manter lead", escreva o motivo e confirme                                      | Aviso "Lead mantido por 15 dias"; o G vai para Parados                                                |   ☐    |    —    |
| 34  | No lead G, toque em "Reabrir" e mantenha de novo, **sem** falar com o lead antes                    | Aviso "Pedido enviado à supervisão", e nunca "mantido"; o cartão diz "Aguardando a supervisão"        |   ☐    |    —    |
| 35  | No lead B, toque em "Aguardar lançamento", escolha o empreendimento e confirme                      | O B vai para Parados, em "Aguardando lançamento", ou com "Volta em" e a data, se o servidor já mandar |   —    |    ☐    |
| 36  | No lead B, toque em "Retomar" e confirme                                                            | O B sai de Parados                                                                                    |   —    |    ☐    |
| 37  | No lead E, toque em "Passar à IA" e confirme. Na lista, abra o E                                    | O E aparece em "Com a IA"; ao abrir, mostra só um resumo, sem a conversa nem "Mais ações"             |   ☐    |    —    |
| 38  | No lead F, toque em "Descartar", escolha o motivo e confirme                                        | Se descartou, o F some da lista; se virou pedido, o cartão diz "Aguardando a supervisão"              |   —    |    ☐    |
| 39  | Em "Manter lead" no A, escreva o motivo. Antes de confirmar, escreva como lead. Confirme            | A janela fica aberta, o motivo não se perde, e uma frase pede para responder o lead antes             |   ☐    |    ☐    |

Se o A não tiver "Manter lead" na linha 39, responda a ele primeiro: a opção só aparece quando o lead não está esperando resposta.

### Sem internet

| Nº  | O que fazer                                    | O que deve acontecer                                                     | iPhone | Android |
| --- | ---------------------------------------------- | ------------------------------------------------------------------------ | :----: | :-----: |
| 40  | Na lista, ligue o modo avião e puxe para baixo | A lista continua lá, com o aviso "Não foi possível atualizar seus leads" |   ☐    |    ☐    |
| 41  | Religue a internet e toque em "Tentar de novo" | O aviso some e a lista se atualiza                                       |   ☐    |    ☐    |

### Três correções que valem também na interface antiga

Desligue a "Nova interface" para estas linhas e ligue de novo no fim.

A linha 44 só serve com um corretor que **apenas pede** o descarte. Veja o que houve na linha 38: se o lead F foi descartado na
hora, este corretor descarta direto, e o lead I também sumiria na hora. Nesse caso, pule a linha 44.

| Nº  | O que fazer                                                                                                                                                                             | O que deve acontecer                                                                              | iPhone | Android |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | :----: | :-----: |
| 42  | No lead H, toque em "Adiar contato?" e confirme com um motivo. Reabra e adie de novo, sem falar com ele                                                                                 | Na segunda vez, o aviso é "Pedido enviado à supervisão", e não "Contato adiado"                   |   ☐    |    —    |
| 43  | No lead I, toque em "Adiar contato?" e confirme com um motivo de 6 letras                                                                                                               | A janela pede o mínimo que ela mesma disser (hoje 20 letras), e não 5, e guarda o que foi escrito |   —    |    ☐    |
| 44  | Peça o descarte do lead I e depois agende uma visita para ele (**vai também para o CRM**). Entre com o acesso da supervisão e toque em "Descartar" no pedido antigo, dentro da conversa | Uma frase diz que o pedido foi cancelado por causa da visita; o lead **não** é descartado         |   ☐    |    —    |

Volte para o acesso do corretor e ligue a "Nova interface" antes de seguir.

## Situações mais raras

### Lembrete

Prepare o lead C agora, logo antes da linha 47: o servidor recolhe o lead novo que fica sem resposta.

| Nº  | O que fazer                                                                     | O que deve acontecer                                                                                | iPhone | Android |
| --- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | :----: | :-----: |
| 45  | Ponha o celular no fuso de Tóquio e, no lead A, escolha uma data e a hora 10:00 | A janela, o cartão e o computador mostram 10h, no horário de São Paulo                              |   ☐    |    —    |
| 46  | Ao escolher a data, tente um dia que já passou e outro daqui a mais de 90 dias  | O calendário não deixa escolher nenhum dos dois                                                     |   —    |    ☐    |
| 47  | No lead C, toque no despertador e, assim que a janela sumir, toque no do lead A | O C mostra uma frase explicando por que não pode; o do A abre (talvez no segundo toque). Nada trava |   ☐    |    ☐    |

Volte o fuso ao automático depois da linha 45.

### Tela pequena e leitor de tela

| Nº  | O que fazer                                                                                                        | O que deve acontecer                                                                 | iPhone | Android |
| --- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | :----: | :-----: |
| 48  | No aparelho de tela menor, com letra grande e o teclado aberto, repita a linha 39                                  | A frase da recusa aparece inteira, logo acima dos botões                             |   ☐    |    ☐    |
| 49  | Ligue o leitor de tela (VoiceOver no iPhone, TalkBack no Android) e passe pelos cartões da lista, sem abrir nenhum | Ele diz nome, prazo, situação e o que fazer; o despertador é lido com o nome do lead |   ☐    |    ☐    |
| 50  | Com o leitor ligado, abra um lead de teste e passe pelo topo, pela etapa e pelas abas                              | Cada botão é lido pelo nome, e a etapa, por extenso                                  |   ☐    |    ☐    |
| 51  | Com o leitor ligado, repita a linha 39                                                                             | A frase da recusa é falada sozinha, sem precisar procurar por ela                    |   ☐    |    ☐    |

### Toques rápidos, notificações e ligações

Nas linhas 53, 54 e 57, a notificação precisa chegar com o app fora da tela: com ele na frente, ela talvez não apareça.

| Nº  | O que fazer                                                                                                                                                                                                                                                                   | O que deve acontecer                                                                            | iPhone | Android |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | :----: | :-----: |
| 52  | No lead A, toque em "Mais ações" e escolha uma ação enquanto a lista de ações ainda está subindo                                                                                                                                                                              | A lista fecha e a janela escolhida abre; a tela não trava                                       |   ☐    |    ☐    |
| 53  | Vá para outro app, escreva como lead B e **não** toque na notificação. Abra o app, abra "Mais ações" do lead A, puxe a central de notificações e toque na do B                                                                                                                | A lista de ações do A fecha e aparece a tela do lead B                                          |   ☐    |    ☐    |
| 54  | Faça o mesmo com a janela "Lembrar depois" do lead A aberta, no lugar de "Mais ações"                                                                                                                                                                                         | A janela fecha sem marcar lembrete no A nem no B, e aparece a tela do lead B                    |   ☐    |    ☐    |
| 55  | Com "Mais ações" do lead A aberta, ligue do telefone dele para o corretor e atenda                                                                                                                                                                                            | Dá para atender; ao desligar, a tela do A responde aos toques, e nenhuma ação foi feita sozinha |   ☐    |    ☐    |
| 56  | Em um lead de teste com "Retomar contato" e mensagem recebida há menos de 24 horas, toque nesse botão                                                                                                                                                                         | A conversa abre com o teclado pronto para escrever                                              |   ☐    |    ☐    |
| 57  | Só se o corretor participar de duas contas no app (em Configurações aparece "Alterar conta"); se não, pule. Peça que escrevam como um **lead de teste da outra conta** (se ela não tiver um, pule também) e, com uma janela do lead A aberta, toque na notificação desse lead | A janela fecha sem enviar nada, e o app passa para a conversa desse lead, na outra conta        |   ☐    |    ☐    |
| 58  | Com o lead A aberto no celular e uma resposta pela metade, outra pessoa, no computador e com o acesso da supervisão, passa o A para o corretor de teste                                                                                                                       | O app avisa que o lead não está mais com você e volta à lista; nada é enviado                   |   ☐    |    —    |

## No fim

- ☐ Peça à supervisão para encerrar os pedidos de teste que ainda estiverem abertos e para devolver o lead A ao corretor.
- ☐ Cancele as visitas de teste, também no CRM, e confira, no computador, se não sobrou lembrete.
- ☐ **Saia da conta nos dois aparelhos.** Sem isso, eles continuam recebendo as notificações do corretor.

**O que não deu certo** (número da linha, aparelho e o que apareceu; uma foto da tela ajuda):
