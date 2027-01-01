import { Channel } from './common/Channel';
import type { TwilioContentTemplates, WhatsAppMessageTemplate } from './MessageTemplate';
import type { MetaInboxConfig } from '@/store/meta-template/metaTemplateTypes';

export type Inbox = {
  id: number;
  avatarUrl: string;
  channelId: number;
  name: string;
  channelType: Channel;
  phoneNumber: string;
  medium: string;
  additionalAttributes?: {
    agentReplyTimeWindowMessage?: string;
    // Hours to reply in an API inbox.
    agentReplyTimeWindow?: string | number;
  };
  provider?: string;
  voiceEnabled?: boolean;
  messageTemplates?: WhatsAppMessageTemplate[];
  contentTemplates?: TwilioContentTemplates;
  // `meta_inbox_config` (camelCased by transformInbox); enables Meta templates.
  metaInboxConfig?: MetaInboxConfig | null;
  // Arqos commercial automations (camelCased `automacoes_comerciais`); with `botoes`
  // enabled the inbox uses the attendance flow (see isCommercialInbox).
  automacoesComerciais?: {
    enabled?: boolean;
    botoes?: { enabled?: boolean } | null;
  } | null;
  // Legacy flag (`custom_button_labels`), only a fallback when the setting is absent.
  customButtonLabels?: { enabled?: boolean } | null;
  // Arqos calls on API inboxes (camelCased `calling_enabled` and `whatsapp_calling_config`).
  callingEnabled?: boolean;
  whatsappCallingConfig?: {
    id?: number;
    // 'meta' or 'wzz'.
    provider?: string;
    enabled?: boolean;
    defaultAgentId?: number | null;
    teamId?: number | null;
    // The server's WebRTC converter for ZuckZap calls.
    rtcBridge?: boolean;
    offerAlternate?: boolean;
    // The alternate call line.
    secondary?: { provider?: string; enabled?: boolean; rtcBridge?: boolean } | null;
  } | null;
};
