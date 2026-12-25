import { headers } from "next/headers";
import { accentStyle } from "./accent";

/** The frame around the guest screens: the place's name, theme and one colour. No Taventra sign-in or menu. */
export async function GuestShell({
  title,
  theme,
  accent,
  children,
}: {
  title: string;
  theme: "light" | "dark";
  accent: string | null;
  children: React.ReactNode;
}) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <>
      <ThemeScript theme={theme} nonce={nonce} />
      <main
        id="main"
        data-look="sunrise-colours"
        style={accentStyle(accent)}
        className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8"
      >
        <h1 className="text-2xl font-bold break-words">{title}</h1>
        {children}
      </main>
    </>
  );
}

/** The business picks light or dark; a member of staff's own saved choice must not show here. */
export function ThemeScript({ theme, nonce }: { theme: "light" | "dark"; nonce?: string }) {
  const html = `document.documentElement.dataset.theme=${JSON.stringify(theme === "dark" ? "dark" : "light")}`;
  return (
    <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: html }} />
  );
}
