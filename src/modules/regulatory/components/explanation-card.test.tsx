import { prerender } from "react-dom/static";
import { describe, expect, it } from "vitest";
import { ExplanationCard, type ExplanationLabels } from "./explanation-card";

async function html(node: React.ReactNode) {
  const { prelude } = await prerender(node);
  return new Response(prelude).text();
}

const labels: ExplanationLabels = {
  title: "Explanation",
  practice: "Practice explanation (picked from the text, no AI)",
  live: "AI explanation, checked against the text",
  points: "Main points",
  duties: "What it asks of businesses",
  dates: "Dates",
  stillToVerify: "Still to verify",
  seeSection: (s) => `See: ${s}`,
  dateKinds: {
    in_force: "comes into force",
    deadline: "deadline",
    consultation_closes: "consultation closes",
    other: "date",
  },
  infoOnly: "For information only, not legal advice.",
};

describe("ExplanationCard", () => {
  it("renders statements as text and links each to its section", async () => {
    const markup = await html(
      <ExplanationCard
        explanation={{
          method: "ai_practice",
          fields: {
            points: [
              {
                text: "<img src=x onerror=alert(1)>",
                anchors: ["section 2"],
                quote: "quoted words here",
              },
            ],
            duties: [],
            dates: [
              {
                text: "Starts",
                anchors: ["s1"],
                quote: "comes into force on",
                date: "2027-01-06",
                kind: "in_force",
              },
            ],
            still_to_verify: ["Check the exemptions"],
          },
        }}
        headings={new Map([["section 2", "Section 2"]])}
        labels={labels}
      />,
    );
    expect(markup).not.toContain("<img");
    expect(markup).toContain('href="#reg-section-2"');
    expect(markup).toContain("See: Section 2");
    expect(markup).toContain("See: s1");
    expect(markup).toContain("06/01/2027");
    expect(markup).toMatch(/06\/01\/2027(<!-- -->)? · (<!-- -->)?comes into force(<!-- -->)?:/);
    expect(markup).toContain("Practice explanation");
    expect(markup).toContain("Check the exemptions");
    expect(markup).toContain("For information only");
    expect(markup).not.toContain("What it asks of businesses");
  });
});
