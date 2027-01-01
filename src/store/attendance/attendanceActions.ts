import { createAsyncThunk } from '@reduxjs/toolkit';

import I18n from '@/i18n';

import { ConversationService } from '@/store/conversation/conversationService';
import { updateConversation } from '@/store/conversation/conversationSlice';
import { getHttpStatus, isCanceledError } from '@/utils/httpUtils';
import { buildClickBody, isMachineCode, parseMotivoMin } from './attendanceRules';
import { AttendanceService, getAttendanceErrorMessage } from './attendanceService';
import type {
  AttendanceActionBody,
  AttendanceActionResult,
  AttendanceStatus,
  MessageOptionItem,
} from './attendanceTypes';

/** Rejection payload; `code: 'MOTIVO_REQUIRED'` lets the adiar modal show it inline. */
export interface AttendanceError {
  code?: string;
  /** Raw `error` of a 422 when it is a machine code (e.g. 'fora_da_grade'). */
  reason?: string;
  message: string;
  /** HTTP 409: what was tapped no longer applies, so there is nothing to fix or resend. */
  conflict?: true;
  /** MOTIVO_REQUIRED: the minimum length the server asked for. */
  minimo?: number;
  /** MOTIVO_REQUIRED: the motive is also the feedback of a visit. */
  posVisita?: true;
}

export interface ClickOptionPayload {
  conversationId: number;
  item: MessageOptionItem;
  messageId: number;
  /** True when the click passed through a frame (motivo/bucket captured). */
  frameConfirmed?: boolean;
}

export interface RunAttendanceActionPayload {
  conversationId: number;
  body: AttendanceActionBody;
}

const toAttendanceError = (error: unknown): AttendanceError => {
  const data = (
    error as {
      response?: {
        data?: { code?: unknown; error?: unknown; minimo?: unknown; pos_visita?: unknown };
      };
    } | null
  )?.response?.data;
  const result: AttendanceError = { message: getAttendanceErrorMessage(error) };
  if (typeof data?.code === 'string' && data.code) result.code = data.code;
  if (getHttpStatus(error) === 422 && isMachineCode(data?.error)) result.reason = data.error;
  if (getHttpStatus(error) === 409) result.conflict = true;
  const minimo = parseMotivoMin(data?.minimo);
  if (minimo) result.minimo = minimo;
  if (data?.pos_visita === true) result.posVisita = true;
  return result;
};

/**
 * Narrows a rejection caught from `.unwrap()` of the attendance thunks. Their rejection
 * payload is an AttendanceError with a user-facing message; anything else (Error, RTK
 * SerializedError with `name`, non-objects) gets the generic error.
 */
export const narrowAttendanceError = (error: unknown): AttendanceError => {
  const e = error as {
    code?: unknown;
    reason?: unknown;
    message?: unknown;
    name?: unknown;
    conflict?: unknown;
    minimo?: unknown;
    posVisita?: unknown;
  } | null;
  const isAttendanceError =
    !!e &&
    typeof e === 'object' &&
    !(error instanceof Error) &&
    e.name === undefined &&
    typeof e.message === 'string' &&
    e.message.length > 0;
  if (!isAttendanceError) return { message: I18n.t('ATTENDANCE.ERROR') };
  const result: AttendanceError = { message: e.message as string };
  if (typeof e.code === 'string' && e.code) result.code = e.code;
  if (typeof e.reason === 'string' && e.reason) result.reason = e.reason;
  if (e.conflict === true) result.conflict = true;
  const minimo = parseMotivoMin(e.minimo);
  if (minimo) result.minimo = minimo;
  if (e.posVisita === true) result.posVisita = true;
  return result;
};

type ThunkConfig = { rejectValue: AttendanceError };

/**
 * Re-reads the conversation (status, labels, custom attributes) keeping its loaded
 * messages: the server sends only the last one, and `fetchConversation` would replace the
 * list with it. Best-effort: dispatch it without `unwrap`, so a failure never throws.
 */
const refreshConversation = createAsyncThunk<void, number>(
  'attendance/refreshConversation',
  async (conversationId, { dispatch }) => {
    const { conversation } = await ConversationService.fetchConversation(conversationId);
    dispatch(updateConversation(conversation));
  },
);

export const attendanceActions = {
  refreshConversation,

  clickOption: createAsyncThunk<void, ClickOptionPayload, ThunkConfig>(
    'attendance/clickOption',
    async ({ conversationId, item, messageId, frameConfirmed }, { dispatch, rejectWithValue }) => {
      try {
        await AttendanceService.click(
          conversationId,
          buildClickBody({ item, messageId, frameConfirmed }),
        );
      } catch (error) {
        if (isCanceledError(error)) throw error;
        return rejectWithValue(toAttendanceError(error));
      }
      // Best-effort refresh: the click already succeeded.
      dispatch(refreshConversation(conversationId));
    },
  ),

  runAttendanceAction: createAsyncThunk<
    AttendanceActionResult,
    RunAttendanceActionPayload,
    ThunkConfig
  >(
    'attendance/runAttendanceAction',
    async ({ conversationId, body }, { dispatch, rejectWithValue }) => {
      let result: AttendanceActionResult;
      try {
        result = await AttendanceService.action(conversationId, body);
      } catch (error) {
        if (isCanceledError(error)) throw error;
        return rejectWithValue(toAttendanceError(error));
      }
      dispatch(refreshConversation(conversationId));
      return result;
    },
  ),

  /** Resolves with the raw (snake_case) status; not stored in Redux. */
  fetchAttendanceStatus: createAsyncThunk<AttendanceStatus, number, ThunkConfig>(
    'attendance/fetchAttendanceStatus',
    async (conversationId, { rejectWithValue }) => {
      try {
        return await AttendanceService.status(conversationId);
      } catch (error) {
        if (isCanceledError(error)) throw error;
        return rejectWithValue(toAttendanceError(error));
      }
    },
  ),
};
