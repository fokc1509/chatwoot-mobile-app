# Leads do corretor no app Arqos Atendimento: design

Data: 2026-12-26 · Etapa 1 da nova cara do app (corretor). **Situação: SUBSTITUÍDA por `2027-01-01-arqos-meus-leads-celular-design.md`, não construir. Em 26/12/2026 o Felipe
esclareceu que a interface nova é para o Chatwoot na web; o aplicativo de celular não muda agora.**
Mockups: artefato privado "da383bc6", quadros H (Celular, meus leads; Celular, conversa). Onde este texto e o mockup
divergem, vale este texto (seção "O que muda em relação ao mockup").

## Intenção

O corretor abre o app para saber qual lead precisa dele agora. A lista atual é de conversas, por atividade recente: quem
espera resposta se mistura com quem não espera nada. A nova tela organiza os leads do corretor por urgência e põe a
etapa e a próxima ação no topo de cada um.

## Decisões do Felipe (26/12/2026)

1. A versão de celular vai para o app Arqos Atendimento, não para o Chatwoot no navegador.
2. Primeiro o corretor; a supervisão vem depois, com desenho próprio.
3. A interface antiga **convive** com a nova, e trocar de uma para a outra é **opção do usuário**, por enquanto. As funções
   e visões novas vão só para a nova; a antiga fica como está hoje.
4. Vale **só para o atendimento**. Relacionamento é outra equipe, outra função e outro momento, no mesmo software.
5. Cores funcionais (indicam o estado do lead); não precisa seguir o design system da Arqos.

## Objetivos

1. Interface nova, ligada pelo usuário, com a aba **Leads** no lugar de Conversas: leads do próprio corretor, em grupos por urgência, com busca e filtro por grupo.
2. Tela **Lead**: faixa de etapa, abas Conversa e Ficha, ações de atendimento e ligação.
3. A interface antiga continua igual, com os mesmos dados, a um toque de distância.

## Não objetivos

- Supervisão (decisões, equipe, cobrar) e quadro para tablet ou web.
- Mudança no servidor. Se a medição da seção "Volume" mostrar que é preciso, volta ao Felipe antes.
- Resposta sugerida pela IA. O servidor tem a rota `captain/tasks/reply_suggestion`, do Chatwoot; falta saber se está
  configurada e se responde com as regras da Arqos. Fica para desenho próprio.
- Redesenhar Caixa de entrada, Ligações e Ajustes: na interface nova elas aparecem como são hoje.
- Mudar ou corrigir a interface antiga, fora a opção de troca em Ajustes.

## Anti-objetivos

- Qualquer mudança visível para quem não tem inbox comercial.
- Mudança de comportamento em quem fica na interface antiga.
- Regra de ação diferente da que o app e a web já usam.
- Mostrar estado que o servidor não sustenta.

## Abordagens de convivência

- **A. Troca de interface pelo usuário (escolhida pelo Felipe).** Uma opção em Ajustes liga a interface nova; a antiga
  fica inteira do outro lado.
- B. Aba nova ao lado das atuais. Descartada pelo Felipe: mistura as duas e muda a antiga.
- C. Substituir Conversas. Contraria a decisão 3.

## Convivência

- **Opção "Nova interface"** em Ajustes, só para quem tem inbox comercial. Trocar é imediato, sem sair da conta.
- **Começa desligada**: quem atualizar o app vê a interface antiga até escolher a nova.
- A escolha fica no aparelho, por usuário e conta, e sobrevive a fechar o app.
- **Barra na nova**: Leads, Caixa de entrada, Ligações (quando o usuário tem acesso) e Ajustes. Abre em Leads.
  **Barra na antiga**: a de hoje, sem mudança.
- **Notificação e link**: na nova, conversa que atende à regra de pertencimento abre na tela Lead; qualquer outra abre na
  tela de conversa atual. Na antiga, tudo como hoje.
- Conversas que não são lead do corretor não aparecem em Leads. O menu de Leads tem **Voltar à interface antiga**.
- As duas, e o Chatwoot na web, usam o mesmo servidor: o que se faz numa aparece nas outras.
- Se o usuário perde a inbox comercial, o app volta à antiga e a opção some.
- `ARQOS_LEADS_ENABLED`, em `src/constants/arqos.ts`, desliga a novidade para todos numa versão nova do app.

### O que é compartilhado

