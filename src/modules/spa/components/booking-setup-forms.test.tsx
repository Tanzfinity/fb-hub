import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { SpaRoom } from "../data";

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/components/forms/action-form", () => ({
  ActionForm: ({ children }: { children: React.ReactNode }) => <form>{children}</form>,
}));
vi.mock("@/components/forms/submit-button", () => ({
  SubmitButton: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
}));
vi.mock("../actions", () => ({ saveRoomCapacityAction: vi.fn() }));

import { RoomCapacityForm } from "./booking-setup-forms";

const room = (id: string, name: string) => ({ id, name, capacity: 1 }) as SpaRoom;

describe("RoomCapacityForm", () => {
  it("names its room in the label, so rooms can be told apart", async () => {
    for (const r of [room("r1", "Willow Room"), room("r2", "Birch Room")]) {
      const html = renderToStaticMarkup(await RoomCapacityForm({ orgSlug: "test", room: r }));
      const label = html.match(/<label[^>]*for="spa-cap-r\d"[^>]*>(.*?)<\/label>/)?.[1];
      expect(label).toContain(`${r.name}: guests at once`);
    }
  });

  it("gives every row the same width, so the Save buttons line up whatever the room is called", async () => {
    for (const r of [room("r1", "Yew"), room("r2", "The Old Orangery")]) {
      const html = renderToStaticMarkup(await RoomCapacityForm({ orgSlug: "test", room: r }));
      // A row of fixed width: the field takes the space that is left, the button keeps its own.
      expect(html).toMatch(
        /<div class="flex w-full max-w-xs items-end gap-3"><div class="min-w-0 flex-1">.*<\/div><button>Save<\/button><\/div>/,
      );
    }
  });
});
