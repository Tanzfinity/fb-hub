import { getTranslations } from "next-intl/server";

/** What a task can be assigned to: nobody yet, a person, or anyone with a role. */
export async function AssigneeOptions({
  people,
  roles,
}: {
  people: { userId: string; name: string }[];
  roles: { id: string; name: string }[];
}) {
  const t = await getTranslations("tasks");
  return (
    <>
      <option value="">{t("unassigned")}</option>
      <optgroup label={t("people")}>
        {people.map((p) => (
          <option key={p.userId} value={`user:${p.userId}`}>
            {p.name}
          </option>
        ))}
      </optgroup>
      <optgroup label={t("roles")}>
        {roles.map((r) => (
          <option key={r.id} value={`role:${r.id}`}>
            {t("anyone", { role: r.name })}
          </option>
        ))}
      </optgroup>
    </>
  );
}
