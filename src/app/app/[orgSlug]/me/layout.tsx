import { DemoNote } from "@/components/app-shell/demo-note";

export default async function MeLayout({ children, params }: LayoutProps<"/app/[orgSlug]/me">) {
  const { orgSlug } = await params;
  return (
    <>
      <DemoNote slug={orgSlug} />
      {children}
    </>
  );
}
