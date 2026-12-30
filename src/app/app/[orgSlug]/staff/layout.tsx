import { DemoNote } from "@/components/app-shell/demo-note";

export default async function StaffLayout({
  children,
  params,
}: LayoutProps<"/app/[orgSlug]/staff">) {
  const { orgSlug } = await params;
  return (
    <>
      <DemoNote slug={orgSlug} />
      {children}
    </>
  );
}
