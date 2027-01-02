# Meus leads no app Arqos Atendimento (corretor): design

Data: 2027-01-01 · Etapa 1, só o corretor. **Aprovado pelo Felipe em 01/01/2027**, com as telas e as diferenças em
relação à web (lista única, filtros, ações em Mais ações, Vendidos no fim).
Substitui `2026-12-26-arqos-leads-corretor-design.md`.
Telas: https://claude.ai/artifact/1iRa2oQLN568TkE7Lq6bPq (privado; claro e escuro). Onde divergirem, vale este texto.

## Intenção

O corretor abre o celular e vê qual lead precisa dele agora, com os mesmos grupos, nomes e regras que já usa no
computador. Hoje o app mostra conversas por atividade recente, e quem espera resposta se mistura com quem não espera.

## Decisões do Felipe

1. O app passa a acompanhar o formato novo da web (01/01/2027; substitui a decisão de 26/12/2026).
2. Primeiro o corretor; a supervisão depois, com desenho próprio (01/01/2027).
3. A interface antiga convive com a nova, por opção do usuário; funções novas vão só para a nova (26/12/2026).
4. Só Atendimento, nunca Relacionamento. Cores funcionais, sem obrigação com o design system (26/12/2026).

## Objetivos

- Aba **Leads** no lugar de Conversas, com a lista que o servidor já calcula.
- Tela do lead com etapa, próxima ação, Conversa, Ficha, ações e ligação.
- "Lembrar depois" e "Voltar ao atendimento", que o app ainda não tem, e as recusas novas do servidor.

## Fora

- Supervisão, alocar pela roleta, quadro em colunas, arrastar, tela dividida em tablet.
- Mudança no servidor. Seletor de templates. Redesenho de Caixa de entrada, Ligações e Ajustes.

## Não pode acontecer

- O app calcular grupo, motivo, etapa ou prazo. Ele só escolhe texto, cor e ordem a partir do que o servidor manda.
- Mudança visível para quem fica na interface antiga, fora a opção em Ajustes e as três correções listadas em "Ações".
- Dizer que o lead foi mantido quando virou pedido. Estado indicado só pela cor.
- Nome, telefone ou termo de busca em log.

## Abordagens

- **A. Lista agrupada com filtros, lead em tela cheia (recomendada).** Uma coluna rolável, urgentes primeiro. Cabe na mão e
  reaproveita a conversa de hoje.
- B. Quadro com colunas deslizando para o lado. Igual ao computador, mas mostra um grupo por vez e esconde o resto.
- C. Abrir a página da web dentro do app. Pouco código, mas a web exige 1024 px e perderia ligação, áudio e câmera do app.

## Acesso e troca de interface

- `GET arqos/meus_leads/acesso` decide: com `pode_usar`, aparece **Nova interface** em Ajustes. Consulta ao entrar, ao trocar de
  conta e na volta do segundo plano. Falha de rede mantém a última resposta da conta; sem nenhuma, a opção não aparece.
- **Começa desligada** e fica guardada no aparelho, por servidor, usuário e conta. Não lê nem grava a escolha da web
  (`arqos_nova_interface`): lá o corretor já começa na nova, e seguir isso trocaria a tela dele no app sem aviso.
- Sem a aba Conversas somem também a busca geral e as conversas que não são lead do corretor, como na web. Continuam a um toque,
  voltando à antiga.
- Barra na nova: Leads, Caixa de entrada, Ligações (quem tem acesso), Ajustes. Na antiga, a de hoje.
- Perdeu o acesso (`pode_usar` falso, ou 401/403 na lista): volta à antiga, sem sair da conta.
- `ARQOS_LEADS_ENABLED` em `src/constants/arqos.ts` desliga tudo numa versão nova do app.

## Lista

- `GET arqos/meus_leads` numa chamada só. Estado próprio em `src/store/lead/`, separado da lista de conversas, que a tela antiga
  limpa ao montar. Trocar de conta ou sair limpa, e resposta de conta anterior é descartada.
- **Recarga**, como na web: a cada 60 s com o app na frente, ao voltar do segundo plano, ao reconectar, ao fim de uma ação e por
  evento de conversa que esteja na lista ou seja do usuário; no máximo uma a cada 5 s. Puxar para baixo recarrega na hora.
  Parada com a interface antiga ativa.
