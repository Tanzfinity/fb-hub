import { DemoNote } from "@/components/app-shell/demo-note";

export default async function AccidentsLayout({
  children,
  params,
}: LayoutProps<"/app/[orgSlug]/issues/accidents">) {
  const { orgSlug } = await params;
  return (
    <>
      <DemoNote slug={orgSlug} />
      {children}
    </>
  );
}
