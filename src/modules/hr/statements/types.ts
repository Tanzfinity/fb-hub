export type Union = {
  name: string;
  covers?: string;
  email: string;
  phone: string;
  address: string;
};
export type StatementBlock =
  { t: "h2" | "h3" | "p" | "li" | "link"; text: string } | ({ t: "union" } & Union);
export type StatementPerson = {
  membership_id: string;
  name: string;
  given_on: string | null;
  how: "app" | "paper" | "post" | null;
  opened: boolean;
  due_on: string | null;
  /** To be given (again) by `due_on`. */
  needs: boolean;
  /** People who worked here before 01/01/2027 get it from that day. */
  can_give: boolean;
};
export type StatementList = {
  today: string;
  can_edit: boolean;
  official: { version: number; source: string; published_on: string; read_on: string } | null;
  edition: {
    number: number;
    version: number;
    employer: string;
    unions: Union[];
    access_unions: Union[];
    content: StatementBlock[];
    changed_on: string;
    confirmed_at: string;
  } | null;
  people: StatementPerson[];
};
export type MyStatement = {
  content: StatementBlock[];
  given_on: string;
  how: "app" | "paper" | "post";
  employer: string;
};
export const HOW = ["app", "paper", "post"] as const;
