# Ligações Meta com o app fechado (etapa 2) — desenho

Data: 26/12/2026. Aprovado pelo Felipe em 26/12/2026.

## Intenção

A etapa 1 (testada no iPhone em 26/12) toca e atende ligações da Meta só com o app aberto. Corretor não fica com o app aberto: o celular precisa tocar como ligação com o app fechado ou em segundo plano, no iPhone e no Android, e parar de tocar quando a vez passa, a ligação termina ou o próprio corretor atende em outro aparelho.

## Objetivos, não objetivos, o que seria fracasso

- Objetivo: tocar, atender e recusar (passar a vez) a partir do app fechado, nos dois sistemas.
- Não objetivo: ligação de saída, áudio wzz, mudar a roleta.
- Fracasso: qualquer efeito para quem usa o app oficial do Chatwoot ou para inboxes sem ligação Meta; celular tocando depois que a ligação acabou; desligar no cliente por erro do app.

## Restrições

- Servidor: mudança inerte para quem não usa o app Arqos; produção só com OK do Felipe.
- Segredo (chave APNs `.p8`) só na configuração do servidor, cadastrado pelo Felipe; nunca em repositório, nota ou mensagem.
- No iPhone, push de chamada (PushKit) obriga a mostrar a tela de ligação do sistema na hora; push comum não toca como ligação.
- A parte nativa que toca já existe no app (`modules/chatwoot-calls`), herdada do app oficial; mudança nativa exige build novo.

## Caminhos considerados

1. **Push de chamada pelo servidor, reutilizando o nativo do app oficial (escolhido).** O servidor manda o mesmo formato de push que o nativo já entende; o app adapta a adoção da chamada ao contrato Arqos. Menor mudança nativa.
2. Push comum de notificação ("ligação chegando, abra o app"). Simples, mas não toca como ligação e não cabe nos 15 s da vez.
3. Manter o app vivo em segundo plano com o socket. O iPhone não permite; no Android gasta bateria e é derrubado pelos fabricantes.

## Contrato entre servidor e app

### Registro do aparelho (app → servidor)

`POST /api/v1/notification_subscriptions`, como hoje, com um campo a mais:

- iPhone, push de chamada: `subscription_type: 'apns_voip'`, `subscription_attributes: { devicePlatform, push_token, device_id, app_id }`.
- `app_id` é o identificador do app (`br.com.arqos.atendimento` ou `br.com.arqos.atendimento.dev`). O registro `fcm` do app Arqos já leva `app_id`.
- O servidor só manda push de chamada Arqos a registros cujo `app_id` começa com `br.com.arqos.atendimento`.

### Push "tocando" (servidor → aparelho), um por corretor chamado, a cada vez da roleta

Campos (no topo do payload no iPhone; em `data`, todos como texto, no Android):

| Campo | Valor |
|---|---|
| `type` | `voice_call.incoming` |
| `call_id` | id da chamada na Meta (o mesmo `call_id` do evento `whatsapp_call.incoming`) |
| `provider` | `whatsapp` |
| `backend` | `arqos` |
| `caller` | `{ "name": nome do contato, "phone": telefone }` — objeto no iPhone, texto JSON no Android |
| `inbox_name`, `inbox_id`, `account_id` | da inbox da chamada |
| `conversation_display_id` | id de exibição da conversa |
| `ring_seconds` | segundos da vez (15 ou 10) |

Não enviar `id` nem `conversation_id` (o nativo os leria como ids do app oficial) nem o SDP (não cabe e o app busca em `pending`).

- iPhone: APNs HTTP/2, `apns-push-type: voip`, `apns-topic: <app_id>.voip`, prioridade 10, `apns-expiration` = agora + `ring_seconds`. Autenticação por chave `.p8` (ES256) com id da chave e id do time, em configuração do servidor (`ARQOS_APNS_KEY`, `ARQOS_APNS_KEY_ID`, `ARQOS_APNS_TEAM_ID`, no mesmo mecanismo de `ARQOS_FIREBASE_*`). Sem a configuração, nada é enviado e nada quebra.
- Android: FCM só com `data` (sem bloco `notification`), prioridade alta, validade = `ring_seconds`, pelas credenciais `ARQOS_FIREBASE_*`, só para registros `fcm` de Android.
- Token recusado como inválido remove o registro.

### Push "parar de tocar"

Mesmos campos de identificação, com `type: voice_call.cancel` e `reason`:

| Situação | `reason` |
|---|---|
| a vez passou (hoje `whatsapp_call.withdrawn`) | `missed` |
| o próprio corretor atendeu em outro aparelho | `in-progress` |
| outro corretor atendeu | `in-progress` |
| a chamada terminou (hoje `whatsapp_call.terminated`) | `completed` |

Vai aos aparelhos de quem estava sendo chamado. Quando o próprio corretor atende em outro aparelho, o servidor passa também a transmitir `whatsapp_call.withdrawn` ao usuário (hoje não transmite); o aparelho que atendeu ignora, porque já está atendendo.

Os pushes saem fora da trava da conversa (job), para não segurar a roleta.

### O que o app faz

- Registra o token de chamada quando o usuário tem inbox com ligação Meta (`hasArqosMetaCalling`), mandando `app_id`. O registro do app oficial (inboxes de voz do upstream) fica como está.
- Chamada reportada pelo nativo com `backend: 'arqos'` (ou desconhecida do app, em conta com inbox Meta): o app busca `GET whatsapp_calls/pending`, completa a chamada com o SDP e o prazo e segue o caminho Arqos da etapa 1. Atender antes de a busca voltar espera por ela; se a chamada não estiver em `pending`, mostra "Esta ligação já foi atendida ou passou para outro corretor." e encerra a tela do sistema.
- Recusar pela tela do sistema manda `pass`. Nunca chama rota do app oficial para chamada Arqos.
- Nativo: o tempo de toque vem de `ring_seconds` (hoje fixo em 60 s); textos visíveis em português e sem "Chatwoot".

## Decisões do Felipe (26/12/2026)

- Autoriza a chave APNs no servidor e a cadastra ele mesmo quando a sessão do servidor pedir.
- Construir os dois caminhos (iPhone e Android); validar primeiro no iPhone, Android depois.
- Build `preview` (código embutido) para o teste, se necessário.
- A parte do servidor é executada pela sessão `cw-zuckzap`.

## Decisões do Claude

- Reutilizar o formato de push do app oficial com o campo extra `backend`.
- `conversation_display_id` em vez de `conversation_id`.
- Push fora da trava, com validade igual à vez, para push atrasado não tocar.
- Não mexer agora na duração da vez. Se o teste mostrar que acordar o app, buscar a chamada e conectar não cabe em 15 s, a saída prevista é o servidor dar mais tempo quando o toque vai por push — decisão posterior.

## Em aberto, só o teste resolve

- Tempo do toque no app fechado até o áudio, dentro da vez.
- Se o iPhone inicia o JavaScript ao atender pela tela bloqueada com o app morto.
- Android: permissão de tela cheia e limites de bateria dos fabricantes.
- Corretores do time só são chamados se estiverem "online" no servidor; conferir a presença deles com o app fechado.

## Pedido à parte para o servidor (achado do teste da etapa 1)

Ao fim da fila sem ninguém atender, quando a inbox não tem mensagem de não atendida, a chamada não é encerrada na Meta: quem ligou continua ouvindo chamar. Encerrar a chamada nesse caso.

## O que fica para quem constrói

Estrutura interna do envio no servidor (cliente APNs, jobs), nomes de classes, testes; no app, onde encaixar a adoção e a espera pela busca.
