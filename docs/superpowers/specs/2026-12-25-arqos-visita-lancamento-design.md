# Agendar visita, aguardando lançamento e motivo da fila no app Arqos Atendimento — design

Data: 2026-12-25 · Complemento da fase 4 (ações de atendimento). Aprovado pelo Felipe em 25/12/2026.

## Intenção

Entre 19/10 e 25/12/2026 o servidor foi de `v4.17.0-arqos7.15.0` para `v4.20.2-arqos7.27.4` e a web ganhou ações que o
app não conhece. O corretor fora do escritório precisa das mesmas: confirmar a visita do lead, estacionar o lead em
"aguardando lançamento" e retomá-lo. Sem isso, um botão novo do follow-up clicado no app vai como clique direto, sem o
modal que captura data ou motivo.

Regra herdada das fases 2 a 4 (decisão do Felipe, 18 e 19/10/2026): **comportamento igual ao da web**.

## Objetivos

1. **Agendar visita**: modal com data, horário e empreendimento → `agendar_visita`.
2. **Aguardando lançamento**: modal de motivo → `aguardar_lancamento`.
3. **Retomar atendimento**: confirmação → `retomar_atendimento`.
4. Atalho "É para marcar visita?" dentro do modal de adiar.
5. Botões do follow-up com frame `agendar_modal` / `aguardar_modal` abrem os modais certos.
6. Card da Fila de Ligações mostra o selo do motivo prioritário.

## Não-objetivos

- Mudanças no servidor (as rotas já existem em produção).
- Edição/exclusão de mensagem (`allow_message_edit`), página `/atendimento`, folha de ações da web
  (`AttendanceActionSheet.vue`): o app não tem essa folha; a regra do "cliente que volta" vive só nela e por isso
  **não** entra (chamada do Claude: o desenho aprovado a citava, mas o app não tem onde aplicá-la).
- Atualização do fork para o app oficial (trabalho seguinte, desenho próprio).

## Anti-objetivos

- Regra diferente da web para quando cada item aparece.
- Qualquer mudança visível em inbox não comercial.
- Lista de empreendimentos ou grade de horários diferente da que o servidor aceita.

## Abordagens

- **A — portar igual à web, na estrutura da fase 4 (escolhida).** Regras puras em `src/store/attendance/`, modais em
  `src/screens/chat-screen/components/attendance/`, view-models testados com Jest sem biblioteca de RN. Menor risco,
  mesmo padrão já revisado.
- B — esperar a atualização do fork e fazer depois. Descartada: deixa a fase 4 incompleta atrás de um merge grande.
- C — portar também a folha de ações da web. Descartada: é tela nova, fora do pedido.

## Fonte da verdade (cw-arqos, tag `v4.20.2-arqos7.27.4`, clone em `~/dev/cw-arqos`)

- `app/javascript/dashboard/components/buttons/ResolveAction.vue` — quando cada item do menu aparece.
- `app/javascript/dashboard/components-next/ConversationWorkflow/AttendanceAgendarVisitaModal.vue` — modal da visita.
- `.../ConversationWorkflow/AttendanceAdiarModal.vue` — modal de motivo com `i18nScope` e o atalho.
- `app/javascript/dashboard/components/widgets/conversation/AttendanceFlowHost.vue` — orquestração e erros.
- `app/javascript/dashboard/helper/attendanceFlow.js` — `FRAME_FLOWS`, `INTERCEPT_ACTION_TYPES`.
- `app/javascript/dashboard/routes/dashboard/ligacoes/Index.vue` (`motivoLabel`) — selo da fila.
- `app/javascript/dashboard/i18n/locale/pt_BR/conversation.json` (`CONVERSATION.ATTENDANCE.*`) e o JSON que contém
  `LIGACOES.MOTIVO.*` — textos; copiar literalmente os de pt-BR.
- `app/controllers/api/v1/accounts/conversations/attendance_actions_controller.rb` — contrato.

## Contrato do servidor

`POST conversations/:id/attendance_action`, mesmo corpo de hoje mais campos extras:

| action_type | campos | sucesso | recusas (422) |
|---|---|---|---|
| `agendar_visita` | `data` (`YYYY-MM-DD`), `hora` (`HH:MM`), `empreendimento` | `{ ok: true, versao }` | `{ error }` com `terminal`, `linha_ia`, `formato`, `data_passada`, `fora_da_grade`, `empreendimento` |
| `aguardar_lancamento` | `motivo` (mín. 5) | 200 | `code: MOTIVO_REQUIRED`; `code: PENDENTE_SUPERVISAO` (com `error` já em português); `error: nao_aplicavel` |
| `retomar_atendimento` | — | 200 | — |