Modais de atendimento, mensagens, caixa de resposta e ligação são os mesmos componentes. Mudança pedida aqui num deles
entra por parâmetro usado só pela interface nova; sem o parâmetro, o comportamento é o de hoje, com teste que o prove.

### Dados separados da lista atual

Na troca de interface as duas telas podem ter dados carregados. `ConversationScreen` chama `clearAllConversations()` ao montar e a cada filtro, e guarda uma única página corrente. Se a
aba Leads usasse esse armazenamento, uma tela apagaria ou filtraria a lista da outra.

- `src/store/lead/`: slice próprio com os leads, a carga e o erro.
- Com a interface antiga ativa, o slice de leads não carrega nem recebe eventos. Ao ligar a nova, carrega do zero.
- O `actionCable` alimenta os dois: os eventos `conversation.created`, `conversation.updated`,
  `conversation.status_changed`, `assignee.changed` e `message.created` atualizam também o slice de leads.
- `message.created` não traz espera, etiquetas nem situação; o grupo muda com o `conversation.updated` que vem em seguida.
- Um lead entra quando passa a atender à regra de pertencimento e sai quando deixa de atender.
- A tela Lead reaproveita mensagens e caixa de resposta de hoje, que leem `conversations`. Ela carrega a própria
  conversa com `fetchConversation` ao abrir e se a conversa sumir do armazenamento enquanto está aberta.
- Trocar de conta ou sair limpa o slice. Resposta de uma conta anterior é descartada.

## Só para o atendimento

Duas travas, ambas com regra que já existe no app:

1. **Opção de troca**: aparece se o usuário tem ao menos uma inbox com `isCommercialInbox`. Enquanto as inboxes carregam, não
   aparece.
2. **Lead**: só entra conversa de inbox com `isCommercialInbox`.

O Relacionamento é outra instalação (`relacionamento.arqos.online`) e, sem inbox comercial, não mostra a opção nem se o app
for apontado para ela. A conferir antes de publicar: que nenhuma inbox de lá tem `automacoes_comerciais` ou o antigo
`custom_button_labels` ligados.
Inboxes não comerciais do próprio Atendimento (avisos, por exemplo) também ficam fora.

## Quais leads aparecem

Conversa de inbox comercial, com o usuário como responsável, na linha do corretor (`fup-corretor` ou `remaxsf`), sem
`arqos` (não é lead), em situação aberta ou adiada. Descartado, reativação, inválido, opt-out e venda concluída (só
`cliente`) saem, porque ficam resolvidos. Administrador e supervisor veem só os leads em que são responsáveis.

## Grupos, na ordem de avaliação

Cada lead fica no primeiro grupo que atender. Na tela, os três últimos vêm no fim e recolhidos.

| Ordem | Grupo | Cor | Regra |
|---|---|---|---|
| 1 | Adiados | cinza | situação adiada, com a data de volta |
| 2 | Aguardando lançamento | cinza | etiqueta `aguardando-lancamento` |
| 3 | Fora do Chatwoot | cinza | etiqueta `lead_offline` |
| 4 | Precisam de você | laranja | `waitingSince > 0` ou lead novo |
| 5 | Cuidar da visita | roxo | pré-reserva a confirmar, pedido de remarcar ou visita que passou sem registro |
| 6 | Visita marcada | roxo claro | `stage:visitaagendada`, horário futuro e `visitaAgendada.status` `agendada` ou `confirmada_lead` |
| 7 | Avançando | verde | `stage:visitarealizada`, `stage:simulacao`, `stage:reserva` ou `stage:precadastro` |
| 8 | Esperando o lead | cinza | os demais |

- Adiado e aguardando lançamento vêm antes da urgência porque adiar não zera `waitingSince`.
- `lead_offline` é o espelho de um lead atendido fora do Chatwoot. Nasce sem mensagem e com `waitingSince` preenchido, então
  pareceria sempre atrasado. Fica visível, mas nunca urgente (**proposta do Claude, a confirmar pelo Felipe**).
- `waitingSince` nasce com a conversa ou com a mensagem do lead e zera com resposta pública de pessoa **ou da IA**. Por isso
  não basta: o lead que a IA respondeu e passou ao corretor chega com ele zerado. Daí a regra de lead novo.
- Ordem dentro do grupo: "Precisam de você", espera mais longa primeiro (lead novo conta desde a alocação); visitas, horário
  mais próximo primeiro; demais, atividade mais recente primeiro.

