import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ answer: {} as unknown }));
const rpc = vi.hoisted(() => vi.fn());

vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@/components/legal/public-footer", () => ({ PublicFooter: () => null }));
vi.mock("@/components/brand/logo", () => ({ Logo: () => null }));
vi.mock("@/components/forms/action-form", () => ({
  ActionForm: ({ children }: { children: React.ReactNode }) => <form>{children}</form>,
}));
vi.mock("@/components/forms/submit-button", () => ({
  SubmitButton: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
}));
vi.mock("@/app/(auth)/actions", () => ({ signOut: () => undefined }));
vi.mock("./actions", () => ({ acceptInvitation: () => undefined }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc, auth: { getUser: async () => auth.answer } }),
}));

import InvitePage from "./page";

const token = "a".repeat(43);
const open = async () =>
  renderToStaticMarkup(
    await InvitePage({ params: Promise.resolve({ token }) } as PageProps<"/invite/[token]">),
  );
/** What Supabase answers to somebody who is not signed in: an error, not an empty user. */
const signedOut = {
  data: { user: null },
  error: { name: "AuthSessionMissingError", message: "Auth session missing!", status: 400 },
};

beforeEach(() => {
  auth.answer = signedOut;
  rpc.mockResolvedValue({
    data: [
      { status: "valid", organisation_name: "Oakmere", role_name: "Staff", email: "a@example.com" },
    ],
    error: null,
  });
});

it("somebody who is not signed in can open an invitation", async () => {
  const html = await open();
  expect(html).toContain("createAccount");
  expect(html).toContain("signIn");
});

it("a session of an account that is gone counts as not signed in", async () => {
  auth.answer = {
    data: { user: null },
    error: { name: "AuthApiError", code: "user_not_found", status: 403 },
  };
  expect(await open()).toContain("createAccount");
});

it("a wrong link says so to somebody who is not signed in", async () => {
  rpc.mockResolvedValue({ data: [], error: null });
  expect(await open()).toContain("invalidBody");
});

it("the person invited can accept, somebody else is told", async () => {
  auth.answer = { data: { user: { email: "A@example.com" } }, error: null };
  expect(await open()).toContain("accept");
  auth.answer = { data: { user: { email: "b@example.com" } }, error: null };
  expect(await open()).toContain("wrongAccount");
});

it("when sign-in cannot be reached, the error page shows instead of a guess", async () => {
  auth.answer = { data: { user: null }, error: { name: "AuthRetryableFetchError", status: 503 } };
  await expect(open()).rejects.toThrow();
});

it("an invitation that could not be read is not called invalid", async () => {
  rpc.mockResolvedValue({ data: null, error: { code: "57014" } });
  await expect(open()).rejects.toThrow();
});