A web envia sempre `bucket` e `motivo` (nulos quando não usados) e espalha os campos extras no mesmo corpo.

## Comportamento

### Menu de ações (cabeçalho, tela de ações e menu da lista)

Só em inbox comercial (`isCommercialInbox`). Etiquetas da conversa decidem, como no `ResolveAction.vue`:

- `linhaCorretor` = etiquetas incluem `fup-corretor`; `aguardando` = incluem `aguardando-lancamento`.
- **Agendar visita**: `linhaCorretor`, em qualquer status (inclusive adiada e pendente).
- **Aguardando lançamento**: `linhaCorretor` e status aberto e não `aguardando`.
- **Retomar atendimento**: `aguardando`.
- **Adiar**: como hoje, mas some quando `aguardando` e quando a conversa está adiada.
- **Mover p/ IA** e **Descartar**: como hoje.

`attendanceMenuItems` passa a receber as etiquetas. Uma conversa adiada na linha do corretor deixa de ter menu vazio:
oferece Agendar visita. O botão principal do cabeçalho (`headerStatusAction`) não muda.

### Modal Agendar visita

- Data: de hoje em diante, "hoje" calculado em `America/Sao_Paulo`.
- Horário: 09:00 a 19:00 em passos de 30 min (21 opções).
- Empreendimento: `Vista Alta`, `BLVD Alti`, `Alameda` (lista fixa, como na web; o nome vai literal ao servidor).
- Confirmar desabilitado até os três estarem preenchidos.
- Pré-preenchimento: `custom_attributes.visita_agendada`, senão `visita_pre_reserva`. Data passada não é
  pré-preenchida; horário fora da grade e empreendimento desconhecido ficam em branco (comparação do nome sem
  diferenciar maiúsculas).
- Antes de abrir, rebusca a conversa (a IA pode ter gravado a pré-reserva depois da lista carregar); se falhar, usa a
  cópia do store.
- Recusa do servidor com código conhecido: mensagem em português dentro do modal, que fica aberto. Código
  desconhecido: alerta genérico já usado pelos outros fluxos.
- Sucesso: fecha e mostra "Visita confirmada".

### Modal Aguardando lançamento

O `AdiarModal` vira parametrizável por escopo de textos (adiar / aguardar), mesmo mínimo de 5 caracteres. No escopo
aguardar mostra o texto de ajuda; `MOTIVO_REQUIRED` mostra o erro no modal; `PENDENTE_SUPERVISAO` fecha o modal e
mostra o texto que o servidor mandou.

### Retomar atendimento

`ConfirmModal` com os textos de `RETOMAR_CONFIRM`.

### Atalho no adiar

No escopo adiar, o modal mostra "É para marcar visita?" com o link "Agendar visita": fecha o adiar e abre o fluxo de
agendar da mesma conversa. O servidor do adiar não é tocado.

### Botões do follow-up

`FRAME_FLOWS` ganha `agendar_modal → agendar_visita` e `aguardar_modal → aguardar_lancamento`; o legado por valor
ganha `aguardar_lancamento`. Como nos outros frames, o clique só é postado (com `frame_confirmed`) depois do sucesso
da ação.

### Fila de Ligações

`LigacaoItem` ganha `motivo: 'falha_template' | 'experimento_meta' | null`. O card mostra o selo com o texto da web;
motivo desconhecido ou ausente não mostra selo.

## Restrições

- Ramo `feat/arqos-visita-lancamento`, sobre `feat/arqos-acoes`.
- TypeScript; pt-BR em `src/i18n/pt_BR.json` e as mesmas chaves em `en.json`.
- Testes Jest de regras e view-models (sem biblioteca de teste de RN, como decidido na fase 2); a suíte tinha 526
  testes passando ao fim da fase 4 e deve continuar verde.
- Nenhuma publicação nem mudança no servidor.

## Fica com quem constrói

- Componente de data e de seleção de horário/empreendimento: reusar o que o app já tem (por exemplo o seletor de
  opções das telas de templates) antes de adicionar dependência; dependência nativa nova só se não houver alternativa,
  porque exigiria build novo.
- Onde o selo aparece dentro do card da fila.
- Sem teste em aparelho nesta etapa (decisão do Felipe): a validação é por testes automáticos, tipos e lint.