### Lead novo

Alocado ao usuário nos últimos 7 dias e sem contato dele depois disso.

- **Alocação**: em `corretorHistory`, o início da sequência atual de entradas do mesmo `agentId`, sem contar
  `ia_light_park`. O início, e não a última, porque `push_corretor` pode ser gravado depois da resposta.
- **Contato**: mensagem pública do usuário, ou template, depois da alocação. A lista não traz isso com segurança (a última
  mensagem pode ser nota ou atividade). Só para alocados há menos de 7 dias e com `waitingSince` zerado, o app busca a
  última página de mensagens, até 4 pedidos por vez, guarda o resultado e o atualiza pelos eventos.
- Limite conhecido: template sai com o usuário da IA como remetente, então um template automático também conta como contato.
- Sem alocação identificável (`pull_sync` grava sem `agentId`), vale só `waitingSince`.

### Visitas

- **Confirmar**: `visita-pre-reserva` com horário ainda futuro. O servidor recusa confirmar horário passado.
- **Remarcar**: `visitaAgendada.status` igual a `remarcar`, ou pré-reserva cujo horário passou há menos de 2 h.
- **Visita passou**: horário passado há no máximo 7 dias, sem etapa posterior, e `stage:visitaagendada` ou status
  `nao_compareceu` (o servidor tira a etiqueta no dia seguinte às 10h). O cartão oferece "Remarcar"; o
  comparecimento continua vindo do CV.
- O modal hoje prefere `visitaAgendada` a `visitaPreReserva`. Com pré-reserva ativa, a interface nova preenche com
  a pré-reserva. A antiga fica como está.

## Cartão do lead

Nome; última mensagem pública em uma linha (nota privada não aparece; anexo vira "Foto", "Áudio" ou "Arquivo"; se a
lista só trouxer nota ou atividade, a linha mostra a etapa);
empreendimento, quando houver; tempo de espera ou horário da visita; e o que fazer ("Responder", "Primeiro contato",
"Confirmar visita"). O estado aparece em texto, nunca só na cor.

- Busca local por nome, telefone e empreendimento nos leads carregados.
- Filtros no topo: um por grupo com lead, com a contagem.
- Puxar para baixo atualiza. Sem gesto de arrastar o cartão nesta etapa.
- Estados: carregando, vazio ("Nenhum lead com você agora"), busca sem resultado e erro com "Tentar de novo". Sem
  conexão, mantém o que já estava na tela e avisa.

## Tela Lead

**Topo**: voltar, nome, empreendimento, ligar (mesma regra e componente de hoje, `useArqosCallButton`) e menu.

**Faixa de etapa**: Em atendimento → Visita marcada → Visitou → Proposta → Venda. Mostra a etapa mais avançada pelas
etiquetas: `stage:visitaagendada`; `stage:visitarealizada`; `stage:simulacao`, `stage:reserva` ou `stage:precadastro`;
`cliente`. É informativa: Visitou, Proposta e Venda vêm do CV e não têm ação própria no app.

**Botão da próxima ação** na faixa: "Confirmar visita" com pré-reserva futura, "Remarcar visita" com visita gravada,
"Agendar visita" nos demais. Os três abrem o fluxo `agendar` existente. No servidor, agendar pelo corretor **já é**
confirmar; não há segundo passo.

**Aba Conversa**: lista de mensagens e caixa de resposta atuais, com templates, anexos, áudio e botões da cobrança.
A faixa de aprovação (`ApprovalBanner`) continua para quem pode aprovar.

**Aba Ficha**: visita (se o lead confirmou o lembrete, diz isso; data, hora, empreendimento e quem confirmou; `por` é o id do usuário, resolvido pela lista de
agentes, ou `lead`), telefone, e-mail, atributos preenchidos do contato
com o nome cadastrado na conta, etiquetas de etapa e as ações.

**Ações**: as de `attendanceMenuItems`, pelos fluxos de `AttendanceFlowProvider`: Agendar visita, Adiar 15 dias, Aguardar
lançamento, Retomar, Passar à IA e Descartar. Mesmos modais, motivos e recusas. Em lead adiado, também **Reabrir**, como no
cabeçalho atual. Sem "Desfazer", porque o servidor não oferece a volta.

