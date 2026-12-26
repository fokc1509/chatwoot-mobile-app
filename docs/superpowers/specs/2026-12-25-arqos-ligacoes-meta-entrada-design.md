# Ligações pela Meta no app — etapa 1: receber com o app aberto

Data: 25/12/2026. Decisões do Felipe nesta data; levantamento técnico em `docs/arqos/fase5-ligacoes-apos-upstream.md`.

## Para que serve

O corretor atende no celular, dentro do app Arqos Atendimento, a ligação de WhatsApp que o cliente faz para o número
oficial (inbox com ligação pela Meta). Hoje isso só funciona no painel web. Esta etapa cobre o app **aberto**; o aviso
com o app fechado, fazer ligação e a wzz são etapas seguintes.

## Objetivos

1. Com o app aberto e o corretor na vez da roleta, o celular toca (tela nativa de chamada no iPhone; tela do app e
   toque no Android), mostrando o nome do contato.
2. Atender conecta o áudio nos dois sentidos; mudo e viva-voz funcionam; desligar encerra para os dois lados; se o
   cliente desliga, a chamada some do app.
3. Não atender dentro do tempo da vez, ou tocar em Passar/Recusar, entrega a chamada ao próximo conforme a
   configuração da inbox no servidor.
4. Nada muda no servidor, e nada muda para quem usa o painel web ou o app oficial do Chatwoot.

## Fora desta etapa

Fazer ligação (e o pedido de permissão ao cliente); aviso com o app fechado (push de chamada); wzz; avisar o outro
aparelho do mesmo corretor; marca e idioma das telas nativas; qualquer mudança no servidor.

## O que não pode acontecer

- O app passar a registrar aparelho ou sincronizar chamadas pelo sistema de ligações do Chatwoot oficial
  (`voice_call.*`, token VoIP) por causa das inboxes da Arqos.
- Uma chamada tocando para o segundo corretor da roleta ser removida da tela porque a conversa pertence a outro.
- O corretor ficar preso numa tela de chamada que já acabou, ou a chamada continuar "em andamento" no servidor depois
  de encerrada no app.
- Pedir o microfone no meio dos 15 segundos da vez.

## Restrições

- Só código JavaScript/TypeScript: nenhum módulo nativo, dependência ou configuração de build muda, para carregar no
  build de desenvolvimento que já está no iPhone do Felipe.
- Edições mínimas nos arquivos do app oficial (delegações de uma linha), lógica em arquivos da Arqos, para os próximos
  merges do oficial continuarem simples.
- Testes contra a produção: nenhum teste automático chama o servidor; o teste real é combinado com o Felipe.

## Caminhos considerados

- **A. Adaptador no app (escolhido pelo Felipe).** Uma camada da Arqos traduz os avisos e as rotas de ligação do
  servidor da Arqos para a loja de chamadas, o motor de áudio (WebRTC) e a ponte com a chamada nativa que vieram do
  oficial. Tamanho médio; toca de 8 a 10 arquivos do oficial em pontos pequenos.
- **B. Telas e estado próprios**, reaproveitando só o motor de áudio. Menos toque no oficial, mas duplica telas, estado
  e a ponte nativa. Maior e mais sujeito a defeito.
- **C. O servidor imitar o contrato do oficial.** Mudança grande em produção; o painel web tocaria em dobro e o app
  oficial passaria a mostrar essas chamadas. Descartado.

## Como funciona (contrato do servidor, tag `v4.20.2-arqos7.27.4`)

- **Qual inbox:** inbox de API com `calling_enabled` verdadeiro e `whatsapp_calling_config.provider`. O provedor vem
  da configuração da inbox (decisão do Felipe): `meta` entra nesta etapa; `wzz` é ignorado por enquanto (não toca no
  app).
- **Avisos em tempo real** (canal do usuário): `whatsapp_call.incoming` (`call_id`, `sdp`, `from`, `conversation_id`
  = número visível da conversa, `inbox_id`, `account_id`, `contact_name`, `provider`, `ring_seconds`),
  `whatsapp_call.withdrawn` (a vez passou ou outro atendeu), `whatsapp_call.terminated` (`status`, `duration`).
- **Atender:** a oferta de áudio vem no aviso. O app gera a resposta completa (sem envio parcial de candidatos) e chama
  `POST inboxes/:id/whatsapp_calls/pre_accept {call_id, sdp}` — é aqui que a chamada é tomada. Quando o áudio conecta,
  `POST …/accept {call_id}`.
