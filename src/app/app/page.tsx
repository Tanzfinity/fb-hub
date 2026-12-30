import { redirect } from "next/navigation";
import { requireUser } from "@/core/auth";
import { listMyOrganisations, myEndedDemo } from "@/core/tenancy";

/** Entry point after sign-in: go to the user's organisation, or set one up. */
export default async function AppIndexPage() {
  await requireUser("/app");
  const organisations = await listMyOrganisations();
  if (organisations.length === 0) {
    // Somebody whose only business is a demo that is over is told so, not asked to set one up.
    const ended = await myEndedDemo();
    redirect(ended ? `/suspended/${ended.slug}` : "/onboarding");
  }
  redirect(`/app/${organisations[0].slug}`);
}
