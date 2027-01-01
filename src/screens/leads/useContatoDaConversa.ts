import { useEffect, useRef } from 'react';

import { useAppDispatch } from '@/hooks';
import { addContact } from '@/store/contact/contactSlice';
import type { Conversation } from '@/types/Conversation';

/**
 * Reloading a conversation does not update the contacts, which are kept from one day to another: the
 * contact that came with it is written here. Not the one of the copy the screen opened with, which
 * may be older than what a contact event has already changed.
 */
export const useContatoDaConversa = (conversa: Conversation | undefined) => {
  const dispatch = useAppDispatch();
  const sender = conversa?.meta?.sender;
  const daCopia = useRef(sender);
  useEffect(() => {
    if (sender && sender !== daCopia.current) dispatch(addContact(sender));
  }, [sender, dispatch]);
};
