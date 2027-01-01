import type { Conversation } from '@/types';
import { transformConversation, transformMessage } from '@/utils/camelCaseKeys';

import conversationReducer, { addConversation, addOrUpdateMessage } from '../conversationSlice';

// The lead's reply, or Meta's refusal, moves the 24-hour window with no notice of the conversation:
// the message itself brings it.
describe('24-hour window brought by a message', () => {
  const VENCIDA = { ate: 1_000, lida: true };
  const NOVA = { ate: 90_000, lida: true };
  const receber = (conversation?: object) => {
    const state = conversationReducer(
      undefined,
      addConversation(transformConversation({ id: 20, messages: [], janela_24h: VENCIDA })),
    );
    const message = { id: 1, conversation_id: 20, message_type: 0, created_at: 5, conversation };
    const { entities } = conversationReducer(state, addOrUpdateMessage(transformMessage(message)));
    return (entities[20] as Conversation).janela24H;
  };

  it('replaces the one of the conversation', () => {
    expect(receber({ unread_count: 1, janela_24h: NOVA })).toEqual(NOVA);
  });

  it('is kept when the message does not bring it', () => {
    expect(receber({ unread_count: 1 })).toEqual(VENCIDA);
    expect(receber()).toEqual(VENCIDA);
  });
});
