# Provedor secundário: textos propostos (rascunho 3, app → servidor/web)

De: cw-mobileapp-dev. 27/12/2026. A aprovar pelo Felipe antes de valer.

## Box 1 — primário Meta, lead não autorizou (202 com `alternate`)

| | pt-BR | en |
|---|---|---|
| Título | O lead ainda não autorizou ligações | The lead has not allowed calls yet |
| Texto | Deseja pedir autorização ou usar o número alternativo? | Ask for permission or use the alternate number? |
| Botão 1 | Pedir autorização | Ask for permission |
| Botão 2 | Usar número alternativo | Use alternate number |
| Botão 3 | Cancelar | Cancel |
| (i), alternativa ZuckZap | O número alternativo é outra linha de WhatsApp desta caixa de entrada. A ligação sai por ela na hora, sem depender da autorização do lead, mas ele verá um número diferente do desta conversa. A ligação fica registrada nesta mesma conversa. | The alternate number is another WhatsApp line of this inbox. The call goes out through it right away, without the lead's permission, but the lead will see a number different from this conversation's. The call is recorded in this same conversation. |
| (i), alternativa Meta | O número alternativo é outra linha de WhatsApp desta caixa de entrada. O lead verá um número diferente do desta conversa e também precisa autorizar ligações desse número. A ligação fica registrada nesta mesma conversa. | The alternate number is another WhatsApp line of this inbox. The lead will see a number different from this conversation's and must also allow calls from that number. The call is recorded in this same conversation. |

Nome do (i) para o leitor de tela (aprovado pelo Felipe em 27/12): "Sobre o número alternativo" / "About the alternate number".

Depois de "Pedir autorização" com sucesso, o app mantém o texto do aviso que já existe hoje (chave `PERMISSION_REQUESTED`, sem mudança; decisão do Felipe de 27/12): "Pedido de permissão enviado ao cliente. Você será avisado quando ele autorizar." / "Permission request sent to the customer. You will be notified when they allow the call."

## Box 2 — a linha alternativa é Meta (antes de discar por ela)

| | pt-BR | en |
|---|---|---|
| Título | Ligação pela Meta | Call through Meta |
| Texto | Esta ligação será completada pela Meta. É necessário pedir autorização ao lead para a ligação. Continuar? | This call will be completed through Meta. The lead must be asked for permission to be called. Continue? |
| Botão 1 | Continuar | Continue |
| Botão 2 | Cancelar | Cancel |

## Box 3 — a linha principal falhou e há alternativa (422 com `alternate`)

| | pt-BR | en |
|---|---|---|
| Título, `line_disconnected` | A linha principal está desconectada do WhatsApp | The main line is disconnected from WhatsApp |
| Título, `line_token_invalid` | A linha principal está com o acesso inválido | The main line's access is invalid |
| Título, `provider_unreachable` (só com alternativa Meta) | O serviço da linha principal está fora do ar | The main line's service is down |
| Título, `provider_error` (principal Meta, falha que não é autorização) | Não foi possível completar a ligação pela linha principal | The call could not be completed through the main line |
| Texto | Deseja ligar pelo número alternativo? O lead verá outro número. | Call through the alternate number? The lead will see another number. |
| Botão 1 | Usar número alternativo | Use alternate number |
| Botão 2 | Cancelar | Cancel |

Se a alternativa for Meta, o botão 1 leva ao Box 2.

## Avisos por `code` (sem alternativa, só aviso)

| `code` | pt-BR | en |
|---|---|---|
| `line_disconnected` | A linha está desconectada do WhatsApp. Avise o administrador. | The line is disconnected from WhatsApp. Tell the administrator. |
| `line_token_invalid` | A linha está com o acesso inválido. Avise o administrador. | The line's access is invalid. Tell the administrator. |
| `call_in_progress` | Já há uma ligação em andamento com este lead. | There is already a call in progress with this lead. |
| `line_changed` | A configuração de ligações desta caixa de entrada mudou. Tente ligar de novo. | The calling setup of this inbox has changed. Try calling again. |
| `calls_disabled` | As ligações estão desativadas nesta caixa de entrada. | Calls are turned off in this inbox. |
| `provider_unreachable` | O serviço de ligações não respondeu. Tente de novo em instantes. | The calling service did not respond. Try again shortly. |
| `dial_unconfirmed` | Não foi possível confirmar a ligação. Aguarde alguns segundos antes de tentar de novo. | The call could not be confirmed. Wait a few seconds before trying again. |
| `lines_busy` | Todas as linhas estão ocupadas. Tente de novo em instantes. | All lines are busy. Try again shortly. |
| `provider_error` | Não foi possível completar a ligação. | The call could not be completed. |
| `permission_rate_limited` | O pedido de autorização já foi enviado há pouco. Aguarde a resposta do lead. | A permission request was sent recently. Wait for the lead's answer. |
| `permission_request_failed` | Não foi possível enviar o pedido de autorização. Tente de novo. | The permission request could not be sent. Try again. |

Regra de exibição: se vier `code` conhecido, o cliente usa o texto da tabela; `code` desconhecido ou ausente, usa o `error` do servidor (como hoje); sem nenhum dos dois, o aviso genérico atual.
