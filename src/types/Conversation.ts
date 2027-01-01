import { type Agent } from './Agent';
import { Channel, ConversationPriority, ConversationStatus, UnixTimestamp } from './common';
import { SLA, SLAEvent } from './common/SLA';
import { Contact } from './Contact';
import { Message } from './Message';
import { Team } from './Team';

export interface Conversation {
  accountId: number;
  additionalAttributes: ConversationAdditionalAttributes;
  agentLastSeenAt: UnixTimestamp;
  assigneeLastSeenAt: UnixTimestamp;
  canReply: boolean;
  anonymousCaller?: boolean;
  contactLastSeenAt: UnixTimestamp;
  createdAt: UnixTimestamp;
  customAttributes: Record<string, string>;
  firstReplyCreatedAt: UnixTimestamp;
  id: number;
  inboxId: number;
  labels: string[];
  lastActivityAt: UnixTimestamp;
  muted: boolean;
  priority: ConversationPriority;
  snoozedUntil: UnixTimestamp | null;
  status: ConversationStatus;
  unreadCount: number;
  uuid: string;
  waitingSince: UnixTimestamp;
  // Arqos: the 24-hour reply window as the server marks it (`janela_24h`, with the name the
  // transform gives it). `ate` in seconds; `lida` when the server itself goes by it.
  janela24H?: { ate: number | null; lida: boolean } | null;

  channel?: Channel;

  messages: Message[];

  lastNonActivityMessage: Message | null;

  meta: ConversationMeta;

  // Deprecated
  timestamp: UnixTimestamp;
  updatedAt?: UnixTimestamp;
  localStatusUpdatedAt?: UnixTimestamp;
  localStatusPreviousStatus?: ConversationStatus;

  slaPolicyId: number | null;

  appliedSla: SLA | null;

  slaEvents: SLAEvent[];
}

export interface ConversationListMeta {
  mineCount: number;
  unassignedCount: number;
  allCount: number;
}

export interface ConversationAdditionalAttributes {
  browser?: {
    deviceName: string;
    browserName: string;
    platformName: string;
    browserVersion: string;
    platformVersion: string;
  };
  referer?: string;
  initiatedAt?: {
    timestamp: string;
  };
  browserLanguage?: string;
  type?: string;
  // Arqos: whether the contact lets the company call them.
  callPermissionStatus?: string;
}
export interface ConversationMeta {
  sender: Contact;
  assignee: Agent;
  assigneeType?: 'User' | 'AgentBot' | null;
  team: Team | null;
  hmacVerified: boolean | null;
  channel: Channel;
}
