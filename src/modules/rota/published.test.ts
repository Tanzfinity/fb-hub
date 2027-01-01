import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";
import { publishedMessage } from "./published";

const t = createTranslator({ locale: "en-GB", messages, namespace: "rota" });

describe("publishedMessage", () => {
  it("says only what was published when everybody can work their shifts", () => {
    expect(publishedMessage(t, { count: 2, opened: [] }, "Former colleague")).toBe(
      "2 shifts published. The team has been told.",
    );
    expect(publishedMessage(t, null, "Former colleague")).toBe("Nothing new to publish.");
  });

  it("names whose shifts are open now, and how many", () => {
    expect(
      publishedMessage(
        t,
        {
          count: 5,
          opened: [
            { membership_id: "a", name: "Ana Reed", shifts: 2 },
            { membership_id: "b", name: null, shifts: 1 },
          ],
        },
        "Former colleague",
      ),
    ).toBe(
      "5 shifts published. The team has been told. 3 shifts are open now, because these people do not work here on those days: Ana Reed (2), Former colleague (1).",
    );
  });
});