- **Grupos** na ordem da web: Precisam de você, Em atendimento, Visita marcada, Pós-visita, Em negociação, Com a IA, Parados.
  Grupo vazio não aparece. Parados começa recolhido e se divide em Lembrar depois, Em espera, Aguardando lançamento e Fora do
  Chatwoot. Grupo desconhecido vindo do servidor vai para o fim, com título neutro, em vez de sumir.
- **Ordem dentro do grupo**: a de `stores/arqosMeusLeads.js`.
- **Filtros**: "Todos" e um por grupo com lead, com contagem. Tocar mostra só aquele grupo, já aberto. Se o grupo esvaziar,
  volta a "Todos". (Na web o botão rola até a coluna; numa coluna só, filtrar é mais direto.)
- **Busca** local por nome e empreendimento, sem acento. Abre Parados enquanto durar.
- **Vendidos** (30 dias), no fim da lista e só para consulta. Na web fica no topo; no celular empurraria os urgentes.
- **Cartão**: nome, última fala em uma linha, empreendimento, prazo de devolução em vermelho, estado em texto, o que fazer, e os
  selos da web (Sem confirmação, Visita vencida, Aguardando a supervisão, lembrete e anotação). Mesma lógica de `leadTexto.js`.
  O despertador abre "Lembrar depois"; não aparece em Com a IA.
- Estados: carregando, vazio, busca sem resultado, erro com "Tentar de novo". Com erro ou sem conexão, a lista anterior fica.

## Tela do lead

- **Topo**: voltar, nome, empreendimento, ligar (`useArqosCallButton`, com a linha alternativa) e **Mais ações**.
  Abaixo, prazo de devolução e janela de 24 h.
- **Etapa**: cinco marcas (Em atendimento, Visita marcada, Visitou, Em negociação, Venda) e o nome da atual por extenso, com a
  situação da negociação. Informativa.
- **Próxima ação**: regra de `proximaAcao.js`. "Retomar contato" leva à caixa de resposta ou, com a janela fechada, aos templates;
  as de visita abrem o agendamento.
- **Conversa**: mensagens e caixa de resposta de hoje. Com o teclado aberto, sobram só nome, ligar e Mais ações.
- **Ficha**: prazo para falar, visita, lembrete, telefone, e-mail, atributos preenchidos e etapas já vividas. O prazo vem de
  `GET conversations/:id/lembrete`, pedido só com a Ficha aberta; recusa ou falha apenas omite a linha.
- **Lead com a IA** (`pode_abrir` falso): só o resumo. O app não pede a conversa, que o servidor recusa.
- **Saiu da carteira** com a tela aberta: avisa e volta à lista. Antes de dizer que um lead não é dele, recarrega a lista uma vez.
- **Toda entrada leva para cá** na interface nova, se o lead está na lista recarregada: notificação, link, Caixa de entrada,
  Ligações, telas de chamada e conversas anteriores do contato. Senão, abre a tela de conversa atual. As telas de chamada
  precisam reconhecer a tela do lead como já aberta.

## Ações

Em **Mais ações**, um lugar só, alcançável das duas abas. Na web ficam na Ficha, que no celular exigiria rolar. Os cortes são
os de `LeadAcoes.vue`: Reabrir, Voltar ao atendimento, Agendar visita, Retomar, Lembrar depois ou Mudar lembrete, Manter lead,
Aguardar lançamento, Passar à IA, Descartar. Os modais atuais são reaproveitados.

- **Lembrar depois**: folha com o prazo atual, Hoje à tarde (15h, oferecido até as 14h), Amanhã às 9h, Em 3 dias e Escolher data
  (até 90 dias), sempre no horário de São Paulo; anotação de até 300 letras; remover; atalho para Manter lead.
- **Manter lead**: ao abrir, lê `attendance_action/status` para mostrar o mínimo do feedback pós-visita (`feedback_minimo`), o aviso de
  que vai à supervisão (`pedido_a_aprovar`) e a recusa antecipada (`pedido_vencido`). O aviso final vem da resposta
  (`pedido_enviado`) ou de `pedido_pendente` na lista recarregada: "Pedido enviado à supervisão" ou "Lead mantido por 15 dias".