- **Passar/Recusar:** `POST …/pass {call_id}`. **Desligar:** `POST …/terminate {call_id}`.
- **Recuperar:** `GET whatsapp_calls/pending` devolve as chamadas tocando para o usuário, com a oferta.
- **Erros:** 409 no `pre_accept` = já atendida ou encerrada; 404 = não é mais a vez deste usuário; 401 = recusa de
  permissão; 500 sem corpo = falha na Meta (no `terminate` acontece quando o cliente já desligou).

## Desenho

1. **Reconhecer a inbox.** Seletor próprio da Arqos (`calling_enabled` + provedor `meta`). `getVoiceCallProvider`, do
   oficial, não muda: assim o registro de token VoIP e a sincronização do oficial continuam desligados.
2. **Entrada.** Os três avisos entram no tratador de tempo real por delegação. Um `incoming` válido (provedor `meta`,
   oferta presente, `ring_seconds` > 0) vira uma chamada na loja de chamadas do oficial, marcada como da Arqos
   (`backend: 'arqos'`), com o prazo da vez. Não se aplica a regra do oficial de ignorar chamada quando o usuário está
   offline: o servidor toca o responsável mesmo offline.
3. **Ações.** No topo de atender, recusar e encerrar da loja do oficial, uma delegação: se a chamada é da Arqos, quem
   age é o adaptador (rotas acima); senão, segue o caminho do oficial. O motor de áudio ganha um aviso de "conectou",
   usado para o `accept`.
4. **Prazo da vez.** O toque dura `ring_seconds` (não os 60 s do oficial). Ao vencer, a chamada sai da tela sem chamar o
   servidor (a roleta avança sozinha).
5. **Botão vermelho** (decisão do Felipe): "Passar" quando a conversa não tem corretor responsável e está na roleta;
   "Recusar" quando a conversa é do próprio corretor. Nos dois casos o app chama `pass`, e o servidor segue a
   configuração da inbox (time, agente padrão, mensagem de não atendida). Conversa que o app não conhece conta como
   roleta ("Passar").
6. **Proteção da roleta.** A limpeza do oficial que remove chamada de conversa de outro responsável não se aplica a
   chamadas da Arqos.
7. **Recuperação e outro aparelho.** O app consulta `pending` ao abrir, ao voltar para a frente e ao reconectar o
   tempo real; enquanto uma chamada da Arqos toca, consulta a cada poucos segundos e a remove se ela sumiu da lista
   (atendida em outro aparelho, por exemplo no computador do mesmo corretor).
8. **Microfone.** Usuário com acesso a alguma inbox com ligação pela Meta recebe o pedido de microfone ao abrir o app
   (uma vez), não na hora de atender.
9. **Erros para o corretor.** 409 e 404 ao atender: "Esta ligação já foi atendida ou passou para outro corretor.";
   401: aviso de permissão; falha de áudio ou da Meta: "Não foi possível conectar a ligação." e a chamada é encerrada
   também no servidor (`terminate`), para não ficar aberta. 500 no `terminate` é silencioso.
10. **Toque na conversa.** Tocar na chamada em andamento ou atendida abre a conversa quando o corretor tem acesso a
    ela; sem acesso, o app só mostra a chamada.

## Decisões do Claude (a conferir pelo Felipe)

- Segurar (hold) fica escondido nas chamadas da Arqos: o servidor não tem essa função, seria só silêncio local.
- iPhone usa a tela nativa de chamada mesmo com o app aberto, como o oficial: ela cuida do áudio e será necessária
  para o aviso com o app fechado.
- Textos novos em português e inglês; os textos fixos em inglês das telas nativas ficam para a etapa de acabamento.

## O que fica com quem constrói

Nomes de arquivos e funções do adaptador, o intervalo exato da consulta enquanto toca (entre 2 e 4 segundos), e a
forma dos testes (funções puras e redutores, no estilo do repositório).

## Como saber que deu certo

- Testes automáticos: mapeamento dos avisos, filtros de validade, delegações, prazo da vez, rótulo do botão,
  tratamento de cada erro, recuperação pelo `pending`, e que inbox da Arqos não ativa nada do sistema do oficial.
- Teste real, combinado com o Felipe: conversa de um celular dele atribuída ao usuário dele; ele liga para o número
  oficial e atende no app em até 15 s. Conferir: toca, atende, áudio nos dois sentidos, mudo, viva-voz, desligar pelo
  app, desligar pelo cliente, e uma vez em 4G/5G.
