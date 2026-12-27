# Ligações por ZuckZap: manter a ligação na troca de rede — desenho

Data: 26/12/2026. Aprovado pelo Felipe para começar (26/12, 22:32). Segunda etapa de `2026-12-26-arqos-ligacoes-zuckzap-design.md`.

## Para que serve

No teste de laboratório (iPhone, 26/12), trocar de Wi-Fi para 5G no meio de uma ligação ZuckZap derrubou a chamada, e o app levou 11 s para encerrá-la. O corretor na rua troca de rede o tempo todo; a ligação tem de sobreviver.

## Objetivos

- Uma ligação wzz ativa, ou de saída ainda chamando, continua depois de uma troca de rede ou de uma queda curta: o app refaz a conexão de áudio e a conversa segue.
- O corretor vê que o app está reconectando e, se não der, vê por que a ligação acabou.
- Mudo, viva-voz, espera e o contador continuam como estavam.

## Fora desta etapa

- Ligações pela Meta (o contrato da Meta não tem reoferta; o comportamento atual fica igual).
- Entrada wzz ainda não assumida (antes do `accept`): vale a regra atual, `pass`.
- Push/app fechado, linha acoplada, várias ligações por aparelho.

## O que não pode acontecer

- Qualquer mudança visível nas ligações pela Meta.
- Uma ligação sem áudio ficar aberta além do limite: sem reconexão em 20 s o app manda `terminate` (o conversor corta em 30 s).
- Duas conexões de áudio vivas ao mesmo tempo, ou microfone aberto depois do fim da ligação.
- Reconexão em laço que gaste bateria ou a vaga do conversor depois que a ligação acabou.

## Abordagens consideradas

1. **Conexão nova com `offer_id` novo (escolhida).** É o que o contrato do conversor prevê: fechar a conexão antiga, abrir outra, mandar `rtc_offer` novo na mesma chamada; o conversor troca a conexão sem derrubar a ligação. O app já faz quase isso quando o `accept` responde `rtc: "none"`.
2. **Reinício de ICE na mesma conexão.** Mais leve, mas o servidor declarou que não suporta.
3. **Só encerrar mais rápido.** Não resolve o problema do corretor.

## Contrato usado (já existente)

- `POST inboxes/:id/whatsapp_calls/rtc_offer { call_id, sdp, device_id, offer_id }` com `offer_id` NOVO e conexão nova; a antiga é fechada antes. 409 = ligação encerrada: fechar localmente, sem `terminate`. 404 e demais erros finais depois de assumida: `terminate`. 502/503/504/520–524/sem resposta: repetir com o mesmo `offer_id` (até 2 vezes), dentro do prazo.
- `rtc_config` renovado se vencido. Sempre com candidato de retransmissão exigido; nunca STUN do Google.
- Se uma segunda oferta encontra a primeira ainda em processamento, pode vir 502: a repetição resolve.

## Comportamento

- **Gatilhos**, só para chamada wzz assumida (entrada depois do `accept`; saída depois do `connect`): a conexão de áudio fica `disconnected` por 2 s ou `failed`; ou o aparelho muda de rede (tipo de rede ou perda/retorno de conectividade, via NetInfo) com a ligação aberta.
- **Durante a reconexão** a ligação continua ativa no app e no sistema (CallKit/Telecom), a tela mostra "Reconectando…", o contador segue. O corte atual de 4 s por conexão perdida não vale para wzz enquanto a reconexão estiver em curso.
- **Tentativas**: uma por vez; nova tentativa 1 s depois de uma falha repetível ou quando a rede volta; todas dentro de 20 s contados da perda. Sem rede nenhuma, o app espera a rede voltar dentro do mesmo prazo.
- **Sucesso**: áudio conectado na conexão nova; mudo, espera e viva-voz reaplicados; some o aviso.
- **Falha**: aos 20 s, ou em erro final, `terminate` e o aviso "A ligação caiu por falta de conexão."; em 409, fecha sem pedido.
- **Fim durante a reconexão** (usuário encerra, `terminated`, logout): a tentativa em curso é abandonada, nada novo é enviado além do `terminate` normal, a mídia é solta.
- **Saída ainda chamando**: reconecta do mesmo jeito; o atendimento (`accepted` ou `status`) recebido durante a reconexão não se perde.
- **Diagnóstico** (variante de desenvolvimento): o registro conta as reconexões e o tempo de cada uma.

## Testes

- Jest: gatilhos, prazo de 20 s, uma tentativa por vez, repetição, 409/404, fim durante a reconexão, estado de áudio preservado, atendimento durante a reconexão, Meta inalterada (os testes da Meta e o corte de 4 s continuam valendo para Meta).
- No aparelho, no laboratório: Wi-Fi → 4G/5G e volta, modo avião por 5 s e por 30 s, em ligação ativa e em saída chamando; iPhone e Android.

## Deixado para quem implementa

Nomes internos, onde mora o controlador de reconexão e a forma exata do aviso na tela, seguindo os padrões do código Arqos existente.
