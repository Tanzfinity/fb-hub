import { getTranslations } from "next-intl/server";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/data-table";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TableScroll } from "@/components/ui/table-scroll";
import { TintBox } from "@/components/ui/tint-box";
import { HR_KINDS, HR_SHAPE, SHAPE_VERSION, WORDS_IN } from "@/core/integrations/hr/shape";
import { exampleFile, MAX_FILE_ROWS } from "../files";
import { SaveButton } from "./send-forms";

/** The one layout, to show to a company: every field, what it means, and an example with made-up people. */
export async function LayoutView() {
  const t = await getTranslations("hr.partners");
  return (
    <TintBox
      heading="h2"
      tone="cream"
      title={t("layoutTitle")}
      count={t("version", { n: SHAPE_VERSION })}
      description={t("layoutHint", { rows: MAX_FILE_ROWS })}
    >
      <OpenRows>
        {HR_KINDS.map((kind) => (
          <OpenRow key={kind} title={t(`kinds.${kind}`)} meta={t(`about.${kind}`)}>
            <div className="flex flex-col gap-6">
              {(["out", "in"] as const).map((dir) => (
                <section key={dir} className="flex flex-col gap-3">
                  <h3 className="font-semibold">{t(dir === "out" ? "goesOut" : "comesIn")}</h3>
                  <TableScroll>
                    <Table>
                      <TableHeader>
                        <tr>
                          <TableHead>{t("column")}</TableHead>
                          <TableHead>{t("detail")}</TableHead>
                          <TableHead>{t("written")}</TableHead>
                          <TableHead>{t("sentWhen")}</TableHead>
                        </tr>
                      </TableHeader>
                      <TableBody>
                        {HR_SHAPE[kind][dir].map((f) => (
                          <TableRow key={f.key}>
                            <TableCell>
                              <code>{f.key}</code>
                            </TableCell>
                            <TableCell>{t(`fields.${f.key}` as "fields.name")}</TableCell>
                            <TableCell>
                              {WORDS_IN[kind]?.[f.key] && dir === "in"
                                ? WORDS_IN[kind]?.[f.key]?.join(", ")
                                : t(`types.${f.type}`)}
                            </TableCell>
                            <TableCell>{t(`class.${f.class}`)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableScroll>
                  <div className="flex flex-wrap gap-2">
                    {(["csv", "json"] as const).map((format) => (
                      <SaveButton
                        key={format}
                        label={t(format === "csv" ? "exampleCsv" : "exampleJson")}
                        file={{
                          name: `example-${kind.replace("_", "-")}-${dir}.${format}`,
                          type: format === "csv" ? "text/csv;charset=utf-8" : "application/json",
                          text: exampleFile(kind, dir, format),
                        }}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </OpenRow>
        ))}
      </OpenRows>
      <BoxBody>
        <p>{t("neverBank")}</p>
      </BoxBody>
    </TintBox>
  );
}