**Depois da ação**: descartar ou passar à IA volta à lista com aviso, e o lead sai dela. Ao passar à IA, o servidor tira
o corretor da conversa; se o lead responder, em geral ele volta ao mesmo corretor. Descarte sem permissão e
segundo adiamento seguido dependem da supervisão: o lead fica na lista e o aviso diz que o pedido foi enviado.

- Hoje o app avisa "Contato adiado por 15 dias" mesmo quando o adiamento virou pedido. Na interface nova, o
  aviso certo sai pela etiqueta `mh-adiar-aprovacao` após recarregar a conversa. A antiga fica como está.
- `useAttendanceFlow().open` não devolve o resultado. A tela Lead reage à saída do lead do slice, não ao modal.

## O que muda em relação ao mockup

| Mockup | Aqui | Motivo |
|---|---|---|
| Grupo "Com a IA" | não existe | o servidor deixa o lead sem corretor ao passar à IA |
| Mudar para qualquer etapa | só agendar visita | as demais vêm do CV |
| "Marcar como confirmada" após agendar | não existe | agendar pelo corretor já confirma |
| Resposta sugerida pela IA | fora | ver não objetivos |
| "Desfazer" | não existe | sem ação inversa no servidor |
| "Confirmar visita" | "Cuidar da visita" | junta confirmar, remarcar e visita que passou |
| Aba "Equipe" | fora | etapa da supervisão |
| Fonte Geist | Inter, a do app | uma fonte só nas duas versões |

## Visual

- Tokens de estado em `src/theme/`, claro e escuro: `precisa`, `visita`, `avancando`, `espera`; cada um com fundo, texto
  e ponto. Usar `useTailwind()`, nunca o `tailwind` estático. Contraste mínimo 4,5:1 em texto.
- Alvos de toque de 44 px; leitor de tela anuncia nome, estado, espera e ação; fonte aumentada não corta nome nem ação.
- Tela larga (dobrável, tablet): a aba Leads usa uma coluna e abre a tela Lead cheia; sem duas colunas nesta etapa.
- Textos em pt-BR e en no padrão do i18n do app.

## Volume

A lista vem em páginas de 25 do servidor (`CONVERSATION_RESULTS_PER_PAGE`). Para agrupar certo é preciso ter todos os
leads do corretor, não só a primeira página.

- Carregar por `status=open`, `assignee_type=me`, `sort_by=waiting_since_asc`, página a página até acabar, e depois
  `status=snoozed`. Quem espera vem primeiro, então o topo fica certo já na primeira página.
- Uma só inbox comercial por conta (regra do servidor). As páginas entram na tela conforme chegam.
- As páginas são por deslocamento: se a fila muda durante a carga, um lead pode ser pulado. Ao terminar, comparar com
  `meta.mineCount` e, se faltar lead, repetir a carga uma vez.
- Teto de 20 páginas por situação; ao atingi-lo, avisar quantos leads estão na tela.
- O fim é a página vazia ou `mineCount` atingido (`allCount` ignora o responsável), não "menos de 20", regra da lista atual.
- **Antes de construir**: medir em produção, só leitura, quantos leads abertos e adiados tem cada corretor. Se o normal
  passar de 200, o desenho volta para avaliar uma rota própria no servidor.

## Testes e aceite

Jest nas regras puras (pertencimento, grupos, lead novo, ordem, etapa, próxima ação), no slice (paginação, troca de
conta, evento durante a carga), na escolha de interface e nos parâmetros dos componentes compartilhados. No aparelho, Android e iPhone, com o usuário de teste:

1. Mensagem do lead sobe o cartão para "Precisam de você"; responder pela **web** ou por Conversas o tira de lá.
2. Trocar de interface várias vezes não perde dados nem sessão, e a escolha continua após fechar o app.
3. Agendar, adiar, passar à IA e descartar têm na tela nova o mesmo efeito da atual.
4. Usuário sem inbox comercial não vê a opção. Quem fica na antiga não percebe diferença além da opção em Ajustes.
5. Modo escuro, fonte grande, sem conexão e volta do segundo plano.

## Execução

Ramo `feat/arqos-leads`, em `~/dev/cw-mobileapp-leads`, a partir de `origin/develop` (`f5e6614a`). O trabalho das ligações
ZuckZap segue em `feat/arqos-ligacoes-zuckzap`, na pasta principal; os pontos de contato prováveis são `Tabs.tsx`,
`actionCable.ts`, a tela de Ajustes e o botão de ligar. Só código JavaScript, sem módulo nativo novo.