- **Aguardar lançamento**: ganha o campo de empreendimento, com a mesma lista do agendamento e a sugestão do servidor.
- **Agendar visita**: se a confirmação não saiu ao lead (`confirmacao` `janela_fechada` ou `falhou`), o aviso diz isso.
- **Passar à IA** e **Descartar** voltam à lista.

### Recusas

O texto é o do servidor quando vem uma frase. Quando vem só um código (`fora_da_grade`, `sem_visita_vencida`, `nao_aplicavel`,
`MOTIVO_REQUIRED`), o app usa texto próprio, igual ao da web; código nunca aparece na tela. Código desconhecido com frase mostra a
frase; sem frase, o erro genérico. Manter lead não fecha nem perde o
motivo escrito.

### Correções que valem também na interface antiga (aprovadas; ramo `fix/arqos-recusas-atendimento`)

O servidor já aplica estas regras, e hoje o app age ou informa errado:

1. **Botão de um pedido já cancelado pela visita.** O app executa a ação e só depois repete o clique: o lead pode ser descartado
   e, em seguida, aparecer um erro. Passa a mandar `in_reply_to` em `attendance_action`, como a web; o servidor recusa antes de
   agir. O texto de um 409 aparece nos dois endereços, mesmo sem `code` (`interactive_messages` não o manda).
2. **Manter lead que virou pedido.** O app diz "Contato adiado por 15 dias" mesmo com `pedido_enviado`. Passa a dizer "Pedido
   enviado à supervisão".
3. **Mínimo do motivo.** O texto fixo fala em 5 caracteres; passa a usar `minimo` e `pos_visita`.

Os demais acréscimos aos modais (empreendimento, aviso de confirmação não enviada, avisos ao abrir) são só da nova, também
quando o modal abre por um botão dentro da conversa.

## Mudanças previstas no servidor

Avisadas pela sessão `cw-novaui` em 01/01/2027. Em produção desde 01/01/2027, 20h59 (4.20.2-arqos7.39.0); nomes finais:

- Aguardar lançamento passa a durar até 60 dias. Cada lead de `GET arqos/meus_leads` traz `lancamento_ate` (data em UTC, ou nulo).
  Com ela, o cartão e o topo da tela do lead dizem "Volta em DD/MM" ou, passada a data, "Volta vencida"; sem ela, tudo como hoje.
- A entrada pode ser recusada: 422 com `code` `PRAZO_VENCIDO` e a frase em `error`, que o app já mostra.
- Pedido de devolução já negado duas vezes perde a opção de negar. Interessa à supervisão; a faixa de aprovação mostra só as opções
  que o servidor mandar.

## Aparência e acessibilidade

- Cores do próprio app (`src/theme/colors`), nos mesmos papéis da web: fundo 100, texto 950, ponto 700, borda 400. Inter.
- Textos de `arqosLeads.json`, copiados para o i18n do app em pt-BR, com versão em en.
- Toque de 44 px; contraste de texto 4,5:1; leitor de tela diz nome, prazo, estado e ação; fonte grande quebra linha, não corta.

## Testes e aceite

Jest: textos e ordem com os mesmos casos dos specs da web, filtros, recarga, troca de conta, cortes das ações, recusas, escolha de
interface, destino da notificação. A interface antiga mantém os testes atuais sem alteração, salvo os das três correções.

No aparelho, iPhone e Android, só com lead de teste combinado com o Felipe:

1. Mensagem do lead sobe o cartão para Precisam de você; responder pela web o tira de lá.
2. Mesmo corretor no computador e no celular: mesmos grupos e contagens.
3. Lembrar, mudar e remover lembrete. Manter lead nos dois desfechos.
4. Agendar visita, aguardar lançamento, passar à IA e descartar têm o mesmo efeito da tela atual.
5. Notificação com o app fechado abre o lead. Ligar e receber ligação a partir da tela do lead.
6. Ligar e desligar a nova interface; quem não liga não percebe diferença. Escuro, fonte grande, sem conexão.

## A cargo de quem constrói

Nomes de componentes, animações, divisão em arquivos e como evitar que a tela do lead e `ChatScreen` dupliquem código.
Só JavaScript, sem módulo nativo novo. Ramo `feat/arqos-leads`, em `~/dev/cw-mobileapp-leads`.
