# Meus leads no celular: roteiro de teste nos aparelhos

Para quem testa com o celular na mão. Cada linha tem uma ação e o que deve acontecer. Faça a Parte 1 inteira. A Parte 2 é de
situações mais raras e pode ficar para outro dia.

**Como marcar.** Cada linha tem uma coluna para o iPhone e outra para o Android. Onde há ☐, faça a linha nesse aparelho: troque
por ✅ se deu certo ou por ❌ se não deu. Onde há um traço (—), não precisa fazer nesse aparelho. Anote os ❌ no fim da folha,
com o número da linha.

## Antes de começar

> **Atenção: o app de teste fala com o servidor de produção, o mesmo que a equipe usa.** Mensagem enviada chega de verdade, e
> visita, descarte e pedido à supervisão ficam registrados de verdade. Faça ações **só com os leads de teste**. Nos outros
> leads, só olhe a lista: não abra, não responda e não use nenhum botão.

- ☐ App de teste instalado em um iPhone e em um Android, com as notificações permitidas. De preferência, um deles de tela pequena.
- ☐ **Acesso do corretor**: o usuário e a senha de um corretor comum (não administrador) que já pode usar a interface nova, com
  ligações liberadas.
- ☐ **Segundo acesso**: outro usuário, que não vai ligar a interface nova. Serve para ver que nada mudou para ele.
- ☐ Um computador aberto na interface nova, com o mesmo corretor.
- ☐ **Acesso da supervisão**, usado só na linha 40, e alguém da supervisão avisado de que vão chegar pedidos de teste.
- ☐ **Leads de teste combinados com o Felipe**, todos com telefones nossos, e um desses telefones à mão para escrever como lead:

| Lead | Como ele precisa estar                                                                     |
| ---- | ------------------------------------------------------------------------------------------ |
| A    | Em conversa com o corretor, com mensagem recebida hoje                                     |
| B    | Em conversa com o corretor, com a última mensagem recebida há mais de 24 horas             |
| C    | Recém-chegado, ainda sem nenhuma mensagem do corretor                                      |
| D    | Com uma visita que já passou                                                               |
| E, F | Podem sair da carteira: o E será passado à IA, e o F, descartado                           |
| G    | Em conversa com o corretor, sem ter sido mantido antes; serve para os pedidos à supervisão |
| H    | Igual ao G; serve para a interface antiga                                                  |
| I    | Já fez a visita, e ela está registrada como realizada                                      |

## Parte 1: o essencial

### Ligar a interface nova

| Nº  | O que fazer                                                       | O que deve acontecer                                                                            | iPhone | Android |
| --- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | :----: | :-----: |
| 1   | Entre com o segundo acesso e passe pelas abas, sem responder nada | Tudo como antes: a aba Conversas continua lá. No máximo, há a opção "Nova interface", desligada |   ☐    |    ☐    |
| 2   | Entre com o corretor e, em Configurações, ligue "Nova interface"  | A aba Leads entra no lugar de Conversas                                                         |   ☐    |    ☐    |
| 3   | Desligue a opção e ligue de novo                                  | A tela antiga volta inteira; depois, a nova volta                                               |   ☐    |    ☐    |

### A lista

| Nº  | O que fazer                                                         | O que deve acontecer                                                                                     | iPhone | Android |
| --- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | :----: | :-----: |
| 4   | Compare a lista do celular com a do computador                      | Os mesmos grupos, com as mesmas quantidades                                                              |   ☐    |    ☐    |
| 5   | Role a lista até o fim e volte                                      | Rola sem travar nem deixar buracos; os vendidos ficam no fim                                             |   ☐    |    ☐    |
| 6   | No meio da lista, toque em outro grupo na barra de cima             | Só aquele grupo aparece, a partir do primeiro lead                                                       |   ☐    |    ☐    |
| 7   | Busque um lead pelo nome, sem acento, e depois limpe a busca        | O lead aparece, mesmo se estiver em Parados; limpa, a lista volta completa                               |   ☐    |    ☐    |
| 8   | Pelo telefone do lead A, mande uma mensagem ao corretor             | Em segundos, o A aparece em "Precisam de você"                                                           |   ☐    |    ☐    |
| 9   | Deixe o A à vista no celular e responda a ele pelo computador       | O A muda de grupo, e a lista fica parada onde estava                                                     |   ☐    |    ☐    |
| 10  | Ponha o celular no modo escuro e olhe a lista, um lead e uma janela | Tudo se lê bem, sem texto apagado nem fundo branco                                                       |   ☐    |    ☐    |
| 11  | Ponha a letra do celular no maior tamanho e olhe as mesmas telas    | O texto quebra de linha, sem corte nem sobreposição; só a última fala e a anotação podem terminar em "…" |   ☐    |    ☐    |

Volte a letra e as cores ao normal antes de seguir.

### A tela do lead

