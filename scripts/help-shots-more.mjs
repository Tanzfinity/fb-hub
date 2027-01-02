// More help screenshots, for scripts/help-screenshots.mjs, in a shorter form:
//   shot(id, path, [controls to mark], options)
// Options: `as` (a person in users.json, else the owner), `property` (else Oakmere House),
// `device` (else "desktop"), `run(page)` to get the screen ready, `view(page)` for the part
// to bring to the middle ("first" for the first marked control; else the page scrolls only
// when a marked control would be off the screen), and `focus`, `wide`, `localOnly`,
// `signedOut` and `twoStep` as in the main script.

export function moreShots({ go, app, base, settle, centre, label, cover }) {
  const main = (page) => page.locator("main");
  // Controls, as functions of the page. `n` picks one of several, counted from 0.
  const button =
    (name, n = 0) =>
    (page) =>
      main(page).getByRole("button", { name }).nth(n);
  const link =
    (name, n = 0) =>
    (page) =>
      main(page).getByRole("link", { name }).nth(n);
  const field =
    (name, n = 0) =>
    (page) =>
      main(page).getByLabel(name).nth(n);
  const radio = (name) => (page) =>
    main(page)
      .locator("label:has(input[type=radio])")
      .filter({ hasText: new RegExp(`^\\s*${name}`) })
      .first();
  const heading = (name) => (page) => main(page).getByRole("heading", { name }).first();
  const text = (words) => (page) => main(page).getByText(words).first();
  const card = (words) => (page) => label(page, words);
  const row = (words) => (page) => main(page).locator("summary").filter({ hasText: words }).first();
  const tableRow = (words) => (page) => main(page).locator("tr").filter({ hasText: words }).first();
  const css = (selector) => (page) => main(page).locator(selector).first();

  /** When a control to mark is off the screen, scrolls until all of them are on it. */
  const showAll = async (controls) => {
    const page = controls[0].page();
    const boxes = [];
    for (const control of controls)
      boxes.push(await control.boundingBox({ timeout: 5000 }).catch(() => null));
    if (boxes.includes(null)) return;
    const { height } = page.viewportSize();
    const phone = height < 880;
    const [top, bottom] = phone ? [120, height - 90] : [120, height - 20];
    const first = Math.min(...boxes.map((b) => b.y));
    const last = Math.max(...boxes.map((b) => b.y + b.height));
    if (first >= 0 && last <= bottom) return;
    await page.evaluate(
      (by) => window.scrollBy({ top: by, behavior: "instant" }),
      (first + last) / 2 - (top + bottom) / 2,
    );
    await page.waitForTimeout(250);
  };

  /** The round question mark beside a page's title. */
  const helpButton = (page) =>
    page.locator("main [data-page-help] button, main button[data-page-help]").first();

  /** A field in the window that is open over the page. */
  const inWindow = (name) => (page) =>
    page.locator("dialog[open], [role=dialog]").getByLabel(name).first();

  const press = async (page, control) => {
    await control(page).click();
    await page.waitForTimeout(400);
    await settle(page);
  };

  /** The daily close of a month with a day to sign: last month's, when this one is too new. */
  const monthToSign = async (page) => {
    if (await link(/^Sign /)(page).count()) return;
    await press(page, link("Previous month"));
    await link(/^Sign /)(page).waitFor();
  };

  /** A small month of made-up accounts, up to the check: nothing is saved. */
  const checkAccounts = async (page) => {
    const rows = "Income\nRoom sales,42150\nExpenses\nSundries,212.40\nWages,15870";
    await css("#accounts-file")(page).setInputFiles({
      name: "November accounts.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        `Account,Nov 2026\n${rows}\nTotal expenses,16082.40\nNet profit,26067.60\n`,
      ),
    });
    await press(page, button("Check the file"));
    await heading("Check before you save")(page).waitFor();
    await page.waitForTimeout(300);
  };

  const shot = (id, path, marks, { run, view, ...rest } = {}) => {
    const options = {
      device: "desktop",
      property: rest.signedOut ? undefined : "Oakmere House",
      ...rest,
    };
    const { device, as, property, signedOut, twoStep } = options;
    return {
      id,
      ...options,
      session: JSON.stringify([device, as, property, signedOut, twoStep]),
      async prepare(page) {
        if (path !== null) await go(page, path.startsWith("http") ? path : app(path));
        if (run) await run(page);
        if (view) await centre((view === "first" ? marks[0] : view)(page));
        else await showAll(marks.map((mark) => mark(page)));
      },
      markers: (page) => marks.map((mark) => mark(page)),
    };
  };

  const phone = { device: "phone" };
  const staff = { ...phone, as: "staff", property: undefined };
  const brasserie = { property: "Oakmere Brasserie" };

  // Visitors to a real business do not see the note on the demo's public forms.
  const hideDemoNote = (page) =>
    page.evaluate(() => {
      const words = (element) => element?.textContent.trim() ?? "";
      let note = [...document.querySelectorAll("*")].findLast((element) =>
        words(element).startsWith("Demonstration:"),
      );
      while (note && words(note.parentElement) === words(note)) note = note.parentElement;
      note?.remove();
    });

  /** Opens an item in the list on the page by its words. */
  const openItem = (words) => async (page) => {
    const item = main(page).locator("a").filter({ hasText: words }).first();
    const more = button(/^Show more/)(page);
    while (!(await item.isVisible()) && (await more.isVisible())) await more.click();
    await item.click();
    await page.waitForTimeout(1200);
    await settle(page);
  };
  const steps =
    (...list) =>
    async (page) => {
      for (const step of list) await step(page);
    };
  const tab = (name) => (page) => press(page, (p) => main(p).getByRole("link", { name }).last());

  /** The month of Xero that waits to be checked, beside the one of Taventra Hub. */
  const openMonth = async (page) => {
    await press(page, link(/To check/));
    await page.waitForURL(/accounts=/);
    await settle(page);
  };

  const openBill = (supplier) => async (page) => {
    await press(page, (p) => main(p).getByRole("link", { name: supplier }).first());
    await page.waitForURL(/costs\/[0-9a-f-]{36}/);
    await settle(page);
  };

  return [
    // Guides: sign in, set up your business from the start
    shot(
      "signin",
      `${base}/sign-in`,
      [
        field("Email address"),
        field("Password"),
        button(/^Sign in/),
        link("Forgotten your password?"),
      ],
      { ...phone, signedOut: true },
    ),
    shot(
      "signin-forgotten",
      `${base}/forgot-password`,
      [field("Email address"), css("button[type=submit]")],
      { ...phone, signedOut: true },
    ),
    shot(
      "request-access",
      `${base}/request-access`,
      [field("Business name"), field("Work email"), button("Send request")],
      { ...phone, signedOut: true },
    ),
    // The person needs a grant from Taventra Hub to make a workspace (public.access_grants).
    shot(
      "start-workspace",
      `${base}/onboarding`,
      [
        field("Business or group name"),
        field("Workspace web address"),
        text("What kind of business is it?"),
      ],
      { localOnly: true },
    ),
    shot("home-setup", `${base}/app/harbour-inn`, [heading("Getting started")], {
      as: "other-business-owner",
      property: undefined,
      wide: true,
    }),
    shot(
      "settings-organisation",
      "/settings",
      [field("Business or group name"), text("Business types"), button("Save changes")],
      {},
    ),

    // Guide: your first shift
    shot(
      "staff-home",
      "",
      [
        link(/^Clock/),
        link(/^Tasks/),
        (page) =>
          page
            .getByRole("navigation")
            .last()
            .getByRole("link", { name: /^Checklists/ }),
        (page) => page.getByRole("navigation").last().getByRole("link", { name: /^Me/ }),
      ],
      staff,
    ),
    shot("staff-sop-list", "/sops", [link(/^Handwashing/)], staff),
    shot("staff-sop-read", "/sops", [button("I have read and understood this")], {
      ...staff,
      run: openItem(/^Handwashing/),
      view: "first",
    }),
    shot("staff-briefing", "/briefings", [button("I've read this")], {
      ...staff,
      run: openItem(/wedding|tonight|today/i),
      view: "first",
    }),

    // Guide: clock in and out
    shot("clock-page", "/clock", [button("Show"), link("See my time")], staff),
    shot(
      "kiosk-pin",
      "/rota/clocking",
      [(page) => page.getByRole("button", { name: "1", exact: true }).locator("..")],
      {
        localOnly: true,
        run: async (page) => {
          await press(page, button(/tablet link/));
          const url = await page.evaluate(() => {
            const found = document.body.innerHTML.match(/https?:\/\/[^"<\s]+\/kiosk[^"<\s]*/);
            return found?.[0];
          });
          await go(page, url);
        },
      },
    ),
    // HELP_KIOSK_PIN: the clock-in PIN of someone at Oakmere House. Nothing is clocked.
    shot("kiosk-clock", null, [(page) => page.getByRole("button", { name: /^Clock (in|out)/ })], {
      localOnly: true,
      wide: true,
      reuse: "kiosk-pin",
      run: async (page) => {
        for (const digit of process.env.HELP_KIOSK_PIN ?? "")
          await page.getByRole("button", { name: digit, exact: true }).click();
        await page.waitForTimeout(2500);
      },
    }),
    shot("clocking-tablet", "/rota/clocking", [button(/^Save/), button(/tablet link/)], brasserie),

    // Guide: add and manage your team
    shot("people-import", "/settings/people/import", [
      text("Download the template (.csv)"),
      field("Spreadsheet"),
      button("Check the list"),
    ]),
    ...[
      ["people-access", "access", [field("Role"), button("Save role"), button("Suspend access")]],
      ["people-departments", "departments", [css("input[type=checkbox]"), button("Save")]],
      [
        "people-leaving",
        "leaving",
        [field("End date"), button("Save dates"), button("Delete person")],
      ],
    ].map(([id, name, marks]) =>
      shot(id, "/settings/people", marks, {
        run: async (page) => {
          await openItem(/^Alice Collins/)(page);
          const url = new URL(page.url());
          url.searchParams.set("tab", name);
          await go(page, url.href);
        },
      }),
    ),

    // Guide: roles and job positions
    shot(
      "role-permissions",
      "/settings/roles",
      [field("Role name"), row(/^Daily briefings/), css("details[open] input[type=checkbox]")],
      {
        run: steps(openItem(/^Supervisor/), (page) => press(page, row(/^Daily briefings/))),
        view: row(/^Daily briefings/),
      },
    ),
    shot(
      "job-positions",
      "/settings/roles/positions",
      [link("Add a job position"), row(/^Bar Manager/)],
      {},
    ),
    shot("module-departments", "/settings/modules/departments", [css("select, summary")]),

    // Guide: connect RezLynx
    shot(
      "rezlynx-start",
      "/settings/integrations",
      [button("Use practice figures"), button("Set up RezLynx")],
      brasserie,
    ),
    shot(
      "rezlynx-details",
      "/settings/integrations",
      [
        field("Site ID"),
        field("Interface ID"),
        field("Operator code"),
        text("Set up two-step sign-in"),
      ],
      {
        ...brasserie,
        run: (page) => press(page, button("Set up RezLynx")),
        view: field("Interface ID"),
      },
    ),
    shot(
      "rezlynx-sync",
      "/settings/integrations",
      [button("Sync now"), field("Rooms to sell"), button("Save rooms"), button("Disconnect")],
      { view: "first" },
    ),

    // Guide: write and approve procedures
    shot(
      "sop-write",
      "/sops/new",
      [field("Title"), field(/^Procedure/), field("Summary of changes")],
      {
        run: async (page) => {
          await field("Title")(page).fill("Closing the bar");
          await main(page)
            .locator("textarea")
            .first()
            .fill("## At the end of service\n1. Clear and wash the bar top\n2. Lock the cellar");
        },
      },
    ),
    shot("sop-audience", "/sops/new", [
      field("Ask people to read and acknowledge it"),
      text(/^Roles$/),
      text(/^Properties$/),
      button("Save draft"),
    ]),
    shot(
      "sop-approve",
      "/sops",
      [button("Approve and publish"), css("textarea"), button("Request changes")],
      { run: openItem(/^Accepting deliveries/), view: button("Request changes") },
    ),
    shot("sop-records", "/sops", [row(/^Acknowledged/)], {
      run: openItem(/^Handwashing/),
      view: "first",
    }),

    // Guide: publish a daily briefing
    shot(
      "briefing-new",
      "/briefings/new",
      [field("Department"), field("Headline"), field(/^Briefing/), button("Publish briefing")],
      {
        run: async (page) => {
          await field("Headline")(page).fill("Friday: 90 covers and a birthday party");
          await main(page)
            .locator("textarea")
            .first()
            .fill("- Party of 14 at 19:00 in the Private Dining Room\n- Special: pan-fried hake");
        },
      },
    ),
    shot("briefing-read-by", "/briefings", [heading("Read by"), button("Archive briefing")], {
      run: openItem(/^Today: wedding/),
      view: "first",
    }),

    // Guide: create and review checklists
    shot(
      "checklist-templates",
      "/checklists/templates",
      [link("New checklist"), link(/^Kitchen opening/)],
      {},
    ),
    shot(
      "checklist-new",
      "/checklists/templates/new",
      [field("Name"), field("When"), field("Due by")],
      { run: (page) => field("Name")(page).fill("Terrace opening checks") },
    ),
    shot(
      "checklist-items",
      "/checklists/templates/new",
      [field("What to check"), button("Temperature"), button("Save and publish")],
      {
        run: (page) => field("What to check")(page).fill("Tables and chairs wiped down"),
        view: button("Temperature"),
      },
    ),
    shot("checklist-countersign", "/checklists/history", [field("Note"), button("Countersign")], {
      run: openItem(/^Kitchen closing/),
      view: button("Countersign"),
    }),

    // Guide: deal with issues
    shot(
      "issue-manage",
      "/issues",
      [field("Status"), field("Owner"), field("What was done?"), button("Save changes")],
      { run: openItem(/^Walk-in fridge/), view: field("Owner") },
    ),

    // Guide: HR details, pay and payroll
    shot(
      "hr-personal",
      "/staff",
      [link("Pay and personal"), field("Legal name"), field("National Insurance number")],
      { twoStep: true, run: steps(openItem(/^Arjun Ahmed/), tab("Pay and personal")) },
    ),
    shot(
      "hr-pay-rate",
      "/staff",
      [field("Pay type"), field("Amount"), field("From"), button("Add pay rate")],
      {
        reuse: "hr-personal",
        run: async (page) => {
          await openItem(/^Arjun Ahmed/)(page);
          await tab("Pay and personal")(page);
          await field("Amount")(page).fill("13.20");
        },
        view: field("Amount"),
      },
    ),
    shot(
      "payroll-export",
      "/staff/pay",
      [link("Payroll export"), field("From"), field("To"), link("Sickness cost")],
      { reuse: "hr-personal", run: tab("Payroll export") },
    ),
    shot("hr-log", "/staff/hr-log", [link("HR access log"), css("thead tr")], {
      reuse: "hr-personal",
    }),

    // Guide: certificates, skills and new starters
    shot(
      "certificate-add",
      "/staff",
      [
        (page) => main(page).getByRole("textbox", { name: "Certificate", exact: true }),
        field("Counts as", 1),
        field("Expires on"),
        button("Save certificate"),
      ],
      {
        run: async (page) => {
          await openItem(/^Arjun Ahmed/)(page);
          await tab("Qualifications and skills")(page);
          if (!(await button("Save certificate")(page).isVisible()))
            await press(page, row(/^Add a certificate/));
        },
      },
    ),
    shot(
      "compliance",
      "/staff/competency",
      [
        field("Expiring within"),
        field("Only people with gaps"),
        button("Show"),
        link("Qualification requirements"),
      ],
      { wide: true },
    ),
    shot("skills", "/staff/skills", [link("Add skill"), css("table >> text=Learning")], {
      wide: true,
    }),
    shot("new-starters", "/staff/new-starters", [link(/^Owen Brennan/)]),
    shot(
      "new-starter-checkin",
      "/staff/new-starters",
      [field("Buddy"), button("Save buddy"), row("Record check-in")],
      { run: openItem(/^Owen Brennan/) },
    ),

    // Guide: attendance, absence and shift notice
    shot(
      "workforce-reports",
      "/staff/reports",
      [field("Report"), field("From"), button("Show")],
      brasserie,
    ),
    shot("shift-notice", "/rota/notice", [link("Short notice only"), link("Everything")], {
      ...brasserie,
      wide: true,
    }),
    shot("absence-report", "/rota/absence", [field("From"), field("To"), button("Show")]),

    // Guide: plan staffing, budgets and takings
    shot(
      "staffing-levels",
      "/rota/planning",
      [link("Add staffing level"), field("Covers per staff hour"), link("Opening hours")],
      brasserie,
    ),
    shot("rota-settings", "/rota/planning?tab=settings", [link("Rota settings")], brasserie),
    shot("rota-opening", "/rota/planning?tab=opening", [link("Opening hours")], brasserie),
    shot(
      "week-plan",
      "/rota/week-plan",
      [
        field("Hours budget"),
        field("Labour cost budget"),
        css("table input[type=number]"),
        button("Save week plan"),
      ],
      { ...brasserie, view: css("table") },
    ),
    shot(
      "takings",
      "/rota/takings",
      [css("table input:visible"), css("table input[type=number]:visible"), button("Save takings")],
      { ...brasserie, view: css("table") },
    ),
    shot("working-time", "/rota/people", [link(/^Edit/)], { ...brasserie, wide: true }),
    shot(
      "rota-build",
      "/rota",
      [
        (page) => page.getByRole("dialog").getByText("Copy last week", { exact: true }),
        (page) => page.getByRole("dialog").getByText("Regular schedules", { exact: true }),
        (page) => page.getByRole("dialog").getByRole("button", { name: "Preview" }),
      ],
      {
        ...brasserie,
        run: (page) => press(page, button("Build week")),
        focus: (page) => page.getByRole("dialog"),
      },
    ),

    // Guide: leave requests, with cover
    shot(
      "leave-requests",
      "/approvals/requests",
      [link("To decide"), link("Open the rota"), row(/^Add a note/)],
      {},
    ),

    // Guide: order and receive stock
    shot(
      "stock-item-new",
      "/stock/items/new",
      [field("Name"), field("Reorder"), field("Par")],
      brasserie,
    ),
    shot(
      "stock-waste",
      "/stock/waste",
      [button(/^Burger patties/), field("Find an item")],
      brasserie,
    ),
    shot(
      "stock-delivery",
      "/stock/deliveries",
      [field("Supplier"), field("Item 1"), field("Quantity"), button("Book delivery in")],
      {
        ...brasserie,
        run: (page) => press(page, link("Book a delivery")),
        view: field("Item 1"),
      },
    ),
    shot(
      "stock-order",
      "/stock/order",
      [css("table tbody tr:nth-child(2)"), button("Print")],
      brasserie,
    ),
    shot("stock-supplier", "/stock/suppliers", [link("New supplier")], {
      ...brasserie,
      wide: true,
    }),

    // Guide: check allergens for a guest
    shot("allergens-lookup", "/allergens", [field("Search dishes"), button("Search")], staff),
    shot("allergens-check", "/allergens/check", [card(/^milk/), button("Check dishes")], {
      ...staff,
      run: async (page) => {
        await card(/^milk/)(page).click();
      },
      view: button("Check dishes"),
    }),
    shot("allergens-result", null, [heading(/Contain|Do not|Not suitable|Dishes/i)], {
      ...staff,
      reuse: "allergens-check",
      run: (page) => press(page, button("Check dishes")),
      view: "first",
    }),
    shot("allergen-menus", "/allergens/menus", [link("Menus"), link("Add a menu")], {
      as: "head-chef",
      property: undefined,
    }),

    // Guide: take event enquiries on your website
    shot("enquiry-settings", "/events/settings", [link("Settings"), link("Open")], { wide: true }),
    shot(
      "enquiry-form",
      "/events/settings/online",
      [
        field("Take enquiries online"),
        field("Page name"),
        field("Phone for visitors"),
        field("Privacy notice link"),
      ],
      {},
    ),
    shot(
      "enquiry-look",
      "/events/settings/online",
      [field("Words above the form"), field("Look"), button("Save the form")],
      { view: field("Look") },
    ),
    shot(
      "enquiry-websites",
      "/events/settings/online",
      [
        field("Website addresses"),
        field("Add each address with and without www"),
        button("Save websites"),
      ],
      { view: field("Website addresses") },
    ),
    shot("enquiry-link", "/events/settings/online", [
      link(/^Open the form/),
      (page) => main(page).getByLabel("Link", { exact: true }),
      button("Copy"),
      (page) => main(page).getByLabel("Button", { exact: true }),
    ]),
    shot("enquiry-embed", "/events/settings/online", [
      field("Form in the page"),
      field("Form in a fixed box"),
    ]),
    shot(
      "enquiry-visitor",
      `${base}/enquire/oakmere-events`,
      [field("Type of event"), field("Date you would like")],
      { ...phone, signedOut: true, run: hideDemoNote },
    ),
    shot("enquiry-list", "/events/enquiries", [
      link(/^Website enquiries/),
      text("Rooms free that day"),
      link("Start a booking"),
      row(/^Contact and message/),
    ]),
    shot(
      "enquiry-answer",
      "/events/enquiries",
      [css("a[href^='tel:']"), button("Decline"), button("Mark as spam")],
      { run: (page) => press(page, row(/^Contact and message/)), view: button("Decline") },
    ),
    shot(
      "enquiry-report",
      "/reports/summary?tab=costs",
      [css("section:has(h2:text-is('Event enquiries')) table, h2:text-is('Event enquiries')")],
      { view: "first" },
    ),

    // Guide: send event invoices (the demo has a paid deposit and one to pay for the Morgan party)
    shot("invoice-details", "/events/settings/invoices", [
      field("Legal name"),
      field("VAT number"),
    ]),
    shot(
      "invoice-numbers",
      "/events/settings/invoices",
      [
        field("Days to pay"),
        field("Account number"),
        field("Prefix"),
        button("Save invoice details"),
      ],
      { view: field("Prefix") },
    ),
    shot("invoice-tab", "/events", [link("Invoices"), link("Write the final invoice")], {
      wide: true,
      run: steps(openItem(/Morgan 40th/), tab("Invoices")),
    }),
    shot("invoice-lines", null, [field("Price each (£)"), field("VAT rate")], {
      wide: true,
      reuse: "invoice-tab",
      view: field("Price each (£)"),
      run: async (page) => {
        await openItem("Write the final invoice")(page);
        await field("Customer’s address")(page).fill("2 Example Road, Oakmere");
      },
    }),
    shot("invoice-check", null, [button("Issue the final invoice")], {
      reuse: "invoice-lines",
      wide: true,
      localOnly: true,
      run: async (page) => {
        await press(page, button("Save and check"));
        await page.waitForURL(/check$/);
      },
      view: "first",
    }),
    shot("invoice-list", "/events/invoices", [link(/^OAK-0002/), link("Overdue")], { wide: true }),
    shot(
      "invoice-files",
      "/events/invoices",
      [field("From"), button("Invoices and credit notes"), button("Payments and refunds")],
      { wide: true, view: button("Payments and refunds") },
    ),
    shot("invoice-print", "/events/invoices", [button("Print or save as PDF")], {
      wide: true,
      run: openItem(/^OAK-0002/),
    }),
    shot(
      "invoice-payment",
      null,
      [field("Amount (£)"), field("Date paid"), field("How"), button("Save the payment")],
      { reuse: "invoice-print" },
    ),
    shot("invoice-credit", null, [link("Write a credit note")], {
      reuse: "invoice-print",
      wide: true,
      view: "first",
    }),

    // Guide: send event proposals and contracts (the demo has both for the Morgan party)
    shot("contract-settings", "/events/settings", [link("Open", 2), link("Open", 1)], {
      wide: true,
    }),
    shot("contract-business", "/events/settings/contracts", [
      field("Name on the documents"),
      field("Privacy notice link"),
      button("Save business details"),
    ]),
    shot(
      "contract-terms",
      "/events/settings/contracts",
      [field("Heading 3"), field("Text 3"), button("Save terms")],
      { view: field("Text 3") },
    ),
    shot(
      "contract-prices",
      "/events/settings/prices",
      [
        (page) => main(page).getByLabel("Name", { exact: true }).last(),
        (page) => main(page).getByLabel("Price including VAT").last(),
        (page) => main(page).getByLabel("Charged").last(),
        button("Add to the list"),
      ],
      {
        run: async (page) => {
          await press(page, row("Add a price"));
          await main(page).getByLabel("Name", { exact: true }).last().fill("Canapés");
          await main(page).getByLabel("Price including VAT").last().fill("8.50");
        },
      },
    ),
    shot(
      "contract-tab",
      "/events",
      [link("Proposals and contracts"), link("Change the proposal"), link("Change the contract")],
      { wide: true, run: steps(openItem(/Morgan 40th/), tab("Proposals and contracts")) },
    ),
    shot("contract-accepted", null, [link(/^Version 1.*Accepted/s)], {
      reuse: "contract-tab",
      wide: true,
    }),
    shot("contract-sheet", null, [row("Copy to the function sheet"), button("Copy the lines")], {
      reuse: "contract-tab",
      run: async (page) => {
        await openItem(/^Version 1.*Accepted/s)(page);
        await press(page, row("Copy to the function sheet"));
      },
    }),
    shot(
      "contract-actions",
      "/events",
      [row("Send the link again"), row("Signed on paper"), row("Withdraw it")],
      {
        run: steps(
          openItem(/Morgan 40th/),
          tab("Proposals and contracts"),
          openItem(/^Version 1.*Waiting/s),
        ),
      },
    ),
    shot(
      "contract-write",
      "/events",
      [field("Client’s full name"), field("Guests"), field("Minimum number"), field("Valid until")],
      {
        run: steps(
          openItem(/Morgan 40th/),
          tab("Proposals and contracts"),
          openItem("Change the contract"),
        ),
      },
    ),
    shot(
      "contract-lines",
      null,
      [
        field("From your price list"),
        button("Add it"),
        button("Add an empty line"),
        text(/^Total £/),
      ],
      { reuse: "contract-write", view: button("Add it") },
    ),
    shot(
      "contract-payments",
      null,
      [
        field("Deposit (£)"),
        field("Deposit due"),
        button("Add a payment"),
        button("Save and check"),
      ],
      { reuse: "contract-write", view: button("Add a payment") },
    ),
    shot("contract-check", null, [button("Make the link")], {
      reuse: "contract-write",
      wide: true,
      localOnly: true,
      run: async (page) => {
        await press(page, button("Save and check"));
        await page.waitForURL(/check$/);
      },
      view: "first",
    }),
    shot("contract-link", null, [button(/^Copy/), link("Open in my email app")], {
      reuse: "contract-check",
      wide: true,
      localOnly: true,
      run: async (page) => {
        await press(page, button("Make the link"));
        // A made-up code: a guide never shows a link that was real anywhere.
        await main(page)
          .locator("#doc-link")
          .evaluate((el) => {
            const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
            set.call(el, `${el.value.split("#")[0]}#example-of-a-private-link`);
          });
      },
      view: "first",
    }),
    shot(
      "contract-organiser",
      "/events",
      [field("Your full name"), css("input[name=agree]"), button("Accept")],
      {
        ...phone,
        property: "Oakmere House",
        localOnly: true,
        run: async (page) => {
          await openItem(/Morgan 40th/)(page);
          await go(page, `${page.url().split("?")[0]}?tab=documents`);
          await openItem(/^Version \d.*Waiting/s)(page);
          await press(page, row("Send the link again"));
          await press(page, button("Make a new link"));
          const made = await main(page).locator("#doc-link").inputValue();
          await go(page, "about:blank");
          await go(page, made);
          await button("Accept")(page).waitFor();
          await hideDemoNote(page);
        },
        view: field("Your full name"),
      },
    ),

    // Guide: plan an event
    shot(
      "event-new",
      "/events/new",
      [field("Event name"), field("Start from a template"), field("Room"), field("Starts")],
      { run: (page) => field("Event name")(page).fill("Marlow birthday lunch") },
    ),
    shot(
      "event-calendar",
      "/events/calendar",
      [link("Week by room"), link("Next month"), link(/New booking on 28/)],
      {},
    ),
    shot("event-rooms", "/events/rooms", [link("Add a room"), row(/^Terrace Room/)]),
    shot(
      "event-sheet-edit",
      "/events",
      [
        (page) => main(page).locator("select").first(),
        button("Apply template"),
        field("Section"),
        field("Description"),
      ],
      {
        run: steps(openItem(/^.*Harper and Singh/), tab(/^Function sheet$/), (page) =>
          press(page, link("Edit the working sheet")),
        ),
      },
    ),
    shot(
      "event-menu-readers",
      "/events",
      [
        link("Menu and readers"),
        text(/^Upload menu/),
        text(/^Departments$/),
        field("Find a person"),
      ],
      {
        run: steps(openItem(/^.*Harper and Singh/), tab("Menu and readers")),
      },
    ),
    shot(
      "event-tasks",
      "/events",
      [button("Mark done"), field("New task"), field("Due on"), field("Who does it")],
      {
        run: steps(openItem(/^.*Harper and Singh/), tab(/^Tasks$/)),
        view: field("New task"),
      },
    ),
    shot("event-issued", "/events", [link("Email sheet"), button("Print or save as PDF")], {
      wide: true,
      run: async (page) => {
        await openItem(/Harper and Singh/)(page);
        await go(page, `${page.url().split("?")[0]}/sheet`);
      },
    }),
    shot("event-settings", "/events/settings", [
      field("New field name"),
      button("Add field"),
      heading("Function sheet templates"),
    ]),

    // Guide: take spa bookings on your website
    shot(
      "spa-online",
      "/spa/setup/online",
      [
        field("Take bookings online"),
        field("Page name"),
        field("Phone for guests"),
        field("Privacy notice link"),
      ],
      {},
    ),
    shot(
      "spa-online-websites",
      "/spa/setup/online",
      [
        field("Website addresses"),
        field("Add each address with and without www"),
        button("Save websites"),
      ],
      { view: field("Website addresses") },
    ),
    shot(
      "spa-online-codes",
      "/spa/setup/online",
      [
        field(/^Button$/),
        field("Booking screen in the page"),
        field("Booking screen in a fixed box"),
      ],
      { view: field("Booking screen in the page") },
    ),
    shot("spa-online-guest", `${base}/book/oakmere-spa`, [button("Choose")], {
      ...phone,
      signedOut: true,
      run: hideDemoNote,
    }),
    shot("spa-requests", "/spa/bookings", [button(/^Accept/), button(/^Decline/)], { wide: true }),

    // Guide: spa treatments and bookings
    shot(
      "spa-setup",
      "/spa/setup?tab=rooms",
      [link("Rooms and equipment"), row(/^Rose Suite/), field("Rose Suite: guests at once")],
      { run: (page) => press(page, row(/^Rose Suite/)) },
    ),
    shot("spa-hours", "/spa/setup?tab=hours", [
      link("Opening hours"),
      field("Opens"),
      field("Opens again"),
    ]),
    shot("spa-treatments", "/spa/treatments", [
      link("Add a treatment"),
      link("Who does what"),
      row(/^Hot stone/),
    ]),
    shot(
      "spa-treatment-price",
      "/spa/treatments",
      [
        field("Price (£)", 1),
        field("VAT rate (%)", 1),
        field("Guests can book this online", 1),
        button("Save price and details"),
      ],
      {
        run: (page) => press(page, row(/^Hot stone/)),
        view: field("Category", 1),
      },
    ),
    shot("spa-who", "/spa/treatments?tab=who", [
      link("Who does what"),
      text("Noah Whitfield"),
      button("Save who does what"),
    ]),
    shot(
      "spa-new-booking",
      "/spa/diary",
      [
        button("Show free times"),
        field("Lead guest's name"),
        (page) => main(page).getByLabel("Treatment", { exact: true }),
      ],
      {
        run: (page) => press(page, link("New booking")),
        view: field("Phone"),
      },
    ),
    shot(
      "spa-new-booking-end",
      "/spa/diary",
      [field("Therapist"), field("Room", 1), field("How the guest will pay"), button("Book")],
      {
        run: (page) => press(page, link("New booking")),
        view: field("How the guest will pay"),
      },
    ),
    shot("spa-diary", "/spa/diary", [link("New booking"), link("Next day"), link("By room")]),
    shot(
      "spa-booking",
      "/spa/bookings",
      [button("Check in"), row(/^Cancel, or/), row(/^Guest's data/)],
      { run: openItem(/Priya Nair/) },
    ),
    shot(
      "spa-voucher",
      "/spa/vouchers?new=1",
      [field("Expires on"), field("VAT"), button("Issue voucher")],
      {
        view: field("VAT"),
        run: (page) => cover(page, /\b[A-Z0-9]{8}\b/, "(code)"),
      },
    ),
    shot(
      "spa-waitlist",
      "/spa/waitlist",
      [link("Add a guest"), button("Mark as offered"), button("Mark as booked")],
      { wide: true },
    ),
    shot("spa-my-day", "/spa/my-day", [link("Open booking")], {
      ...phone,
      as: "spa-therapist",
      property: undefined,
    }),
    shot(
      "spa-consultations",
      "/spa/setup?tab=consultations",
      [
        field("Keep consultation answers for"),
        css("input[type=checkbox]"),
        button("Switch consultations on"),
      ],
      { twoStep: true },
    ),

    // Guides: Finance (set-up, monthly sales, bills and monthly costs)
    ...((two) => [
      shot(
        "finance-start",
        "/finance",
        [
          (page) =>
            page.locator("header").getByRole("button", { name: "Finance", exact: true }).first(),
          link(/^(Start|Carry on with) the set-up$/),
        ],
        { ...two, wide: true },
      ),
      shot(
        "finance-question",
        "/finance/setup?step=accounts",
        [
          (page) =>
            link("Your accounts")(page).locator("xpath=ancestor::ul[1] | ancestor::nav[1]").last(),
          button("Save and continue"),
        ],
        two,
      ),
      shot(
        "finance-sources",
        "/finance/setup?step=sources",
        [field("Property"), field("Where it comes from"), field("Starts")],
        { ...two, run: (page) => press(page, row("Food and drink sales")), view: "first" },
      ),
      shot("finance-costs-used", "/finance/setup?step=costs", [css("details[open] fieldset")], {
        ...two,
        run: (page) => press(page, row("Business rates")),
        view: "first",
      }),
      shot("finance-missing", "/finance", [heading("Oakmere House")], {
        ...two,
        wide: true,
        view: "first",
      }),
      // These two are taken of the finance example: scripts/local-app/seed-finance.sh, then HELP_ORG=fernhill and
      // HELP_USERS_FILE=<run dir>/finance-users.json.
      shot(
        "finance-overview",
        "/finance?view=month&month=2026-11",
        [link("Previous month"), css("#finance-property")],
        { ...two, wide: true, property: undefined },
      ),
      shot(
        // Also needs a budget with purchases and some requests at Fernhill.
        "finance-capex",
        "/finance/capex?property=all",
        [css("dl"), heading("Waiting for approval")],
        { ...two, wide: true, property: undefined },
      ),
      // The cash set-up of Fernhill has to be filled in first (seed-finance.sql).
      shot(
        "finance-cash-setup",
        "/finance/cash-flow/setup",
        [heading("Five questions for a first forecast"), heading("Make this more exact")],
        { ...two, wide: true, property: undefined },
      ),
      shot(
        "finance-cash-flow",
        "/finance/cash-flow",
        [css("[data-answer]"), css("dl > div:has-text('You can spend')")],
        { ...two, wide: true, property: undefined, view: "first" },
      ),
      shot(
        "finance-key-figures",
        "/finance/key-figures?month=2026-11",
        [css("tr[data-figure=rooms-roomRate] th"), css("summary:has-text('Download')")],
        { ...two, wide: true, property: undefined },
      ),
      shot(
        "finance-profit",
        "/finance/profit-and-loss?month=2026-11",
        [css("a[href*='view=year']"), css("form:has(#finance-part)")],
        { ...two, wide: true, property: undefined, view: "first" },
      ),
      shot(
        "finance-budgets",
        "/finance/budgets",
        [css("#budget-place"), css("#budget-from"), button("Start the budget")],
        { ...two, wide: true },
      ),
      shot(
        "finance-profit-how",
        "/finance/profit-and-loss?month=2026-11",
        [css("tr[data-pl=ebitda]"), css("tr[data-pl=ebitda] + tr details")],
        {
          ...two,
          wide: true,
          run: (page) => css("tr[data-pl=ebitda] + tr summary")(page).click(),
        },
      ),
      shot(
        "finance-closed-days",
        "/finance/profit-and-loss?month=2026-11",
        [css("label:has(input[name^=day_])"), button("Save closed days")],
        {
          ...two,
          wide: true,
          run: (page) => css("summary:has-text('Oakmere House')")(page).click(),
        },
      ),
      // Taken after the trading day has changed (05:00), so that today is a day without a count.
      // The daily close, the gross profit and the money held, of the demo's Brasserie and House.
      ...[
        ["till-open", [css("ul a:has-text('Restaurant')"), link("Previous day")]],
        ["till-count", [field("£20 notes"), field("Coins")]],
        ["till-card", [field("Total on the slip"), button("Add something you paid for")]],
      ].map(([id, marks], n) =>
        shot(id, "/finance/count", marks, {
          ...phone,
          ...brasserie,
          run: async (page) => {
            if (n === 0) return;
            await press(page, css("ul a:has-text('Restaurant')"));
            await field("£20 notes")(page).fill("14");
            await field("£10 notes")(page).fill("9");
            await field("£5 notes")(page).fill("6");
            await field("Coins")(page).fill("46.50");
            if (n === 2) await field("Total on the slip")(page).fill("1284.60");
          },
        }),
      ),
      shot(
        "close-setup",
        "/finance/setup/daily-close",
        [text("Use daily close here?"), text("Which tills are counted?")],
        { ...two, ...brasserie, wide: true },
      ),
      shot("close-month", "/finance/daily-close", [link(/^Sign /), heading("Days")], {
        ...two,
        ...brasserie,
        wide: true,
        run: monthToSign,
        view: "first",
      }),
      shot(
        "close-fill",
        "/finance/daily-close",
        [row("Without VAT, with the VAT beside it."), row("Till reports")],
        {
          ...two,
          ...brasserie,
          wide: true,
          run: async (page) => {
            await monthToSign(page);
            await press(page, link(/^Sign /));
            await page.waitForURL(/daily-close\/[^/]+\/\d{4}-/);
            await press(page, link(/Next day/));
            await press(page, link("Fill in what is missing"));
          },
        },
      ),
      shot(
        "close-day",
        "/finance/daily-close",
        [heading("What the day should add up to"), heading("How it was paid")],
        {
          ...two,
          ...brasserie,
          wide: true,
          run: steps(monthToSign, (page) => press(page, link(/^Sign /))),
        },
      ),
      shot(
        "close-sign",
        "/finance/daily-close",
        [heading("Before you sign"), button("Sign and close the day")],
        {
          ...two,
          ...brasserie,
          wide: true,
          run: steps(monthToSign, (page) => press(page, link(/^Sign /))),
        },
      ),
      shot("close-bank", "/finance/daily-close", [text("Add what went to the bank")], {
        ...two,
        ...brasserie,
        wide: true,
        view: "first",
      }),
      ...[
        ["gross-page", [css("[data-figure=profit]"), css("[data-figure]:has-text('Food margin')")]],
        ["gross-trust", [heading("Can I trust this figure?")]],
        ["gross-type", [heading("What was your stock worth?")]],
      ].map(([id, marks]) =>
        shot(id, "/finance/gross-profit", marks, {
          ...two,
          ...brasserie,
          wide: true,
          run: async (page) => {
            await field("Property")(page).selectOption({ label: "Oakmere Brasserie" });
            await heading("What was your stock worth?")(page).waitFor();
          },
          ...(id === "gross-page" ? {} : { view: "first" }),
        }),
      ),
      shot("held-page", "/finance/money-held", [css("[data-answer]")], { ...two, wide: true }),
      shot("held-moves", "/finance/money-held", [heading("What you hold, and how it changed")], {
        ...two,
        wide: true,
        view: "first",
      }),
      shot("held-type", "/finance/money-held", [heading("Write down what you hold")], {
        ...two,
        wide: true,
        run: async (page) => {
          await field("Property")(page).selectOption({ label: "Oakmere House" });
          await heading("Write down what you hold")(page).waitFor();
        },
        view: "first",
      }),
      shot("finance-sales-month", "/finance/sales", [link("Previous month")], two),
      shot(
        "finance-sales",
        "/finance/sales",
        [field("Food and drink sales"), button("Save sales")],
        {
          ...two,
          run: (page) => field("Food and drink sales")(page).fill("84,210.50"),
        },
      ),
      shot(
        "finance-bill",
        "/finance/costs?new=1",
        [css("#bill-supplier"), field("Bill date"), field("Amount without VAT")],
        {
          ...two,
          run: async (page) => {
            await css("#bill-supplier")(page).fill("Northshore Linen");
            await field("Amount without VAT")(page).fill("1,033.33");
          },
        },
      ),
      shot(
        "finance-bill-for",
        "/finance/costs?new=1",
        [field("What it is for"), field("Last month")],
        { ...two, run: (page) => field("What it is for")(page).selectOption("laundry") },
      ),
      shot("finance-bills", "/finance/costs", [link("Gas, electricity and water")], two),
      // Sending, checking and approving bills: the demo's own order, delivery and bill of Marlow Butchers.
      shot("bill-send", "/finance/send-bill", [card("Take a photo")], {
        ...phone,
        as: "supervisor",
        property: undefined,
      }),
      shot("bills-list", "/finance/costs", [heading("Delivered, no bill yet")], {
        ...two,
        wide: true,
      }),
      shot("bill-delivery", "/finance/costs", [text("Which delivery is it for?")], {
        ...two,
        wide: true,
        run: (page) => press(page, link(/^Type in the bill/)),
      }),
      ...[
        ["bill-check", [heading("Ordered, arrived, billed")]],
        ["bill-decide", [button("Ask for a credit"), button("Accept the new price")]],
      ].map(([id, marks]) =>
        shot(id, "/finance/costs", marks, { ...two, wide: true, run: openBill("Marlow Butchers") }),
      ),
      shot("bill-approve", "/finance/costs", [button(/^Approve £/)], {
        ...two,
        wide: true,
        run: openBill("City Power"),
      }),
      shot(
        "bills-setup",
        "/finance/setup/bills",
        [heading("Who approves bills"), heading("Approval")],
        { ...two, wide: true },
      ),
      shot(
        "finance-monthly",
        "/finance/costs?tab=monthly",
        [link("Monthly costs"), link("Add a monthly cost")],
        two,
      ),
      // Xero, on Oakmere with the practice switched on before it was seeded (scripts/local-app/README.md). "xero-connect"
      // disconnects it, so take that one last and seed again afterwards.
      shot(
        "xero-connected",
        "/finance/setup/accounts",
        [row("How Xero splits the accounts"), button(/^Read now/)],
        two,
      ),
      shot("xero-bank", "/finance/setup/accounts", [radio("Read from Xero")], {
        ...two,
        wide: true,
        view: "first",
      }),
      shot(
        "xero-send",
        "/finance/setup/accounts",
        [radio("Send as drafts"), css("input[type=date]:visible")],
        { ...two, view: "first" },
      ),
      shot("xero-months", "/finance/import", [link(/To check/)], two),
      shot("xero-compare", "/finance/import", [css("#figures-place"), tableRow(/^EBITDA/)], {
        ...two,
        wide: true,
        run: async (page) => {
          await openMonth(page);
          await css("#figures-place")(page).selectOption({ label: "Oakmere Brasserie" });
          await settle(page);
        },
      }),
      shot(
        "xero-match",
        "/finance/import",
        [
          (page) =>
            main(page)
              .locator("select")
              .filter({ has: page.locator("option:checked", { hasText: "Not matched" }) })
              .first(),
        ],
        {
          ...two,
          wide: true,
          run: openMonth,
          view: "first",
        },
      ),
      shot("xero-bills", "/finance/costs", [heading("Bills and Xero")], {
        ...two,
        wide: true,
        view: "first",
      }),
      shot("xero-same", "/finance/costs", [css("fieldset:has(input[type=radio])")], {
        ...two,
        run: (page) => press(page, link(/^Wine and bar suppliers/)),
      }),
      shot("xero-connect", "/finance/setup/accounts", [button("Connect to Xero")], {
        ...two,
        localOnly: true,
        run: async (page) => {
          if (await button("Connect to Xero")(page).count()) return;
          await press(page, button(/^Disconnect/));
          await press(page, button("Yes, disconnect"));
          await go(page, app("/finance/setup/accounts"));
        },
      }),
      shot(
        "finance-accounts",
        "/finance/import",
        [field("Property"), css("#accounts-file"), field("Month"), button("Check the file")],
        two,
      ),
      shot(
        "finance-accounts-check",
        "/finance/import",
        [heading("Check before you save"), row("Rows left out")],
        { ...two, run: checkAccounts, view: "first" },
      ),
      shot(
        "finance-accounts-match",
        "/finance/import",
        [field("Line for Sundries"), field("Line for Wages")],
        { ...two, run: checkAccounts, wide: true },
      ),
      shot(
        "finance-accounts-month",
        "/finance/import",
        [field(/^These figures are for/), button("Save 1 month")],
        { ...two, run: checkAccounts },
      ),
    ])({ twoStep: true }),

    // Guide: housekeeping and lost property
    shot("hk-rooms", "/housekeeping/setup?tab=rooms&new=1", [
      link(/^Room types/),
      field("Room numbers or names"),
      field("Room type"),
      button("Add rooms"),
    ]),
    shot("hk-settings", "/housekeeping/setup", [
      field("Inspection"),
      field("Keep lost property for"),
      button("Save settings"),
    ]),
    shot("hk-assign", "/housekeeping/assign", [css("input[type=checkbox]")], { wide: true }),
    shot(
      "hk-assign-to",
      "/housekeeping/assign",
      [field("Assign to"), field("Priority"), button("Update rooms")],
      {
        run: (page) => css("input[type=checkbox]")(page).check(),
      },
    ),
    shot("hk-clean", "/housekeeping", [button("Start cleaning")], {
      ...phone,
      run: openItem(/^Room 109/),
    }),
    shot(
      "hk-inspect",
      "/housekeeping",
      [button("Pass inspection"), field("What needs doing again"), button("Send back")],
      { run: openItem(/^Room 104/), view: button("Send back") },
    ),
    shot("hk-lost", "/housekeeping/lost/new", [
      field("What was found?"),
      field("Where it was found"),
      field("Kept in"),
      button(/^Log item/),
    ]),

    // Guide: HACCP plans and approved suppliers
    shot("haccp-start", "/food-safety/haccp", [field("Nation"), button("Start a plan")], {
      run: async (page) => {
        if (!(await field("Nation")(page).isVisible())) await press(page, row(/^Oakmere House/));
      },
    }),
    shot(
      "haccp-plan",
      "/food-safety/haccp",
      [link("Continue draft"), button("Something changed"), link("Download report")],
      { ...brasserie, run: openItem(/^Open plan/) },
    ),
    shot("suppliers", "/food-safety/suppliers", [link("Add a supplier"), link(/^Harbour Ice/)]),
    shot(
      "supplier-approve",
      "/food-safety/suppliers",
      [
        card(/^Approved/),
        (page) => main(page).locator("textarea").first(),
        field("Review by"),
        button("Record decision"),
      ],
      {
        run: steps(openItem(/^Meadow Dairy Co/), async (page) => {
          if (!(await button("Record decision")(page).isVisible()))
            await press(page, row(/^Approval checks/));
        }),
        view: field("Review by"),
      },
    ),
    shot(
      "fs-equipment",
      "/food-safety/equipment",
      [
        link("Add equipment"),
        field("Department", 2),
        field("Lowest °C", 2),
        field("Highest °C", 2),
      ],
      {
        ...brasserie,
        wide: true,
        run: async (page) => {
          await press(page, row(/^Prep fridge/));
          await page.waitForTimeout(800);
        },
      },
    ),
    shot(
      "fs-cleaning-schedule",
      "/food-safety/cleaning?tab=schedule",
      [link("Schedule"), link("Add a cleaning task")],
      {},
    ),

    // Guides: restaurant, kitchen and bar; prep, 86 board and refusals
    shot(
      "restaurant-page",
      "/restaurant",
      [heading("Needs you here"), heading("Checklists today")],
      { ...brasserie, wide: true },
    ),
    shot(
      "kitchen-page",
      "/kitchen",
      [link("Record a temperature"), link("Record a delivery"), link("Add to prep list")],
      { ...brasserie, wide: true },
    ),
    shot("bar-page", "/bar", [link(/set-up/i), link("Record a refusal"), link("Record waste")], {
      ...brasserie,
      wide: true,
    }),
    shot("prep-list", "/kitchen/prep", [css("li button"), button("Doing"), button("Not needed")], {
      ...phone,
      ...brasserie,
    }),
    shot("prep-manage", "/kitchen/prep", [link("Prep items"), link("Add a task")], {
      ...brasserie,
      wide: true,
    }),
    shot("eighty-six", "/eighty-six", [link("86 an item"), button("Back on")], {
      ...phone,
      ...brasserie,
    }),
    shot(
      "eighty-six-new",
      "/eighty-six?new=item",
      [field("Item"), field("Reason"), button("Mark as 86")],
      { ...phone, ...brasserie },
    ),
    shot("refusal-new", "/bar", [field("Reason"), field("ID shown"), button("Save refusal")], {
      ...brasserie,
      run: (page) => press(page, link("Record a refusal")),
    }),
    shot("refusals", "/bar/refusals", [row(/^No ID/), link("Download CSV")], brasserie),

    // Guides: Regulatory Intelligence, Martyn's Law
    shot(
      "regulatory-feed",
      "/regulatory",
      [link("Feed"), link("Library"), link("Your licences"), link("Your preferences")],
      {},
    ),
    shot("licences", "/regulatory/licences", [link("Add a licence"), link(/^Premises licence/)]),
    shot("licence-new", "/regulatory/licences?new=1", [
      field("Type"),
      field("Licence number"),
      field("Next fee or renewal date"),
      button("Add licence"),
    ]),
    shot(
      "martyns-capacity",
      "/regulatory/martyns-law",
      [field("Expected capacity"), field("Practise each procedure every"), button("Save")],
      brasserie,
    ),
    shot(
      "martyns-procedures",
      "/regulatory/martyns-law",
      [
        button("Create the procedures and drills"),
        field("Date you told the SIA"),
        button("Add to the log"),
      ],
      { ...brasserie, view: field("Date you told the SIA") },
    ),

    // Guide: cost a dish
    shot(
      "dish-costing",
      "/allergens/dishes",
      [field("Stock item"), field("Amount"), field("Target GP %"), button("Save costing")],
      {
        as: "head-chef",
        property: undefined,
        run: steps(openItem(/^Fish and chips/), tab("Costing")),
      },
    ),
    shot("costing-list", "/stock/costing", [heading("Recipe costing")]),

    // Guide: report and fix a fault
    shot(
      "maint-service",
      "/maintenance/new?kind=service",
      [field("What is the service?"), field("Equipment"), field("Due by"), button("Plan service")],
      { run: (page) => field("What is the service?")(page).fill("Annual boiler service") },
    ),
    shot(
      "maint-equipment",
      "/maintenance/equipment",
      [link("Add equipment"), button("Copy from food safety")],
      brasserie,
    ),

    // Guide: run an audit
    shot("audit-answer", "/audits", [button(/^Pass/), button(/^Fail/), button(/^N\/A/)], {
      ...phone,
      ...brasserie,
      localOnly: true,
      run: async (page) => {
        await press(page, link("Start an audit"));
        await main(page).locator("select").first().selectOption({ index: 1 });
        await press(page, button("Start audit"));
        await page.waitForTimeout(2500);
      },
      view: "first",
    }),
    shot(
      "audit-templates",
      "/audits/templates",
      [link("New template"), heading("Start from an example")],
      { view: heading("Start from an example") },
    ),
    shot("audit-actions", "/audits/actions", [link("Actions"), heading("Open")], brasserie),

    // Guide: ask the assistant
    shot("assistant-answer", "/assistant", [link("Handwashing")], {
      localOnly: true,
      run: async (page) => {
        await press(page, button(/wash my hands/));
        await press(page, button("Send"));
        await page.waitForTimeout(2500);
      },
      view: "first",
    }),
    shot("assistant-manager", "/assistant/copilot", [
      field("Your question"),
      button("What needs my attention today?"),
      button("Prepare today's briefing"),
    ]),
    shot(
      "assistant-settings",
      "/assistant/settings",
      [card(/^Practice mode/), field("AI answers a month"), button("Save settings")],
      { view: field("AI answers a month") },
    ),

    // Guide: read your reports
    shot(
      "reports-hub",
      "/reports",
      [link("Last week"), css("select"), link(/^Open/), row(/^Download/)],
      { ...brasserie, wide: true },
    ),
    shot(
      "reports-performance",
      "/reports/performance",
      [link("Month"), link("So far"), css("table")],
      {},
    ),

    // Guide: your department's dashboard
    shot("department-spa", "", [heading("Today's diary"), link("New booking")], {
      as: "spa-manager",
      property: undefined,
      wide: true,
    }),
    shot("department-rota", "", [heading("Today's rota"), link("Edit rota")], {
      as: "restaurant-manager",
      property: undefined,
      wide: true,
    }),
    shot("department-cards", "", [button("Customise")], {
      as: "restaurant-manager",
      property: undefined,
      wide: true,
      view: "first",
    }),
    shot("department-switch", "", [link("Restaurant"), link("Bar")], {
      as: "two-departments",
      property: undefined,
      wide: true,
    }),

    // Guide: make the workspace your own
    shot(
      "all-pages",
      "/tasks",
      [
        (page) => page.getByRole("button", { name: "All pages" }),
        (page) => page.getByText("Customise pins").first(),
      ],
      {
        run: async (page) => {
          await page.getByRole("button", { name: "All pages" }).click();
          await page.waitForTimeout(500);
        },
      },
    ),
    shot(
      "home-customise",
      "",
      [button(/Move .*down/i), button("Calendar"), button("Save layout")],
      { run: (page) => press(page, button("Customise")) },
    ),
    shot("me-notifications", "/me", [heading("Notifications")], { ...phone, view: "first" }),

    // Guide: my work and search
    shot("my-work", "/inbox", [
      link(/^Checks/),
      link(/^To approve/),
      link(/^Team/),
      button(/^Approve/),
    ]),
    shot("my-work-updates", "/inbox", [link(/^Waiting on others/), link(/^Updates/)], {
      wide: true,
    }),
    shot("search", "/search?q=wedding", [
      css("input[type=search], input"),
      link(/Harper and Singh/),
    ]),

    // Guide: your shifts and leave
    shot("my-requests", "/requests", [button(/I'm off sick today/)], { ...staff, view: "first" }),
    shot("my-unavailability", "/requests", [css("form button[type=submit]")], {
      ...staff,
      run: (page) => press(page, link("Request unavailability")),
      view: "first",
    }),
    shot("my-shift-offer", "/rota/me", [field("Offer to"), button("Offer shift")], {
      ...staff,
      run: (page) => press(page, row(/Offer this shift/)),
    }),

    // Lists, windows and other places the guides send people to
    shot("issue-list", "/issues", [link(/^Open/), link("Mine"), link(/^Room 207/)]),
    shot("approvals", "/approvals", [link(/^All/), link("Select several")], { wide: true }),
    shot(
      "dish-price",
      "/allergens/dishes",
      [field("Price incl. VAT"), field("VAT", 1), button("Save price")],
      {
        as: "head-chef",
        property: undefined,
        run: steps(openItem(/^Fish and chips/), tab("Costing")),
      },
    ),
    shot(
      "enquiry-booking",
      "/events/enquiries",
      [field("Event name"), field("Room"), field("Starts")],
      {
        run: async (page) => {
          await press(page, link("Start a booking"));
          await page.waitForTimeout(1200);
        },
      },
    ),
    shot("enquiry-limits", "/events/settings/online", [
      field("Most enquiries a day"),
      field("Keep enquiries for"),
    ]),
    shot("spa-block", "/spa/diary", [button("Block this time")], {
      run: (page) => press(page, button("More for Noah Whitfield")),
    }),
    shot(
      "spa-move",
      "/spa/diary",
      [
        inWindow("New time"),
        inWindow("Therapist"),
        (page) => page.getByRole("button", { name: "Move booking" }),
      ],
      {
        run: (page) => press(page, button(/^Move Ellie/)),
        focus: (page) => page.locator("dialog[open], [role=dialog]").first(),
      },
    ),
    shot("page-help", "/tasks", [helpButton], { wide: true }),
    shot(
      "page-help-panel",
      "/tasks",
      [(page) => page.locator("dialog[open]").getByRole("link", { name: "Open the full guide" })],
      {
        run: (page) => press(page, helpButton),
        focus: (page) => page.locator("dialog[open]"),
      },
    ),
    shot("requirements", "/staff/competency/setup", [
      link("Who needs what"),
      link("Qualification types"),
    ]),
    shot("area-operations", "/areas/operations", [
      heading("Needs attention"),
      heading("Key figures"),
    ]),
    shot(
      "rota-tools",
      "/rota",
      [
        row("Planning tools"),
        link("Takings"),
        link("Edit history and publications"),
        link("Contracts and hours"),
      ],
      {
        ...brasserie,
        run: (page) => press(page, row("Planning tools")),
      },
    ),
    shot("me-reminders", "/me", [button("Turn off")], { ...staff, view: "first" }),
    // Guides: HR for managers. They need two-step sign-in, so they are taken on the local app only.
    ...((hr, owner, manager) => [
      shot(
        "hr-letters",
        "/staff/documents/letters",
        [link("New letter"), heading("Waiting for an answer")],
        hr,
      ),
      shot(
        "hr-letter-new",
        "/staff/documents/letters/new",
        [field("Person"), field("What is it?"), button("Continue")],
        hr,
      ),
      shot("hr-cases", "/staff/cases", [link(/Grievance/), row("Open a case")], hr),
      shot("hr-case-steps", "/staff/cases", [heading("Steps"), heading("Who can open this")], {
        ...hr,
        run: openItem(/^Grievance/),
      }),
      shot("hr-case-notes", null, [row("Add a note")], { ...hr, reuse: "hr-case-steps" }),
      shot(
        "hr-accident",
        "/issues/accidents",
        [link("HSE's website"), field("Days off so far"), field("Reporting")],
        { ...hr, run: openItem(/^Adam Baker/) },
      ),
      shot(
        "hr-bands",
        "/staff/pay/bands?view=bands",
        [link("Pay bands"), link("Change bands")],
        hr,
      ),
      shot("hr-tips", "/staff/tips", [field("Tips of the month (£)"), button("Start sharing")], hr),
      shot("hr-tips-month", "/staff/tips", [heading("Who gets how much")], {
        ...hr,
        run: openItem(/Oakmere Brasserie/),
      }),
      shot("hr-survey-new", "/staff/surveys", [row("Write a survey")], hr),
      shot("hr-survey-result", "/staff/surveys", [heading("I know what is expected of me")], {
        ...hr,
        run: openItem(/^How is work going/),
      }),
      shot("hr-questions", "/staff/surveys/questions", [heading("Waiting for an answer")], hr),
      shot(
        "hr-setup-locked",
        "/staff/hr-setup",
        [field("Our DPIA for cases was signed on"), card(/^Cases/)],
        owner,
      ),
      shot(
        "hr-setup-readers",
        "/staff/hr-setup",
        [css("legend:visible >> text=Who reads reports"), field("Somebody outside the business")],
        owner,
      ),
      shot("hr-setup-keep", "/staff/hr-setup", [heading("How long records are kept")], {
        ...owner,
        view: "first",
      }),
      shot("hr-bonuses", "/staff/pay/bands", [row("Grace Thompson"), css("details[open] select")], {
        ...owner,
        run: (page) => press(page, row("Grace Thompson")),
      }),
      shot(
        "hr-benefits",
        "/staff/benefits",
        [row("Workplace pension"), heading("Add a benefit")],
        owner,
      ),
      shot("hr-benefit-people", "/staff/benefits", [heading("Add or change a person")], {
        ...owner,
        run: (page) => row("Workplace pension")(page).click(),
      }),
      shot("hr-trends", "/staff/hr-plan", [heading("Month by month"), heading("HR goals")], hr),
      shot("hr-headcount", "/staff/hr-plan/headcount", [row("Bartender")], hr),
      shot("hr-changes", "/staff/hr-plan/changes", [row("Start a plan")], hr),
      shot("hr-connections", "/settings/integrations/hr", [heading("Who we can work with")], owner),
      shot("hr-connection-file", "/settings/integrations/hr?view=files", [row("Payroll")], owner),
      shot("hr-goals", "/staff/goals", [link(/^Zara Robinson/)], manager),
      shot("hr-goals-person", "/staff/goals", [link("Goals and one-to-ones"), row("Add a goal")], {
        ...manager,
        run: openItem(/^Zara Robinson/),
      }),
      shot(
        "hr-goals-talk",
        null,
        [row("Plan a one-to-one or review"), row("Write up a talk you had")],
        { ...manager, reuse: "hr-goals-person" },
      ),
      shot(
        "hr-vacancies",
        "/staff/hiring/vacancies",
        [link("Vacancies"), row("New vacancy")],
        manager,
      ),
      shot(
        "hr-applicants",
        "/staff/hiring",
        [link("Applicants"), row("Move"), link("Add an applicant")],
        manager,
      ),
      shot("hr-applicant", "/staff/hiring", [row("Plan an interview")], {
        ...manager,
        run: openItem(/^Tess Holloway/),
      }),
    ])(
      { as: "hr", twoStep: true },
      { twoStep: true },
      { as: "restaurant-manager", twoStep: true, property: undefined },
    ),

    // Guides: HR for the team, on a phone
    shot(
      "my-letters",
      "/me/letters",
      [link(/^Change to your hours/), heading("Your rights")],
      staff,
    ),
    shot(
      "my-letter-sign",
      "/me/letters",
      [field("Type your full name"), text("I have read the change"), button("Sign the change")],
      { ...staff, run: openItem(/^Change to your hours/) },
    ),
    shot("accident-report", "/issues/new", [card("Accident or injury")], {
      ...staff,
      run: (page) => card("Accident or injury")(page).click(),
    }),
    shot("accident-safe", null, [field("What needs making safe?")], {
      ...staff,
      reuse: "accident-report",
      view: "first",
    }),
    shot("speak-up-open", "/me/speak-up", [button("Leave this page quickly")], staff),
    shot(
      "speak-up-who",
      "/me/speak-up",
      [heading("Who is it about?"), heading("Who should read it?")],
      staff,
    ),
    shot(
      "speak-up-words",
      "/me/speak-up",
      [field("In your own words"), field("Keep my name out of it")],
      staff,
    ),
    shot(
      "for-me-goals",
      "/me/for-me",
      [row("Run a section on a Saturday"), row("Add a goal")],
      staff,
    ),
    shot(
      "for-me-talks",
      "/me/for-me",
      [row(/One-to-one with.*Planned/), button("Add your words")],
      {
        ...staff,
        run: (page) => row(/One-to-one with [^P]*$/)(page).click(),
      },
    ),
    shot("my-benefits", "/me/benefits", [row("Workplace pension")], staff),
    shot("survey-answer", "/me", [text("I like the staff meals"), button("Send my answers")], {
      ...staff,
      run: openItem(/^Staff meals/),
    }),
    shot("ask-hr", "/me/ask-hr", [field("Your question"), text(/^Read by/)], staff),
    shot("well-being", "/me/well-being", [heading("If you need to talk")], staff),
    shot("my-tips", "/me/tips", [heading("Your share")], { ...staff, as: "foh-manager" }),
    shot("my-interviews", "/me/interviews", [link(/^Nia Forrest/)], {
      ...staff,
      twoStep: true,
      as: "general-manager",
    }),
    shot("interview-scores", "/me/interviews", [css("legend:visible")], {
      ...staff,
      as: "general-manager",
      twoStep: true,
      run: openItem(/^Nia Forrest/),
    }),
    shot("first-papers", "/me/starter", [link(/^Your details/), row("Right to work in the UK")], {
      ...staff,
      as: "new-starter",
    }),

    // Makes an invitation, then opens it signed out: the only picture that uses this person
    // on a phone, so no other picture loses its session.
    shot(
      "invite-open",
      `${base}/app/harbour-inn/settings/people?new=person`,
      [link("Create an account"), link("I already have an account")],
      {
        ...phone,
        as: "other-business-owner",
        property: undefined,
        localOnly: true,
        run: async (page) => {
          await field("Their email address")(page).fill("new.starter@example.com");
          await field("Role")(page).selectOption({ label: "Team member" });
          await press(page, button("Create invitation link"));
          await page.waitForTimeout(2000);
          const url = await page
            .locator("input")
            .evaluateAll((all) => all.map((el) => el.value).find((v) => v.includes("/invite/")));
          if (!url) throw new Error("no invitation link was made");
          await page.context().clearCookies();
          await go(page, url);
        },
      },
    ),
  ];
}
