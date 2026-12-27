import { callLogger } from '@/services/voice/callLogger';
import type { AppDispatch, RootState } from '@/store';
import { selectUserId } from '@/store/auth/authSelectors';
import { askCallChoice } from '@/utils/callChoiceEvents';

import { canChoose } from './arqosChoiceGuard';
import {
  arqosOutboundActions,
  type ArqosAlternateOffered,
  type StartArqosCallParams,
} from './arqosOutboundActions';
import type { RequestArqosPermissionResult } from './arqosPermissionRequest';

// From an offer until the user's choice is carried out; taps meanwhile are ignored.
let isChoosing = false;

/** Asks the user what to do with an offer. Returns the call to place next, if any. */
const choose = async (
  dispatch: AppDispatch,
  getState: () => RootState,
  params: StartArqosCallParams,
  offer: ArqosAlternateOffered,
): Promise<StartArqosCallParams | null> => {
  const { reason, alternate } = offer;
  const { accountId, conversationDisplayId, line = 'primary' } = params;
  const session = { userId: selectUserId(getState()), accountId };
  // Checked after each wait. What came and went while a box was open is known to its host, which
  // then answers `cancel`.
  const isFree = () => canChoose(getState(), session);
  // The user may have changed the account while the call was placed.
  if (!isFree()) return null;

  let asking: Promise<RequestArqosPermissionResult> | undefined;
  const askPermission = () =>
    (asking ??= dispatch(
      arqosOutboundActions.requestPermission({ accountId, conversationDisplayId, line }),
    ).unwrap());

  // The box shows the progress of the request, which is over when it answers `ask`.
  const choice =
    reason === 'permission_required'
      ? await askCallChoice(
          { kind: 'permission', alternateProvider: alternate.provider },
          { ask: askPermission },
        )
      : await askCallChoice({ kind: 'line_failed', reason });
  if (choice === 'cancel' || !isFree()) return null;
  if (choice === 'ask') {
    const status = await askPermission();
    // The contact had allowed it already, and the user wanted to call.
    return status === 'approved' && isFree() ? params : null;
  }
  if (alternate.provider === 'meta') {
    const confirmation = await askCallChoice({ kind: 'meta_alternate' });
    if (confirmation !== 'continue' || !isFree()) return null;
  }
  // The placement checks that the inbox has this line, and loads the inboxes if needed.
  return { ...params, line: alternate.line, expectedProvider: alternate.provider };
};

export const arqosAlternateFlow = {
  /**
   * Calls the contact of a conversation and, when the server offers the inbox's alternate line, asks
   * the user what to do. Every further placement or request comes from a choice of theirs. Never
   * rejects; the notices are those of the actions.
   */
  run: async (
    dispatch: AppDispatch,
    getState: () => RootState,
    params: StartArqosCallParams,
  ): Promise<void> => {
    let next: StartArqosCallParams | null = params;
    try {
      while (next && !isChoosing) {
        const current: StartArqosCallParams = next;
        // eslint-disable-next-line no-await-in-loop
        const result = await dispatch(arqosOutboundActions.start(current)).unwrap();
        if (typeof result !== 'object' || isChoosing) return;
        isChoosing = true;
        try {
          // eslint-disable-next-line no-await-in-loop
          next = await choose(dispatch, getState, current, result);
        } finally {
          isChoosing = false;
        }
      }
    } catch (error) {
      callLogger.debug(`arqos alternate flow: failed (${(error as Error)?.name})`, '-');
    }
  },
};
