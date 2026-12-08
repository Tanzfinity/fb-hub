// Email and SMS templates. The words live in the en-GB messages file under
// notifyChannels.templates.<key> (subject, body, sms), rendered through next-intl: pass the
// translator from getTranslations("notifyChannels.templates") on the server, or
// createTranslator in tests.
import {
  channelProvider,
  isValidRecipient,
  SMS_MAX_CHARS,
  type Channel,
  type ChannelProvider,
  type SendResult,
} from "./channels";

export const TEMPLATE_KEYS = ["integrationSyncFailed", "taskOverdue", "shiftChanged"] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

type Values = Record<string, string | number>;
/** The part of a next-intl translator these templates need. */
export type TemplateTranslator = (key: string, values?: Values) => string;

export function renderTemplate(
  t: TemplateTranslator,
  template: TemplateKey,
  channel: Channel,
  values: Values,
): { subject: string | null; text: string } {
  if (channel === "sms") return { subject: null, text: t(`${template}.sms`, values) };
  return { subject: t(`${template}.subject`, values), text: t(`${template}.body`, values) };
}

/**
 * Renders and hands a message to the channel's configured provider. With the defaults that is
 * the development preview: nothing leaves the server.
 */
export async function sendTemplate(
  args: { channel: Channel; to: string; template: TemplateKey; values: Values },
  deps: { t: TemplateTranslator; provider?: ChannelProvider },
): Promise<SendResult> {
  if (!isValidRecipient(args.channel, args.to))
    return { status: "disabled", reason: "invalid_recipient" };
  const { subject, text } = renderTemplate(deps.t, args.template, args.channel, args.values);
  if (args.channel === "sms" && text.length > SMS_MAX_CHARS)
    return { status: "disabled", reason: "too_long" };
  const provider = deps.provider ?? channelProvider(args.channel);
  return provider.send({
    channel: args.channel,
    to: args.to,
    template: args.template,
    subject,
    text,
  });
}