| Nº  | O que fazer                                                                  | O que deve acontecer                                                                                     | iPhone | Android |
| --- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | :----: | :-----: |
| 12  | Abra o lead A                                                                | Aparecem nome, empreendimento, etapa, próxima ação e a conversa                                          |   ☐    |    ☐    |
| 13  | Toque na caixa de resposta                                                   | O teclado sobe sem cobrir a caixa; em cima ficam só o nome e os botões                                   |   ☐    |    ☐    |
| 14  | Escreva meia frase, vá à aba Ficha e volte à Conversa                        | A meia frase continua lá                                                                                 |   ☐    |    ☐    |
| 15  | Envie a mensagem                                                             | Ela aparece uma vez na conversa e chega ao telefone do lead                                              |   ☐    |    ☐    |
| 16  | Volte à lista arrastando da borda da tela (no Android, pelo gesto de voltar) | Volta à lista, no ponto em que estava                                                                    |   ☐    |    ☐    |
| 17  | Feche o app por completo, escreva como lead A e toque na notificação         | O app abre direto na tela do lead A                                                                      |   ☐    |    ☐    |
| 18  | Ligue para o lead A pela tela dele                                           | A ligação começa; ao desligar, a tela do lead está lá                                                    |   ☐    |    ☐    |
| 19  | Com o lead A aberto, ligue do telefone dele para o corretor e atenda         | O som funciona dos dois lados; ao desligar e tocar em voltar, vai à lista, e não a outra tela igual do A |   ☐    |    ☐    |

### Nada pode faltar na conversa

Nas duas linhas, as 30 mensagens são numeradas (1, 2, 3…) e saem do telefone do lead A.

| Nº  | O que fazer                                                                                           | O que deve acontecer                                      | iPhone | Android |
| --- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | :----: | :-----: |
| 20  | Com a conversa aberta, ligue o modo avião, mande as 30 mensagens, religue a internet e role para cima | Os números de 1 a 30 aparecem em ordem, sem faltar nenhum |   ☐    |    ☐    |
| 21  | Com a conversa aberta, vá para outro app por 10 minutos, mande mais 30, volte e role para cima        | De novo, todos os números em ordem, sem faltar nenhum     |   ☐    |    ☐    |

### Lembrar depois

| Nº  | O que fazer                                                                    | O que deve acontecer                                                                                    | iPhone | Android |
| --- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | :----: | :-----: |
| 22  | No cartão do lead A, toque no despertador, escolha "Amanhã às 9h" e anote algo | Aviso "Lembrete marcado"; no computador, o lembrete do A está no mesmo dia, às 9h, com a mesma anotação |   ☐    |    ☐    |
| 23  | Abra o A, vá em "Mais ações", "Mudar lembrete", e escolha outra data e hora    | O cartão mostra a data nova                                                                             |   ☐    |    ☐    |
| 24  | Abra de novo o lembrete e toque em "Remover lembrete"                          | Aviso "Lembrete removido"; o cartão volta a ficar sem lembrete                                          |   ☐    |    ☐    |

### As outras ações

Ficam em "Mais ações", na tela do lead. Só com os leads de teste. Cada uma deve ter o mesmo resultado que tem no computador.

| Nº  | O que fazer                                                                              | O que deve acontecer                                                                                  | iPhone | Android |
| --- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | :----: | :-----: |
| 25  | Em "Mais ações", abra e cancele cada opção que abre uma janela                           | A lista de ações fecha antes de cada janela abrir; nada trava                                         |   ☐    |    ☐    |
| 26  | No lead A, agende uma visita para amanhã                                                 | Aviso de visita confirmada; o A vai para "Visita marcada", também no computador                       |   ☐    |    ☐    |
| 27  | No lead B, toque em "Retomar contato" ou, se não houver, na caixa de resposta            | Como passaram 24 horas, o app leva aos modelos de mensagem ou diz que só cabe um modelo               |   ☐    |    ☐    |
| 28  | No lead D, toque em "Voltar ao atendimento" e confirme                                   | Aviso "Acompanhamento da visita encerrado"; o D continua com o corretor                               |   ☐    |    —    |
| 29  | No lead G, toque em "Manter lead", escreva o motivo e confirme                           | Aviso "Lead mantido por 15 dias"; o G vai para Parados                                                |   ☐    |    —    |
| 30  | No lead G, toque em "Reabrir" e mantenha de novo, **sem** falar com o lead antes         | Aviso "Pedido enviado à supervisão", e nunca "mantido"; o cartão diz "Aguardando a supervisão"        |   ☐    |    —    |
| 31  | No lead B, toque em "Aguardar lançamento", escolha o empreendimento e confirme           | O B vai para Parados, em "Aguardando lançamento", ou com "Volta em" e a data, se o servidor já mandar |   —    |    ☐    |
| 32  | No lead B, toque em "Retomar" e confirme                                                 | O B sai de Parados                                                                                    |   —    |    ☐    |
| 33  | No lead E, toque em "Passar à IA" e confirme. Na lista, abra o E                         | O E aparece em "Com a IA"; ao abrir, mostra só um resumo, sem a conversa nem "Mais ações"             |   ☐    |    —    |
| 34  | No lead F, toque em "Descartar", escolha o motivo e confirme                             | Se descartou, o F some da lista; se virou pedido, o cartão diz "Aguardando a supervisão"              |   —    |    ☐    |
| 35  | Em "Manter lead" no A, escreva o motivo. Antes de confirmar, escreva como lead. Confirme | A janela fica aberta, o motivo não se perde, e uma frase pede para responder o lead antes             |   ☐    |    ☐    |

