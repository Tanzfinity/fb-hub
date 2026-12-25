import { describe, expect, it } from "vitest";
import { isPushService } from "./push-services";

describe("isPushService", () => {
  it("accepts the browsers' own services", () => {
    for (const u of [
      "https://fcm.googleapis.com/fcm/send/abc:def",
      "https://jmt17.google.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/QAbc",
      "https://wns2-db5p.notify.windows.com/w/?token=abc",
    ])
      expect(isPushService(u), u).toBe(true);
  });
  it("refuses any other host, and look-alikes", () => {
    for (const u of [
      "https://push.example.test/x",
      "http://fcm.googleapis.com/x",
      "https://fcm.googleapis.com.evil.test/x",
      "https://evilfcm.googleapis.com/x",
      "https://storage.googleapis.com/x",
      "https://mail.google.com/x",
      "https://fcm.googleapis.com@evil.test/x",
      "https://user@fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "https://evilpush.apple.com/x",
      "https://evil.test/#.push.apple.com/",
      "https://evil.test\\@fcm.googleapis.com/",
      "nonsense",
    ])
      expect(isPushService(u), u).toBe(false);
  });
});
