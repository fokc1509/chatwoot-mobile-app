import type { Message } from '@/types/Message';

import {
  answered,
  asked,
  interrupted,
  isOnServer,
  joinNewestPage,
  OPENED,
} from '../messageHistory';

const entre = (de: number, ate: number) =>
  Array.from({ length: ate - de + 1 }, (_, i) => ({ id: de + i }) as Message);
const ids = (messages: Message[]) => messages.map(({ id }) => id);
const local = { id: 'uuid' } as unknown as Message;

describe('joinNewestPage', () => {
  const held = entre(1, 100);
  const juntar = (page: Message[], mark: number, loaded = held) =>
    ids(joinNewestPage(loaded, page, { mark, held: loaded }));

  it('joins a page that reaches back to the mark', () => {
    expect(juntar(entre(100, 119), 100)).toEqual(ids(entre(1, 119)));
  });

  it('a page that starts after the mark takes the place of what is loaded', () => {
    expect(juntar(entre(101, 120), 100)).toEqual(ids(entre(101, 120)));
  });

  it('also when the socket already brought all of the page', () => {
    const loaded = [...entre(1, 100), ...entre(121, 150)];
    expect(juntar(entre(131, 150), 100, loaded)).toEqual(ids(entre(131, 150)));
  });

  it('keeps what is newer than the page and what is not on the server', () => {
    const loaded = [...entre(1, 5), local, ...entre(151, 152)];
    expect(juntar(entre(131, 150), 5, loaded)).toEqual([...ids(entre(131, 152)), 'uuid']);
    expect(isOnServer(local)).toBe(false);
  });

  it('an empty page takes nothing away', () => {
    expect(juntar([], 0, [local])).toEqual(['uuid']);
  });

  it('takes the version of the page, except for what changed since it was asked for', () => {
    const before = entre(1, 3);
    const changed = { id: 2, content: 'by the socket' } as Message;
    const page = entre(1, 3).map(message => ({ ...message, content: 'by the page' }));
    const messages = joinNewestPage([before[0], changed, before[2]], page, {
      mark: 0,
      held: before,
    });
    expect(messages.map(({ content }) => content)).toEqual([
      'by the page',
      'by the socket',
      'by the page',
    ]);
  });
});

describe('the mark of continuity', () => {
  it('starts with nothing certain, until a page arrives', () => {
    expect(OPENED.mark).toBe(0);
    expect(answered(asked(OPENED), entre(81, 100), true).mark).toBeNull();
  });

  it('is the newest message of the server when it may have been interrupted, and stays', () => {
    const certain = answered(asked(OPENED), entre(81, 100), true);
    const first = interrupted(certain, [...entre(81, 100), local]);
    expect(first.mark).toBe(100);
    expect(interrupted(first, entre(81, 120)).mark).toBe(100);
    expect(asked(first).mark).toBe(100);
  });

  it('a page asked for before another interruption is certain only up to itself', () => {
    const waiting = interrupted(asked(interrupted(OPENED, [])), entre(1, 130));
    expect(answered(waiting, entre(101, 120), true).mark).toBe(120);
  });

  it('with the socket down it is not over either', () => {
    expect(answered(asked(OPENED), entre(81, 100), false).mark).toBe(100);
    expect(answered(asked(OPENED), [], false).mark).toBe(0);
  });
});