Se o A não tiver "Manter lead" na linha 35, responda a ele primeiro: a opção só aparece quando o lead não está esperando resposta.

### Sem internet

| Nº  | O que fazer                                    | O que deve acontecer                                                     | iPhone | Android |
| --- | ---------------------------------------------- | ------------------------------------------------------------------------ | :----: | :-----: |
| 36  | Na lista, ligue o modo avião e puxe para baixo | A lista continua lá, com o aviso "Não foi possível atualizar seus leads" |   ☐    |    ☐    |
| 37  | Religue a internet e toque em "Tentar de novo" | O aviso some e a lista se atualiza                                       |   ☐    |    ☐    |

### Três correções que valem também na interface antiga

Desligue a "Nova interface" para estas linhas e ligue de novo no fim.

| Nº  | O que fazer                                                                                                                                                 | O que deve acontecer                                                                      | iPhone | Android |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | :----: | :-----: |
| 38  | No lead H, toque em "Adiar contato?" e confirme com um motivo. Reabra e adie de novo, sem falar com ele                                                     | Na segunda vez, o aviso é "Pedido enviado à supervisão", e não "Contato adiado"           |   ☐    |    —    |
| 39  | No lead I, toque em "Adiar contato?" e confirme com um motivo de 6 letras                                                                                   | A janela pede pelo menos 20 letras, e não 5, e guarda o que foi escrito                   |   —    |    ☐    |
| 40  | Peça o descarte do lead I e depois agende uma visita para ele. Entre com o acesso da supervisão e toque em "Descartar" no pedido antigo, dentro da conversa | Uma frase diz que o pedido foi cancelado por causa da visita; o lead **não** é descartado |   ☐    |    —    |

## Parte 2: situações mais raras

### Lembrete

| Nº  | O que fazer                                                                     | O que deve acontecer                                                                                | iPhone | Android |
| --- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | :----: | :-----: |
| 41  | Ponha o celular no fuso de Tóquio e, no lead A, escolha uma data e a hora 10:00 | A janela, o cartão e o computador mostram 10h, no horário de São Paulo                              |   ☐    |    —    |
| 42  | Ao escolher a data, tente um dia que já passou e outro daqui a mais de 90 dias  | O calendário não deixa escolher nenhum dos dois                                                     |   —    |    ☐    |
| 43  | No lead C, toque no despertador e, assim que a janela sumir, toque no do lead A | O C mostra uma frase explicando por que não pode; o do A abre (talvez no segundo toque). Nada trava |   ☐    |    ☐    |

Volte o fuso ao automático depois da linha 41.

### Tela pequena e leitor de tela

| Nº  | O que fazer                                                                             | O que deve acontecer                                                                 | iPhone | Android |
| --- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | :----: | :-----: |
| 44  | No aparelho de tela menor, com letra grande e o teclado aberto, repita a linha 35       | A frase da recusa aparece inteira, logo acima dos botões                             |   ☐    |    ☐    |
| 45  | Ligue o leitor de tela (VoiceOver no iPhone, TalkBack no Android) e passe pelos cartões | Ele diz nome, prazo, situação e o que fazer; o despertador é lido com o nome do lead |   ☐    |    ☐    |
| 46  | Com o leitor ligado, abra um lead e passe pelo topo, pela etapa e pelas abas            | Cada botão é lido pelo nome, e a etapa, por extenso                                  |   ☐    |    ☐    |
| 47  | Com o leitor ligado, repita a linha 35                                                  | A frase da recusa é falada sozinha, sem precisar procurar por ela                    |   ☐    |    ☐    |

### Toques rápidos e notificações

| Nº  | O que fazer                                                                                           | O que deve acontecer                                                          | iPhone | Android |
| --- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | :----: | :-----: |
| 48  | Toque em "Mais ações" e escolha uma ação enquanto a lista de ações ainda está subindo                 | A lista fecha e a janela escolhida abre; a tela não trava                     |   ☐    |    ☐    |
| 49  | Com "Mais ações" do lead A aberta, escreva como lead B e toque na notificação                         | A lista de ações do A fecha e abre a tela do lead B                           |   ☐    |    ☐    |
| 50  | Em um lead de teste com "Retomar contato" e mensagem recebida há menos de 24 horas, toque nesse botão | A conversa abre com o teclado pronto para escrever                            |   ☐    |    ☐    |
| 51  | Com o lead A aberto e uma resposta pela metade, passe o A para outro corretor pelo computador         | O app avisa que o lead não está mais com você e volta à lista; nada é enviado |   ☐    |    —    |

## No fim

- ☐ Peça à supervisão para encerrar os pedidos de teste que ainda estiverem abertos.
- ☐ Cancele as visitas de teste e confira, no computador, se não sobrou lembrete.

**O que não deu certo** (número da linha, aparelho e o que apareceu; uma foto da tela ajuda):
