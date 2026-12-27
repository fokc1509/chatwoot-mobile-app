import type { LineProvider } from '@/services/voice/arqos/arqosCallTypes';

// Kept UI-free for store code, as toastEvents.

/**
 * `ask` for the contact's permission, use the `alternate` line, or `continue` with a Meta one.
 * `unavailable`: the user was never asked, because the box could not be shown.
 */
export type CallChoice = 'ask' | 'alternate' | 'continue' | 'cancel' | 'unavailable';

export type CallChoiceBox =
  | { kind: 'permission'; alternateProvider: LineProvider }
  | { kind: 'meta_alternate' }
  | {
      kind: 'line_failed';
      reason:
        | 'line_disconnected'
        | 'line_token_invalid'
        | 'provider_unreachable'
        | 'provider_error';
    };

/** What to do for a choice while the box still shows its progress. May be called twice. */
export type CallChoiceWork = Partial<Record<CallChoice, () => Promise<unknown>>>;

export type CallChoiceRequest = {
  id: number;
  box: CallChoiceBox;
  work?: CallChoiceWork;
  /** Whom the call is to: their name or phone. Another conversation may be on the screen. */
  lead?: string;
  /** To be called once the box is gone from the screen; only the first call counts. */
  settle: (choice: CallChoice) => void;
};

type Listener = (request: CallChoiceRequest) => void;

let host: Listener | null = null;
let pending: CallChoiceRequest | null = null;
let nextId = 1;

/**
 * Asks the user how to go on with a call. Resolves when the box is gone, so that another may open or
 * a call may start. One at a time: while one is open, and where none can be shown, it is
 * `unavailable`. One interrupted by a call, a logout or the app leaving the front is `cancel`, even
 * after the user chose.
 */
export const askCallChoice = (
  box: CallChoiceBox,
  work?: CallChoiceWork,
  lead?: string,
): Promise<CallChoice> => {
  const show = host;
  if (!show || pending) return Promise.resolve('unavailable');
  return new Promise(resolve => {
    const request: CallChoiceRequest = {
      id: nextId++,
      box,
      work,
      lead,
      settle: choice => {
        if (pending !== request) return;
        pending = null;
        resolve(choice);
      },
    };
    pending = request;
    show(request);
  });
};

/** For the host of the boxes, of which there is one. An open box is cancelled when it leaves. */
export const subscribeToCallChoices = (listener: Listener) => {
  host = listener;
  return () => {
    if (host !== listener) return;
    host = null;
    pending?.settle('cancel');
  };
};
