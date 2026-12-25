import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { SearchField } from "@/components/ui/search-field";

/** Finds a person in the list under it. The words are in the address, so it works without JavaScript. */
export async function PeopleSearchForm({ action, q }: { action: string; q: string }) {
  const t = await getTranslations("peopleSearch");
  return (
    <form
      method="get"
      action={action}
      role="search"
      className="flex max-w-2xl flex-wrap items-center gap-2"
    >
      <SearchField
        id="people-q"
        name="q"
        label={t("label")}
        hideLabel
        defaultValue={q}
        maxLength={80}
        placeholder={t("label")}
        enterKeyHint="search"
        className="min-w-0 flex-1 basis-48"
      />
      <Button type="submit" variant="secondary">
        {t("search")}
      </Button>
      {q ? (
        <Link
          href={action}
          className="text-accent-text inline-flex min-h-11 items-center px-2 font-semibold hover:underline"
        >
          {t("showAll")}
        </Link>
      ) : null}
    </form>
  );
}
