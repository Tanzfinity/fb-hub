import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import {
  channelProvider,
  createPreviewProvider,
  isValidRecipient,
  maskRecipient,
  STUB_PROVIDERS,
} from "./channels";
import { renderTemplate, sendTemplate, TEMPLATE_KEYS, type TemplateTranslator } from "./templates";

const t = createTranslator({
  locale: "en-GB",
  messages,
  namespace: "notifyChannels.templates",
}) as unknown as TemplateTranslator;

const values = {
  system: "Hotel PMS",
  property: "Oakmere House",
  hours: 3,
  task: "Fridge check",
  due: "14:00",
  date: "09/12/2026",
  start: "08:00",
  end: "16:00",
};

describe("templates", () => {
  it("every template has a subject, body and SMS text in en-GB, with no placeholders left", () => {
    for (const key of TEMPLATE_KEYS) {
      const email = renderTemplate(t, key, "email", values);
      const sms = renderTemplate(t, key, "sms", values);
      expect(email.subject).toBeTruthy();
      expect(email.text).toContain("Taventra Hub");
      expect(sms.subject).toBeNull();
      expect(sms.text.length).toBeLessThanOrEqual(160);
      for (const s of [email.subject, email.text, sms.text]) expect(s).not.toMatch(/[{}]/);
    }
    expect(renderTemplate(t, "integrationSyncFailed", "email", values).subject).toBe(
      "Hotel PMS has not updated for 3 hours",
    );
  });
});

describe("recipients", () => {
  it("accepts e-mail addresses and UK mobiles in +44 form only", () => {
    expect(isValidRecipient("email", "manager@example.test")).toBe(true);
    expect(isValidRecipient("email", "not an email")).toBe(false);
    expect(isValidRecipient("sms", "+447700900123")).toBe(true);
    expect(isValidRecipient("sms", "07700900123")).toBe(false);
    expect(isValidRecipient("sms", "+12025550123")).toBe(false);
  });

  it("masks recipients for logs", () => {
    expect(maskRecipient("email", "manager@example.test")).toBe("m***@example.test");
    expect(maskRecipient("sms", "+447700900123")).toBe("+44*******123");
  });
});

describe("providers", () => {
  it("defaults to the preview, which keeps the message in memory and logs no address or text", async () => {
    const lines: string[] = [];
    const preview = createPreviewProvider("email", { log: (l) => lines.push(l), keep: 2 });
    const result = await sendTemplate(
      { channel: "email", to: "manager@example.test", template: "taskOverdue", values },
      { t, provider: preview },
    );
    expect(result).toEqual({ status: "previewed", id: "preview-email-1" });
    expect(preview.previews()[0]).toMatchObject({
      to: "manager@example.test",
      subject: "Overdue: Fridge check",
    });
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain("manager@");
    expect(lines[0]).not.toContain("Fridge");
    await preview.send({ channel: "email", to: "a@b.co", template: "x", subject: "s", text: "t" });
    await preview.send({ channel: "email", to: "a@b.co", template: "y", subject: "s", text: "t" });
    expect(preview.previews().map((p) => p.template)).toEqual(["x", "y"]);
  });

  it("refuses invalid recipients before rendering or sending", async () => {
    const provider = createPreviewProvider("sms", { log: () => undefined });
    const send = vi.spyOn(provider, "send");
    expect(
      await sendTemplate(
        { channel: "sms", to: "07700900123", template: "shiftChanged", values },
        { t, provider },
      ),
    ).toEqual({ status: "disabled", reason: "invalid_recipient" });
    expect(send).not.toHaveBeenCalled();
  });

  it("picks the configured provider: preview by default, real names are inert stubs", async () => {
    expect(channelProvider("email", {}).key).toBe("preview");
    expect(channelProvider("sms", {}).key).toBe("preview");
    expect(channelProvider("email", { NOTIFY_EMAIL_PROVIDER: "off" }).key).toBe("off");
    const brevo = channelProvider("email", { NOTIFY_EMAIL_PROVIDER: "brevo" });
    expect(brevo).toMatchObject({ key: "brevo", implemented: false });
    // an unknown name, or an email provider asked for SMS, is off
    expect(channelProvider("sms", { NOTIFY_SMS_PROVIDER: "brevo" }).key).toBe("off");
    expect(channelProvider("email", { NOTIFY_EMAIL_PROVIDER: "made_up" }).key).toBe("off");
  });

  it("never lets a stub call the network", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    for (const p of STUB_PROVIDERS) {
      expect(p.implemented).toBe(false);
      expect(
        await p.send({ channel: p.channel, to: "x", template: "t", subject: null, text: "t" }),
      ).toEqual({
        status: "disabled",
        reason: "not_implemented",
      });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
