import type { Inbox } from '@/types/Inbox';
import type { ConversationStatus } from '@/types/common/ConversationStatus';
import {
  ATTENDANCE_MENU_FLOWS,
  attendanceMenuItems,
  headerStatusAction,
  isAttendanceInboxLoading,
  type AttendanceMenuItem,
} from '../attendanceMenu';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

const commercial = {
  id: 1,
  automacoesComerciais: { enabled: true, botoes: { enabled: true } },
} as unknown as Inbox;
const regular = { id: 2 } as unknown as Inbox;
const STATUSES: ConversationStatus[] = ['open', 'pending', 'snoozed', 'resolved'];

describe('attendanceMenuItems', () => {
  it('returns null for a non-commercial inbox (default menu)', () => {
    expect(attendanceMenuItems({ inbox: regular, status: 'open', labels: [] })).toBeNull();
    expect(attendanceMenuItems({ inbox: regular, status: 'pending', labels: [] })).toBeNull();
    expect(attendanceMenuItems({ inbox: regular, status: 'snoozed', labels: [] })).toBeNull();
    expect(attendanceMenuItems({ inbox: regular, status: 'resolved', labels: [] })).toBeNull();
  });

  it('treats an unknown inbox as loading: no status items, never the default menu', () => {
    expect(attendanceMenuItems({ inbox: undefined, status: 'open', labels: [] })).toEqual([]);
    expect(attendanceMenuItems({ inbox: null, status: 'open', labels: [] })).toEqual([]);
  });

  it('offers only Descartar for a pending conversation', () => {
    expect(attendanceMenuItems({ inbox: commercial, status: 'pending', labels: [] })).toEqual([
      'descartar',
    ]);
  });

  it('offers Descartar, Adiar and IA for an open conversation', () => {
    expect(attendanceMenuItems({ inbox: commercial, status: 'open', labels: [] })).toEqual([
      'descartar',
      'adiar',
      'ia',
    ]);
    expect(attendanceMenuItems({ inbox: commercial, status: undefined, labels: [] })).toEqual([
      'descartar',
      'adiar',
      'ia',
    ]);
  });

  it('offers no attendance item for a snoozed conversation (only reopen, as on the web)', () => {
    expect(attendanceMenuItems({ inbox: commercial, status: 'snoozed', labels: [] })).toEqual([]);
  });

  it('offers Adiar and IA for a resolved conversation (as on the web)', () => {
    expect(attendanceMenuItems({ inbox: commercial, status: 'resolved', labels: [] })).toEqual([
      'adiar',
      'ia',
    ]);
  });
});

describe('attendanceMenuItems by label', () => {
  const corretor = 'fup-corretor';
  const aguardando = 'aguardando-lancamento';

  it.each([
    ['open', [corretor], ['descartar', 'agendar', 'aguardar', 'adiar', 'ia']],
    ['open', [corretor, aguardando], ['descartar', 'agendar', 'retomar', 'ia']],
    ['open', [aguardando], ['descartar', 'retomar', 'ia']],
    ['pending', [corretor], ['descartar', 'agendar']],
    ['snoozed', [corretor], ['agendar']],
    ['snoozed', [], []],
    ['resolved', [corretor], ['agendar', 'adiar', 'ia']],
    ['resolved', [aguardando], ['retomar', 'ia']],
    ['pending', [aguardando], ['descartar', 'retomar']],
    ['snoozed', [aguardando], ['retomar']],
    ['open', undefined, ['descartar', 'adiar', 'ia']],
  ] as [ConversationStatus, string[] | undefined, AttendanceMenuItem[]][])(
    '%s with labels %j → %j',
    (status, labels, items) => {
      expect(attendanceMenuItems({ inbox: commercial, status, labels })).toEqual(items);
    },
  );

  it.each(STATUSES)('ignores the labels in a non-commercial inbox (%s)', status => {
    expect(attendanceMenuItems({ inbox: regular, status, labels: [corretor] })).toBeNull();
  });
});

describe('isAttendanceInboxLoading', () => {
  it('is true only while the inbox is not in the store', () => {
    expect(isAttendanceInboxLoading({ inbox: undefined })).toBe(true);
    expect(isAttendanceInboxLoading({ inbox: null })).toBe(true);
    expect(isAttendanceInboxLoading({ inbox: regular })).toBe(false);
    expect(isAttendanceInboxLoading({ inbox: commercial })).toBe(false);
  });
});

describe('headerStatusAction', () => {
  it('hides the button while the inbox is loading', () => {
    expect(headerStatusAction({ inbox: undefined, status: 'open', labels: [] })).toBe('hidden');
    expect(headerStatusAction({ inbox: undefined, status: 'resolved', labels: [] })).toBe('hidden');
  });

  it('keeps the stock toggle for a non-commercial inbox', () => {
    expect(headerStatusAction({ inbox: regular, status: 'open', labels: [] })).toBe('resolve');
    expect(headerStatusAction({ inbox: regular, status: 'pending', labels: [] })).toBe('resolve');
    expect(headerStatusAction({ inbox: regular, status: 'snoozed', labels: [] })).toBe('resolve');
    expect(headerStatusAction({ inbox: regular, status: 'resolved', labels: [] })).toBe('reopen');
  });

  it('uses Descartar for open/pending commercial conversations and reopen otherwise', () => {
    expect(headerStatusAction({ inbox: commercial, status: 'open', labels: [] })).toBe('discard');
    expect(headerStatusAction({ inbox: commercial, status: 'pending', labels: [] })).toBe(
      'discard',
    );
    expect(headerStatusAction({ inbox: commercial, status: 'snoozed', labels: [] })).toBe('reopen');
    expect(headerStatusAction({ inbox: commercial, status: 'resolved', labels: [] })).toBe(
      'reopen',
    );
  });
});

describe('headerStatusAction with labels', () => {
  it.each([undefined, regular, commercial])('is not changed by the labels (inbox %#)', inbox => {
    STATUSES.forEach(status => {
      const withoutLabels = headerStatusAction({ inbox, status, labels: [] });
      [
        ['fup-corretor'],
        ['aguardando-lancamento'],
        ['fup-corretor', 'aguardando-lancamento'],
      ].forEach(labels =>
        expect(headerStatusAction({ inbox, status, labels })).toBe(withoutLabels),
      );
    });
  });
});

describe('ATTENDANCE_MENU_FLOWS', () => {
  it('maps each menu item to its attendance flow', () => {
    expect(ATTENDANCE_MENU_FLOWS).toEqual({
      descartar: 'discard',
      agendar: 'agendar',
      aguardar: 'aguardar',
      retomar: 'retomar',
      adiar: 'adiar',
      ia: 'ia',
    });
  });
});
