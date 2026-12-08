// Email and SMS channels for notifications. Nothing here sends anything: the only provider
// that works is the development preview, which writes a redacted preview to the server log
// and keeps the latest previews in memory. Real providers are listed as stubs that refuse
// to send until one is chosen, built, contracted and switched on (docs/ACTIVATION.md).
//
//   NOTIFY_EMAIL_PROVIDER=preview | off | brevo | scaleway_tem | resend   (default preview)
//   NOTIFY_SMS_PROVIDER=preview | off | sms_unselected                     (default preview)
//
// In-app and push notifications are unchanged: they are created only by private.notify() in
// SQL and pushed by the send-push Edge Function.

export type Channel = "email" | "sms";

export type RenderedMessage = {
  channel: Channel;
  to: string;
  template: string;
  /** Email only. */
  subject: string | null;
  text: string;
};

export type SendResult =
  | { status: "previewed"; id: string }
  | { status: "disabled"; reason: "off" | "not_implemented" | "invalid_recipient" | "too_long" };

export interface ChannelProvider {
  key: string;
  channel: Channel;
  /** False for every provider except the development preview. */
  implemented: boolean;
  send(message: RenderedMessage): Promise<SendResult>;
}

const EMAIL = /^[^\s@<>(),;:"]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
/** UK mobile numbers in international form (+447…), 10 digits after the 44. */
const UK_MOBILE = /^\+447\d{9}$/;

export function isValidRecipient(channel: Channel, to: string): boolean {
  return channel === "email" ? to.length <= 254 && EMAIL.test(to) : UK_MOBILE.test(to);
}

/** The recipient as written to logs: enough to recognise, not enough to use. */
export function maskRecipient(channel: Channel, to: string): string {
  if (channel === "email") {
    const at = to.indexOf("@");
    return at > 0 ? `${to[0]}***${to.slice(at)}` : "***";
  }
  return to.length > 6 ? `${to.slice(0, 3)}*******${to.slice(-3)}` : "***";
}

/** Four concatenated SMS segments of 153 GSM characters. */
export const SMS_MAX_CHARS = 612;

export type Preview = RenderedMessage & { id: string; at: string };

/**
 * The development preview: never sends. Logs the channel, template, masked recipient and
 * length; keeps the full rendered message (with the real recipient) in memory only, for a
 * developer to look at, capped at the last `keep` messages.
 */
export function createPreviewProvider(
  channel: Channel,
  opts: { keep?: number; log?: (line: string) => void; now?: () => Date } = {},
): ChannelProvider & { previews(): readonly Preview[] } {
  const keep = opts.keep ?? 50;
  const log = opts.log ?? ((line: string) => console.info(line));
  const now = opts.now ?? (() => new Date());
  const kept: Preview[] = [];
  let seq = 0;
  return {
    key: "preview",
    channel,
    implemented: true,
    async send(message) {
      const id = `preview-${channel}-${++seq}`;
      kept.push({ ...message, id, at: now().toISOString() });
      if (kept.length > keep) kept.shift();
      log(
        JSON.stringify({
          scope: "notify-channels",
          event: "previewed",
          id,
          channel,
          template: message.template,
          to: maskRecipient(channel, message.to),
          chars: message.text.length,
        }),
      );
      return { status: "previewed", id };
    },
    previews: () => [...kept],
  };
}

/** A real provider that is not built or switched on: it refuses, and never calls anything. */
export function stubProvider(key: string, channel: Channel): ChannelProvider {
  return {
    key,
    channel,
    implemented: false,
    send: async () => ({ status: "disabled", reason: "not_implemented" }),
  };
}

const offProvider = (channel: Channel): ChannelProvider => ({
  key: "off",
  channel,
  implemented: false,
  send: async () => ({ status: "disabled", reason: "off" }),
});

/**
 * Real providers named in the repository's research, not built: email from
 * docs/EMAIL_PROVIDERS.md §1 (pilot shortlist, [S-off] research, none chosen). No SMS
 * provider has been researched, so SMS has one unnamed stub.
 */
export const STUB_PROVIDERS: readonly ChannelProvider[] = [
  stubProvider("brevo", "email"),
  stubProvider("scaleway_tem", "email"),
  stubProvider("resend", "email"),
  stubProvider("sms_unselected", "sms"),
];

const previews = {
  email: createPreviewProvider("email"),
  sms: createPreviewProvider("sms"),
};

type Env = Record<string, string | undefined>;

/** The provider configured for a channel; preview unless set, and a stub for any real name. */
export function channelProvider(channel: Channel, env: Env = process.env): ChannelProvider {
  const key =
    (channel === "email" ? env.NOTIFY_EMAIL_PROVIDER : env.NOTIFY_SMS_PROVIDER) ?? "preview";
  if (key === "preview") return previews[channel];
  if (key === "off") return offProvider(channel);
  return STUB_PROVIDERS.find((p) => p.key === key && p.channel === channel) ?? offProvider(channel);
}
