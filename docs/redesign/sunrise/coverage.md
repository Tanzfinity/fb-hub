# Sunrise coverage audit (24/12/2026)

Worktree `/home/user/fb-hub/.claude/worktrees/dept-home`, branch `claude/sunrise-simpler-app`, commit 1c9a041. Read from the code only: no server, browser, test or database was used. Paths below are under `src/` unless they start with `/`; page paths are under `src/app/app/[orgSlug]`.

**177 page files:** 1 redirect (`app/app/page.tsx`), 3 rebuilt by Tasks 5, 7 and 8, 94 that Tasks 1-2 cover, 23 covered in colour but with four or more separate cards to merge, 56 with their own look that need hand work.
"Covered" means colours and shared parts follow once Tasks 1-2 land. It does not mean the page is already one title, one button and few boxes. The card counts are `<Card>` tags in the page file: a guide, not a count of what one person sees.

Other files that draw: `[orgSlug]/layout.tsx` (shell and notices), `[orgSlug]/loading.tsx` (skeleton: four figures and boxes, will not match the new pages), `[orgSlug]/settings/layout.tsx` (title and pill tabs), `[orgSlug]/spa/layout.tsx` (closed and warning states). There is no `error.tsx` or `not-found.tsx` under `src/app/app` or `src/app/account`.

## 1. Every page

### Operations (29 pages)

| Address | Main files | Look today | Tasks 1-5, 7-9 change | Hand work in Task 10 | Reached from |
|---|---|---|---|---|---|
| `/briefings/[briefingId]` | page.tsx, ai-label.tsx, briefing-ack.tsx | PageHeader, Card, ListRow, ListRows, SectionHeading, Alert; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /briefings |
| `/briefings/new` | page.tsx, briefing-form.tsx | PageHeader, Alert, CheckboxTile | colours, page title | Nothing required; check, and Box strips if wanted | Inside only: /briefings |
| `/briefings` | page.tsx | PageHeader, GlassPanel, GlassRow, HeroCard, ListRow, ListRows, SectionHeading, Alert, EmptyState, Badge, GlassRows | colours, page title | GlassPanel; HeroCard | Operations |
| `/checklists/history` | page.tsx | PageHeader, Card, EmptyState, Badge; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /checklists |
| `/checklists` | page.tsx | PageHeader, Card, FeatureCard, GlassPanel, GlassRow, Alert, EmptyState, Badge, ProgressTrack, GlassRows; 2 cards | colours, page title, card corners | GlassPanel; FeatureCard; ProgressTrack strip | Operations |
| `/checklists/runs/[runId]` | page.tsx, checklist-runner.tsx | PageHeader, Card, Alert, Badge; 2 cards | colours, page title, card corners | checklist-runner own boxes | Inside only: /checklists |
| `/checklists/templates/[templateId]` | page.tsx, department-limit.tsx, template-builder.tsx | PageHeader, Alert, Card | colours, page title, card corners | template-builder bg-ink pills | Inside only: /checklists |
| `/checklists/templates/new` | page.tsx, template-builder.tsx | PageHeader, Alert, Card | colours, page title, card corners | template-builder bg-ink pills | Inside only: /checklists |
| `/checklists/templates` | page.tsx, department-limit.tsx | PageHeader, Card, Alert, EmptyState, Badge; 2 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /checklists |
| `/departments/[departmentId]` | page.tsx, at-property.tsx, department-cards.tsx, department-home.tsx, needs-attention.tsx +16 | Card, ListRow, ListRows, Alert, EmptyState, Badge, LinkTabs, CustomiseBoard | colours, tabs, card corners | own header; FeatureCards; spa diary parts | Inside only: /departments |
| `/departments` | page.tsx | PageHeader, ListRow, ListRows, Alert, EmptyState | colours, page title | Nothing required; check, and Box strips if wanted | Operations |
| `/handovers/[handoverId]` | page.tsx | PageHeader, Card, ListRows, SectionHeading, Alert, Badge; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /handovers |
| `/handovers/new` | page.tsx, handover-form.tsx | PageHeader, Alert, Card | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /handovers |
| `/handovers` | page.tsx | PageHeader, HeroCard, ListRow, ListRows, SectionHeading, Alert, EmptyState, Badge | colours, page title | HeroCard | Operations |
| `/issues/[issueId]` | page.tsx, recovery-panel.tsx | PageHeader, Card, SectionHeading, Alert, Badge; 1 cards | colours, page title, card corners | own 20px boxes | Inside only: /issues |
| `/issues/new` | page.tsx, issue-form.tsx | PageHeader, Alert | colours, page title | Nothing required; check, and Box strips if wanted | Inside only: /issues |
| `/issues` | page.tsx | PageHeader, GlassPanel, GlassRow, HeroCard, ListRow, ListRows, Alert, EmptyState, LinkTabs, GlassRows; LinkTabs | colours, page title, tabs | GlassPanel; HeroCard | Operations |
| `/maintenance/[jobId]` | page.tsx, department-limit.tsx | PageHeader, Card, Alert, Badge; 4 cards | colours, page title, card corners | Layout: 4 separate cards to merge | Inside only: /maintenance |
| `/maintenance/equipment/[assetId]` | page.tsx, department-limit.tsx, asset-fields.tsx | PageHeader, Card, Alert, Badge; 3 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /maintenance/equipment |
| `/maintenance/equipment/new` | page.tsx, department-limit.tsx, asset-fields.tsx | PageHeader, Alert | colours, page title | Nothing required; check, and Box strips if wanted | Inside only: /maintenance/equipment |
| `/maintenance/equipment` | page.tsx, department-limit.tsx | PageHeader, Card, Alert, EmptyState, Badge; 1 cards; MaintenanceTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Operations |
| `/maintenance/new` | page.tsx, department-limit.tsx, job-form.tsx | PageHeader, Alert | colours, page title | Nothing required; check, and Box strips if wanted | Inside only: /maintenance |
| `/maintenance` | page.tsx, department-limit.tsx | PageHeader, Card, GlassPanel, GlassRow, HeroCard, Alert, EmptyState, Badge, LinkTabs, GlassRows; 1 cards; LinkTabs/MaintenanceTabs | colours, page title, tabs, card corners | GlassPanel; HeroCard | Operations |
| `/sops/[docId]/edit` | page.tsx, sop-editor-fields.tsx | PageHeader, Alert, Card, CheckboxTile | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /sops |
| `/sops/[docId]` | page.tsx | PageHeader, Card, Alert, Badge; 4 cards | colours, page title, card corners | Layout: 4 separate cards to merge | Inside only: /sops |
| `/sops/new` | page.tsx, sop-editor-fields.tsx | PageHeader, Card, CheckboxTile | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /sops |
| `/sops` | page.tsx, action-icons.tsx, action-list.tsx, manage-panel.tsx | PageHeader, Card, FeatureCard, EmptyState, Badge, ListRow, ListRows, Alert; 2 cards | colours, page title, card corners | FeatureCard | Operations |
| `/tasks/[taskId]` | page.tsx | PageHeader, ListRows, SectionHeading, Badge | colours, page title | own 20px box | Inside only: /tasks |
| `/tasks` | page.tsx | PageHeader, HeroCard, ListRow, ListRows, SectionHeading, Alert, EmptyState, LinkTabs; LinkTabs | colours, page title, tabs | HeroCard; own 20px boxes | Operations |

### Food & Beverage (29 pages)

| Address | Main files | Look today | Tasks 1-5, 7-9 change | Hand work in Task 10 | Reached from |
|---|---|---|---|---|---|
| `/allergens/chart` | page.tsx, print-button.tsx | PageHeader, Card, Table, Alert, EmptyState; 2 cards; AllergenTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Inside only: AllergenTabs |
| `/allergens/check` | page.tsx, check-results.tsx | PageHeader, Card, Alert, EmptyState, Badge; 2 cards; AllergenTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Food & Beverage |
| `/allergens/dishes/[recipeId]` | page.tsx, approved-summary.tsx, costing-forms.tsx, dish-costing.tsx | PageHeader, Card, Table, Alert, Badge, CheckboxTile; 8 cards | colours, page title, card corners | Layout: 8 separate cards to merge | Inside only: AllergenTabs |
| `/allergens/dishes` | page.tsx | PageHeader, Card, Alert, EmptyState, Badge, CheckboxTile; 3 cards; AllergenTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Inside only: AllergenTabs |
| `/allergens/ingredients/[ingredientId]` | page.tsx, spec-upload.tsx | PageHeader, Card, Alert, CheckboxTile; 4 cards | colours, page title, card corners | Layout: 4 separate cards to merge | Inside only: AllergenTabs |
| `/allergens/ingredients` | page.tsx | PageHeader, Card, Alert, EmptyState, Badge; 2 cards; AllergenTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Inside only: AllergenTabs |
| `/allergens/menus` | page.tsx | PageHeader, Card, Alert, EmptyState; 3 cards; AllergenTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Food & Beverage |
| `/allergens` | page.tsx, approved-summary.tsx | PageHeader, Card, Alert, EmptyState, Badge; 2 cards; AllergenTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Food & Beverage |
| `/allergens/suppliers` | page.tsx | PageHeader, Card, Alert, EmptyState; 2 cards; AllergenTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Inside only: AllergenTabs |
| `/bar` | page.tsx, hub-page.tsx, rows.tsx | PageHeader, Card, FeatureCard, StatTile, Alert, Badge | colours, page title, card corners | hub: every card a FeatureCard | Food & Beverage |
| `/bar/refusals` | page.tsx, department-limit.tsx | PageHeader, Card, SectionHeading, Alert, Badge; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /bar |
| `/eighty-six` | page.tsx, department-limit.tsx | PageHeader, Card, SectionHeading, Alert, Badge; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Food & Beverage |
| `/food-safety/suppliers` | page.tsx, setup-note.tsx, status-badge.tsx, supplier-forms.tsx | PageHeader, Card, Table, Alert, EmptyState, LinkTabs, Badge; 2 cards; FoodSafetyTabs/LinkTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Food & Beverage |
| `/kitchen` | page.tsx, hub-page.tsx, rows.tsx | PageHeader, Card, FeatureCard, StatTile, Alert, Badge | colours, page title, card corners | hub: every card a FeatureCard | Food & Beverage |
| `/kitchen/prep/library` | page.tsx, department-limit.tsx | PageHeader, Card, Alert, EmptyState, Badge; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /kitchen/prep |
| `/kitchen/prep` | page.tsx, department-limit.tsx | PageHeader, Card, SectionHeading, Alert, EmptyState, Badge, LinkTabs; 3 cards; LinkTabs | colours, page title, tabs, card corners | own progress bar | Food & Beverage |
| `/restaurant` | page.tsx, hub-page.tsx, rows.tsx | PageHeader, Card, FeatureCard, StatTile, Alert, Badge | colours, page title, card corners | hub: every card a FeatureCard | Food & Beverage |
| `/stock/costing` | page.tsx, department-limit.tsx | PageHeader, Card, Alert, Badge, LinkTabs; 2 cards; LinkTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Food & Beverage |
| `/stock/deliveries` | page.tsx, delivery-form.tsx | PageHeader, Card, Alert, EmptyState; 2 cards; StockTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Food & Beverage |
| `/stock/items/[itemId]` | page.tsx, department-limit.tsx, item-form.tsx | PageHeader, Card, Alert, Badge; 4 cards | colours, page title, card corners | Layout: 4 separate cards to merge | Inside only: StockTabs or /stock |
| `/stock/items/new` | page.tsx, department-limit.tsx, item-form.tsx | PageHeader, Card, Alert; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: StockTabs or /stock |
| `/stock/order` | page.tsx, department-limit.tsx, print-button.tsx | PageHeader, Card, Alert, EmptyState, Badge; 1 cards; StockTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Inside only: StockTabs or /stock |
| `/stock` | page.tsx, department-limit.tsx | PageHeader, Card, HeroCard, Alert, EmptyState, Badge; 1 cards; StockTabs | colours, page title, tabs, card corners | HeroCard; bg-ink chips; own 20px boxes | Food & Beverage |
| `/stock/stocktakes/[stocktakeId]` | page.tsx, department-limit.tsx, count-sheet.tsx | PageHeader, Card, Alert, Badge; 2 cards | colours, page title, card corners | count-sheet own boxes | Inside only: /stock/stocktakes |
| `/stock/stocktakes` | page.tsx | PageHeader, Card, Alert, EmptyState, Badge; 2 cards; StockTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Food & Beverage |
| `/stock/suppliers/[supplierId]` | page.tsx, department-limit.tsx, supplier-form.tsx | PageHeader, Card, Alert, Badge; 2 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /stock/suppliers |
| `/stock/suppliers/new` | page.tsx, department-limit.tsx, supplier-form.tsx | PageHeader, Card, Alert; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /stock/suppliers |
| `/stock/suppliers` | page.tsx, department-limit.tsx | PageHeader, Card, Alert, EmptyState, Badge; 1 cards; StockTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | F&B "Suppliers" when Food safety is off; else StockTabs |
| `/stock/waste` | page.tsx, quick-waste.tsx | PageHeader, Card, Alert, EmptyState; 3 cards; StockTabs | colours, page title, tabs, card corners | quick-waste uses undefined bg-card | Food & Beverage |

### Events (10 pages)

| Address | Main files | Look today | Tasks 1-5, 7-9 change | Hand work in Task 10 | Reached from |
|---|---|---|---|---|---|
| `/events/[eventId]/edit` | page.tsx, event-form.tsx, events-limit.tsx, extra-details.tsx, template-picker.tsx | PageHeader, Card, Alert; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /events |
| `/events/[eventId]` | page.tsx, events-limit.tsx, menu-card.tsx, menu-open-button.tsx, readers-picker.tsx | PageHeader, Card, Alert, Badge; 7 cards | colours, page title, card corners | Layout: 7 separate cards to merge | Inside only: /events |
| `/events/[eventId]/sheet/edit` | page.tsx, events-limit.tsx, extra-details.tsx, sheet-editor.tsx, sheet-lines-editor.tsx | PageHeader, Card, Alert; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /events |
| `/events/[eventId]/sheet` | page.tsx, check-results.tsx, event-dietary-check.tsx, issued-sheet.tsx, menu-open-button.tsx +4 | PageHeader, Card, Alert, EmptyState, Badge; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /events |
| `/events/new` | page.tsx, event-form.tsx, events-limit.tsx, extra-details.tsx, template-picker.tsx | PageHeader, Card, Alert; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /events |
| `/events` | page.tsx, events-limit.tsx | PageHeader, Card, GlassPanel, GlassRow, HeroCard, Alert, EmptyState, Badge, LinkTabs, GlassRows; 1 cards; EventsTabs/LinkTabs | colours, page title, tabs, card corners | GlassPanel; HeroCard | Events |
| `/events/rooms` | page.tsx, events-limit.tsx, space-form.tsx | PageHeader, Card, Alert, EmptyState, Badge; 3 cards; EventsTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Events |
| `/events/settings` | page.tsx, events-limit.tsx, fields-manager.tsx | PageHeader, Card, Alert, EmptyState, Badge; 2 cards; EventsTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Inside only: /events |
| `/events/settings/templates/[templateId]` | page.tsx, events-limit.tsx, sheet-lines-editor.tsx, template-editor.tsx | PageHeader, Alert; EventsTabs | colours, page title, tabs | Nothing required; check, and Box strips if wanted | Inside only: EventsTabs |
| `/events/tasks` | page.tsx | PageHeader, Card, Alert, EmptyState, Badge; 1 cards; EventsTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Events |

### Rooms (9 pages)

| Address | Main files | Look today | Tasks 1-5, 7-9 change | Hand work in Task 10 | Reached from |
|---|---|---|---|---|---|
| `/housekeeping/assign` | page.tsx, housekeeping-limit.tsx | PageHeader, Card, SectionHeading, Alert, EmptyState, Badge, LinkTabs; 2 cards; HousekeepingTabs/LinkTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Rooms |
| `/housekeeping/lost/[itemId]` | page.tsx, housekeeping-limit.tsx, lost-forms.tsx | PageHeader, Card, Alert, Badge; 4 cards | colours, page title, card corners | Layout: 4 separate cards to merge | Inside only: /housekeeping/lost |
| `/housekeeping/lost/new` | page.tsx, lost-forms.tsx | PageHeader, Card, EmptyState; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /housekeeping/lost |
| `/housekeeping/lost` | page.tsx | PageHeader, Card, Alert, EmptyState, Badge; 1 cards; HousekeepingTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Rooms |
| `/housekeeping` | page.tsx, housekeeping-limit.tsx | PageHeader, ListRow, ListRows, SectionHeading, Alert, EmptyState, LinkTabs; HousekeepingTabs/LinkTabs | colours, page title, tabs | Nothing required; check, and Box strips if wanted | Rooms |
| `/housekeeping/rooms/[roomId]` | page.tsx, checklist-runner.tsx, housekeeping-limit.tsx | PageHeader, Card, SectionHeading, Alert, Badge; 8 cards | colours, page title, card corners | Layout: 8 separate cards to merge | Inside only: /housekeeping |
| `/housekeeping/setup` | page.tsx, housekeeping-limit.tsx, setup-forms.tsx | PageHeader, Card, ListRow, ListRows, SectionHeading, Alert, EmptyState; 3 cards; HousekeepingTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Inside only: /housekeeping |
| `/housekeeping/setup/rooms/[roomId]` | page.tsx, housekeeping-limit.tsx, setup-forms.tsx | PageHeader, Card, Alert; 2 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /housekeeping |
| `/housekeeping/setup/types/[typeId]` | page.tsx, housekeeping-limit.tsx, setup-forms.tsx | PageHeader, Card, Alert; 2 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /housekeeping |

### Spa (12 pages)

| Address | Main files | Look today | Tasks 1-5, 7-9 change | Hand work in Task 10 | Reached from |
|---|---|---|---|---|---|
| `/spa/appointments/[id]` | page.tsx, mfa-required.tsx, booking-forms.tsx, confirm-button.tsx, consult-panel.tsx +2 | PageHeader, Card, ListRow, ListRows, SectionHeading, Alert, Badge; 3 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /spa |
| `/spa/bookings/[ref]` | page.tsx, booking-forms.tsx, confirm-button.tsx, export-button.tsx | PageHeader, Card, ListRow, ListRows, SectionHeading, Alert, Badge; 3 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /spa/bookings |
| `/spa/bookings` | page.tsx, booking-forms.tsx, confirm-button.tsx | PageHeader, ListRow, ListRows, SectionHeading, Alert, EmptyState; SpaTabs | colours, page title, tabs | Nothing required; check, and Box strips if wanted | Spa |
| `/spa/diary` | page.tsx, block-form.tsx, booking-panel.tsx, booking-tone.tsx, diary-board.tsx +4 | PageHeader, Card, ListRow, ListRows, SectionHeading, Alert, EmptyState, LinkTabs, Badge; 2 cards; LinkTabs/SpaTabs | colours, page title, tabs, card corners | area-spa colours; bg-ink switch; booking colours | Spa |
| `/spa/my-day` | page.tsx | PageHeader, Card, ListRow, ListRows, Alert, EmptyState; 1 cards; SpaTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Spa |
| `/spa/packages` | page.tsx, booking-setup-forms.tsx | PageHeader, Card, SectionHeading, Alert, EmptyState; 2 cards; SpaTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Spa |
| `/spa` | page.tsx, booking-forms.tsx | PageHeader, StatTile, ListRow, ListRows, SectionHeading, Alert, EmptyState; SpaTabs | colours, page title, tabs | StatTiles | Spa |
| `/spa/setup/online` | page.tsx, copy-text.tsx, online-settings.tsx | PageHeader, Card, Alert, EmptyState; 3 cards; SpaTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Inside only: /spa/setup |
| `/spa/setup` | page.tsx, mfa-required.tsx, booking-setup-forms.tsx, department-link-notice.tsx, forms.tsx | PageHeader, Card, ListRow, ListRows, SectionHeading, Alert, EmptyState; 13 cards; SpaTabs | colours, page title, tabs, card corners | Layout: 13 separate cards to merge | Spa |
| `/spa/treatments` | page.tsx, booking-setup-forms.tsx, forms.tsx | PageHeader, Card, SectionHeading, Alert, EmptyState; 3 cards; SpaTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Spa |
| `/spa/vouchers` | page.tsx, booking-forms.tsx, voucher-lookup.tsx | PageHeader, Card, SectionHeading, Alert, EmptyState, Badge; 2 cards; SpaTabs | colours, page title, tabs, card corners | own 20px boxes | Spa |
| `/spa/waitlist` | page.tsx, booking-forms.tsx | PageHeader, Card, SectionHeading, Alert, EmptyState, Badge; 1 cards; SpaTabs | colours, page title, tabs, card corners | own 20px boxes | Spa |

### HR & Payroll (28 pages)

| Address | Main files | Look today | Tasks 1-5, 7-9 change | Hand work in Task 10 | Reached from |
|---|---|---|---|---|---|
| `/clock` | page.tsx, clock-panel.tsx, clock-pin-card.tsx | PageHeader, Card, Alert; 3 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | HR & Payroll |
| `/requests` | page.tsx, holiday-balance.tsx, sick-card.tsx, choice-tiles.tsx, leave-request-form.tsx +3 | PageHeader, Card, GlassPanel, GlassRow, ListRows, SectionHeading, Alert, EmptyState, GlassRows, Badge; 2 cards | colours, page title, card corners | GlassPanel; glass-rim button | HR & Payroll |
| `/rota/absence` | page.tsx | PageHeader, Card, Table, Alert, EmptyState; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | HR & Payroll |
| `/rota/clocking` | page.tsx, department-limit.tsx, kiosk-link-form.tsx, use-my-location.tsx | PageHeader, Card, Alert, CheckboxTile; 3 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /rota toolbar and links |
| `/rota/clocking/poster` | page.tsx, print-button.tsx | component draws all | colours | own title; .paper; must stay unchanged | Inside only: /rota toolbar and links |
| `/rota/history` | page.tsx | PageHeader, Card, Table, Alert, Badge; 3 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /rota toolbar and links |
| `/rota/leave` | page.tsx | PageHeader, Card, Alert, Badge, CheckboxTile; 3 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /rota toolbar and links |
| `/rota/me` | page.tsx, holiday-balance.tsx, clock-pin-card.tsx | PageHeader, Card, Badge, Alert; 8 cards | colours, page title, card corners | Layout: 8 separate cards to merge | Inside only: /rota toolbar and links |
| `/rota/notice` | page.tsx | PageHeader, Card, Table, Alert, Badge; 3 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /rota toolbar and links |
| `/rota` | page.tsx, day-weather.tsx, weather-icon.tsx, labour-cost.tsx, pms-day-line.tsx +21 | PageHeader, Alert, Card, Badge, CheckboxTile | colours, page title, card corners | own head (RotaHead); day view and range tints; .rota-classic reach | HR & Payroll |
| `/rota/people` | page.tsx | PageHeader, Card, Alert, CheckboxTile; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /rota toolbar and links |
| `/rota/planning` | page.tsx, calendar-settings.tsx | PageHeader, Card, CheckboxTile, Alert, Badge; 5 cards | colours, page title, card corners | Layout: 5 separate cards to merge | HR & Payroll |
| `/rota/print` | page.tsx, print-button.tsx | CheckboxTile | colours | own title and 20px form; must stay unchanged on paper | Inside only: /rota toolbar and links |
| `/rota/range` | page.tsx, more-menu.tsx, view-picker.tsx | PageHeader, Card, Table, Alert, Badge; 1 cards | colours, page title, card corners | department tints on --surface; bg-accent/10 | Inside only: /rota toolbar and links |
| `/rota/shifts/[shiftId]` | page.tsx, person-day-picker.tsx, shift-form.tsx | PageHeader, Card, Badge, CheckboxTile; 3 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /rota toolbar and links |
| `/rota/timesheets` | page.tsx, break-stepper.tsx, clock-photo-strip.tsx | PageHeader, Card, Table, Alert, Badge; 4 cards | colours, page title, card corners | Layout: 4 separate cards to merge | HR & Payroll |
| `/rota/today` | page.tsx, show-more-list.tsx, working-today.tsx | PageHeader, Card, Badge | colours, page title, card corners | draws outside .rota-classic (today-rota-panel) | NO computer menu; staff phone tab only |
| `/rota/week-plan` | page.tsx, pms-week-figures.tsx | PageHeader, Card, Table, Alert, Badge; 3 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | HR & Payroll |
| `/staff/[membershipId]` | page.tsx, mfa-required.tsx, hr-panel.tsx, reveal-ni.tsx, staff-document-controls.tsx +4 | PageHeader, Card, Badge, Alert; 7 cards | colours, page title, card corners | Layout: 7 separate cards to merge | Inside only: /staff |
| `/staff/competency` | page.tsx | PageHeader, Card, StatTile, Table, Alert, EmptyState, Badge, CheckboxTile; 3 cards; WorkforceTabs | colours, page title, tabs, card corners | StatTiles | HR & Payroll |
| `/staff/competency/setup` | page.tsx | PageHeader, Card, Alert, EmptyState, Badge; 2 cards; WorkforceTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Inside only: /staff/competency |
| `/staff/hr-log` | page.tsx, mfa-required.tsx | PageHeader, Card, Table, EmptyState; 1 cards; WorkforceTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | HR & Payroll |
| `/staff/new-starters` | page.tsx | PageHeader, Card, ListRow, ListRows; 2 cards; WorkforceTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | HR & Payroll |
| `/staff/onboarding` | page.tsx | PageHeader, Card; 1 cards; WorkforceTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Inside only: WorkforceTabs |
| `/staff` | page.tsx, certificate-badge.tsx | PageHeader, Card, EmptyState, Badge; 1 cards; WorkforceTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | HR & Payroll |
| `/staff/pay` | page.tsx, mfa-required.tsx | PageHeader, Card, Table, Alert, EmptyState, Badge; 2 cards; WorkforceTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | HR & Payroll |
| `/staff/pay/sickness` | page.tsx, mfa-required.tsx | PageHeader, Card, Table, Alert, EmptyState; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | HR & Payroll |
| `/staff/skills` | page.tsx, skill-header.tsx | PageHeader, Card, Table, EmptyState; 2 cards; WorkforceTabs | colours, page title, tabs, card corners | bg-accent/20 key | HR & Payroll |

### Safety (24 pages)

| Address | Main files | Look today | Tasks 1-5, 7-9 change | Hand work in Task 10 | Reached from |
|---|---|---|---|---|---|
| `/audits/actions/[actionId]` | page.tsx, action-done-form.tsx | PageHeader, Card, Alert, Badge; 4 cards | colours, page title, card corners | Layout: 4 separate cards to merge | Inside only: /audits/actions |
| `/audits/actions` | page.tsx | PageHeader, Card, EmptyState, Badge, LinkTabs; 1 cards; AuditsTabs/LinkTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Safety |
| `/audits` | page.tsx, score-badge.tsx | PageHeader, Card, HeroCard, EmptyState, Badge, LinkTabs; 3 cards; AuditsTabs/LinkTabs | colours, page title, tabs, card corners | HeroCard | Safety |
| `/audits/runs/[runId]` | page.tsx, audit-runner.tsx, print-button.tsx, score-badge.tsx | PageHeader, Card, Alert, Badge; 5 cards | colours, page title, card corners | audit-runner own boxes | Inside only: AuditsTabs |
| `/audits/templates/[templateId]` | page.tsx, template-editor.tsx | PageHeader, Card, Alert, Badge; 3 cards | colours, page title, card corners | template-editor own boxes | Inside only: AuditsTabs |
| `/audits/templates/new` | page.tsx, template-editor.tsx | PageHeader, Alert | colours, page title | template-editor own boxes | Inside only: AuditsTabs |
| `/audits/templates` | page.tsx | PageHeader, Card, EmptyState, Badge; 2 cards; AuditsTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Inside only: AuditsTabs |
| `/food-safety/cleaning` | page.tsx, cleaning-signoff.tsx, offline-sync.tsx, photo-field.tsx, photo-link.tsx +1 | PageHeader, Card, Alert, EmptyState, Badge; 5 cards; FoodSafetyTabs | colours, page title, tabs, card corners | Layout: 5 separate cards to merge | Safety |
| `/food-safety/deliveries` | page.tsx, delivery-supplier-field.tsx, outcome-fields.tsx, photo-field.tsx, photo-link.tsx | PageHeader, Card, Alert, EmptyState, Badge; 2 cards; FoodSafetyTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Safety |
| `/food-safety/equipment` | page.tsx, equipment-add-form.tsx, setup-note.tsx | PageHeader, Card, Alert, EmptyState; 2 cards; FoodSafetyTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Inside only: /food-safety |
| `/food-safety/haccp/[planId]/edit` | page.tsx, plan-builder.tsx, setup-note.tsx | PageHeader, Alert, Card; FoodSafetyTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Inside only: /food-safety/haccp |
| `/food-safety/haccp/[planId]` | page.tsx, plan-actions.tsx, version-view.tsx, setup-note.tsx | PageHeader, Card, Alert, Badge, Table; 3 cards; FoodSafetyTabs | colours, page title, tabs, card corners | plan-actions dialog uses undefined bg-card | Inside only: /food-safety/haccp |
| `/food-safety/haccp/[planId]/v/[versionNo]` | page.tsx, plan-actions.tsx, version-view.tsx | PageHeader, Alert, Card, Table, Badge | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /food-safety/haccp |
| `/food-safety/haccp` | page.tsx | PageHeader, Card, Alert, EmptyState, Badge; 1 cards; FoodSafetyTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Safety |
| `/food-safety` | page.tsx, offline-sync.tsx, photo-field.tsx, photo-link.tsx, temperature-form.tsx | PageHeader, Card, GlassPanel, GlassRow, HeroCard, Table, Alert, EmptyState, Badge, GlassRows; 3 cards; FoodSafetyTabs | colours, page title, tabs, card corners | GlassPanel; HeroCard | Safety |
| `/food-safety/records` | page.tsx, photo-link.tsx, retention-card.tsx, print-button.tsx | PageHeader, Card, Table, Alert, Badge; 2 cards; FoodSafetyTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Safety |
| `/food-safety/suppliers/[supplierId]` | page.tsx, setup-note.tsx, document-upload.tsx, status-badge.tsx, supplier-forms.tsx | PageHeader, Card, Alert, EmptyState, Badge; 6 cards; FoodSafetyTabs | colours, page title, tabs, card corners | Layout: 6 separate cards to merge | Inside only: /food-safety/suppliers |
| `/regulatory/[category]` | page.tsx, filters.tsx, item-list.tsx | PageHeader, Card, Alert, EmptyState, Badge, LinkTabs; 4 cards; LinkTabs | colours, page title, tabs, card corners | Layout: 4 separate cards to merge | Inside only: /regulatory |
| `/regulatory/item/[id]` | page.tsx, assess-form.tsx, control-picker.tsx, explanation-card.tsx, obligation-form.tsx +1 | PageHeader, Card, SectionHeading, Alert, Badge; 4 cards | colours, page title, card corners | Layout: 4 separate cards to merge | Inside only: /regulatory |
| `/regulatory/licences/[id]` | page.tsx, condition-list.tsx, control-picker.tsx, licence-copy.tsx, licence-form.tsx | PageHeader, Card, Alert, Badge; 5 cards | colours, page title, card corners | Layout: 5 separate cards to merge | Inside only: /regulatory/licences |
| `/regulatory/licences` | page.tsx, department-limit.tsx, licence-form.tsx | PageHeader, Card, GlassPanel, GlassRow, Alert, EmptyState, Badge, GlassRows; 3 cards | colours, page title, card corners | GlassPanel | Safety |
| `/regulatory/martyns-law` | page.tsx, martyns-law-forms.tsx | PageHeader, Card, Alert, Badge, LinkTabs; 3 cards; LinkTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Safety |
| `/regulatory` | page.tsx, area-card.tsx, mark-seen.tsx | PageHeader, Card, Alert, LinkTabs, Badge; 3 cards; LinkTabs | colours, page title, tabs, card corners | area-card colours | Safety |
| `/regulatory/settings` | page.tsx | PageHeader, Card; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Inside only: /regulatory |

### Reports (6 pages)

| Address | Main files | Look today | Tasks 1-5, 7-9 change | Hand work in Task 10 | Reached from |
|---|---|---|---|---|---|
| `/reports/[key]` | page.tsx, department-limit.tsx, property-picker.tsx, report-period.tsx, report-view.tsx +1 | PageHeader, Card, Alert, LinkTabs | colours, page title, tabs, card corners | bg-ink period pills | Inside only: /reports |
| `/reports` | page.tsx, department-limit.tsx, hub-card.tsx, property-picker.tsx, report-period.tsx | PageHeader, Card, Alert, LinkTabs, IconCircle | colours, page title, tabs, card corners; Task 9 adds Figures by area | bg-ink period pills; raw boxes | Reports |
| `/reports/performance` | page.tsx, department-limit.tsx, performance-block.tsx | PageHeader, LinkTabs, Card, Table, Alert, Badge; LinkTabs | colours, page title, tabs, card corners | Nothing required; check, and Box strips if wanted | Reports |
| `/reports/summary` | page.tsx, department-limit.tsx, audit-report-card.tsx, events-report-card.tsx, daily-chart.tsx +4 | PageHeader, Card, HeroCard, Alert, LinkTabs, Table, Badge; 5 cards; LinkTabs | colours, page title, tabs, card corners | HeroCard; bg-ink pills; charts | In the plan table but not in the spec menu; inside /reports |
| `/rota/takings` | page.tsx, department-limit.tsx | PageHeader, Card, Table, Alert, Badge; 2 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Reports |
| `/staff/reports` | page.tsx | PageHeader, Card, Table, Alert, Badge; 10 cards; WorkforceTabs | colours, page title, tabs, card corners | own 20px boxes; 10 cards | Reports |

### All pages: Settings (12 pages)

| Address | Main files | Look today | Tasks 1-5, 7-9 change | Hand work in Task 10 | Reached from |
|---|---|---|---|---|---|
| `/settings/integrations` | page.tsx, connection-forms.tsx, connections-section.tsx, mfa-required.tsx, connection-card.tsx +1 | Card, Alert, Badge; 1 cards | colours, card corners | Nothing required; check, and Box strips if wanted | All pages: Settings |
| `/settings/locations` | page.tsx | Card, Alert, EmptyState, Badge; 4 cards | colours, card corners | Layout: 4 separate cards to merge | All pages: Settings |
| `/settings/modules/departments` | page.tsx, modules-tabs.tsx | Card, Badge, CheckboxTile; 2 cards; ModulesTabs | colours, tabs, card corners | Nothing required; check, and Box strips if wanted | Inside only: Settings tabs |
| `/settings/modules` | page.tsx, modules-tabs.tsx | Card, Badge; 3 cards; ModulesTabs | colours, tabs, card corners | Nothing required; check, and Box strips if wanted | Inside only: Settings tabs |
| `/settings` | page.tsx | Card, Badge, CheckboxTile; 2 cards | colours, card corners | Nothing required; check, and Box strips if wanted | All pages: Settings |
| `/settings/people/[membershipId]` | page.tsx, department-picker.tsx | Card, Alert, Badge; 8 cards | colours, card corners | Layout: 8 separate cards to merge | Inside only: Settings tabs |
| `/settings/people/deleted` | page.tsx | Card, Alert, EmptyState, Badge; 1 cards | colours, card corners | Nothing required; check, and Box strips if wanted | Inside only: Settings tabs |
| `/settings/people/import` | page.tsx, import-form.tsx | Card, Alert, Badge; 1 cards | colours, card corners | Nothing required; check, and Box strips if wanted | Inside only: Settings tabs |
| `/settings/people` | page.tsx, department-picker.tsx, invite-form.tsx | Card, EmptyState, Badge, Alert; 4 cards | colours, card corners | Layout: 4 separate cards to merge | Inside only: Settings tabs |
| `/settings/roles/[roleId]` | page.tsx | Card, Alert, Badge, CheckboxTile; 5 cards | colours, card corners | Layout: 5 separate cards to merge | Inside only: Settings tabs |
| `/settings/roles` | page.tsx | Card, Badge; 3 cards | colours, card corners | glass-button link | Inside only: Settings tabs |
| `/settings/roles/positions` | page.tsx | Card, Badge; 3 cards | colours, card corners | Nothing required; check, and Box strips if wanted | Inside only: Settings tabs |

### Header, phone bar and unlisted (15 pages)

| Address | Main files | Look today | Tasks 1-5, 7-9 change | Hand work in Task 10 | Reached from |
|---|---|---|---|---|---|
| `/actions` | page.tsx, action-icons.tsx, action-list.tsx, manage-panel.tsx | PageHeader, Card, HeroCard, ListRow, ListRows, SectionHeading, Alert, EmptyState, Badge, CheckboxTile; 1 cards | colours, page title, card corners | bg-ink pills; HeroCard | Not in a menu; from My work |
| `/approvals` | page.tsx, bulk-leave-list.tsx | PageHeader, FeatureCard, GlassPanel, ListRows, SectionHeading, EmptyState, Badge, Alert | colours, page title | navy glass panel (page.tsx:168); FeatureCard | Not in a menu; from My work (inbox/page.tsx:95) |
| `/approvals/requests` | page.tsx, request-parts.tsx, review-request-row.tsx | PageHeader, ListRows, Alert, EmptyState, LinkTabs, Badge; LinkTabs | colours, page title, tabs | Nothing required; check, and Box strips if wanted | Inside /approvals |
| `/areas/[area]` | page.tsx, assistant-card.tsx, assistant-summary.tsx, background-picker.tsx, calendar-card.tsx +41 | PageHeader, CustomiseBoard, Card, FeatureCard, GlassPanel, StatTile, ListRow, ListRows, Table, Alert, EmptyState, Badge, | colours, page title, card corners | area colours, 26px box, glass panel; no task covers it | NO menu (deliberate); saved addresses only |
| `/assistant/copilot` | page.tsx, ai-label.tsx, assistant-panel.tsx, ask-panel.tsx, briefing-panel.tsx +1 | PageHeader, Card, SectionHeading, Alert, Badge; AssistantTabs | colours, page title, tabs, card corners | AI surface: hero, chip | Inside only: AssistantTabs |
| `/assistant/log` | page.tsx | PageHeader, ListRow, ListRows, Alert, EmptyState; AssistantTabs | colours, page title, tabs | Nothing required; check, and Box strips if wanted | Inside only: AssistantTabs |
| `/assistant` | page.tsx, ai-label.tsx, assistant-panel.tsx, ask-panel.tsx, mode-banner.tsx | PageHeader, Card, Alert, Badge; 1 cards; AssistantTabs | colours, page title, tabs, card corners | AI surface: hero, waves, chip | Header: Manager Assistant link (computer only) |
| `/assistant/settings` | page.tsx | PageHeader, Card, StatTile, Alert; 3 cards; AssistantTabs | colours, page title, tabs, card corners | StatTile; own 16px box | Inside only: AssistantTabs |
| `/inbox` | page.tsx, action-icons.tsx, action-list.tsx, manage-panel.tsx | PageHeader, Card, ListRow, ListRows, SectionHeading, Alert, EmptyState, Badge, LinkTabs; 2 cards; LinkTabs | Task 8 rebuilds | Check only | Header: My work |
| `/me` | page.tsx, my-first-90-days.tsx, my-record.tsx, legal-links-card.tsx, push-toggle.tsx +1 | Card, ListRow, ListRows, Alert, Badge, IconCircle; 4 cards | colours, card corners | own title (no PageHeader); bg-ink avatar | NO computer menu; phone account sheet, /more, and links in actions, clock, requests, rota/me |
| `/more` | page.tsx, legal-links-card.tsx, push-toggle.tsx | PageHeader, ListRow, ListRows, Card, Alert, IconCircle | Task 5 rebuilds | Check only | Phone bar: Menu |
| `/notifications` | page.tsx | PageHeader, Card, ListRow, ListRows, EmptyState, Badge; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Bell leaves; inside My work Updates (inbox/page.tsx:203) |
| `/` | page.tsx, assistant-card.tsx, assistant-summary.tsx, background-picker.tsx, calendar-card.tsx +61 | PageHeader, Alert, CustomiseBoard, Card, GlassPanel, StatTile, ListRow, ListRows, Table, EmptyState, Badge, LinkTabs, Ta | Task 7 rebuilds manager Home; staff greeting and department home stay (colours only, Task 10) | Staff greeting (own 4xl title) and department home: glass, bg-ink, area-spa marks | Header: Home |
| `/search` | page.tsx | PageHeader, Card, ListRow, ListRows, EmptyState, SearchField; 1 cards | colours, page title, card corners | Nothing required; check, and Box strips if wanted | Header: search box |
| `/today` | page.tsx, action-icons.tsx, action-list.tsx, manage-panel.tsx, pms-today-card.tsx +4 | PageHeader, FeatureCard, GlassPanel, Alert, Badge, ProgressTrack, Card, ListRow, ListRows, EmptyState | colours, page title, card corners | navy glass panel (page.tsx:319); FeatureCard; no task covers it | NO menu; saved pins and phone home only |

### Account (2 pages)

| Address | Main files | Look today | Tasks 1-5, 7-9 change | Hand work in Task 10 | Reached from |
|---|---|---|---|---|---|
| `/account/security` | page.tsx, logo.tsx, mfa-manager.tsx | Card, Alert, Badge; 1 cards | colours, only if this page gets the marker | needs the marker; own title | Account menu |
| `/account/terms` | page.tsx, accept-form.tsx, logo.tsx, company-details.tsx, public-footer.tsx | Card, Alert; 1 cards | colours, only if this page gets the marker | needs the marker; own title; public footer | Shown by the terms check, no link needed |
## 2. Does the Sunrise scope reach it?

| Surface | Reached | Note |
|---|---|---|
| Dialogs, sheets | Yes | All are native `<dialog>` inside the shell; no `createPortal`; Radix is used only for Label, Slot and Tabs. The plan's "Dialogs render outside the shell" is wrong but harmless. Backdrops stay `bg-black/40-50`, and navy `rgb(16 44 64)` in `components/app-shell/bottom-sheet.tsx:48` and `components/help/page-help.tsx:53` |
| Dropdowns | Yes | `cell-menu`, `more-menu`, `new-menu`, `jump-box`, header menus. Select arrow is a fixed `%235f6b70` in `components/ui/form-controls.tsx` |
| Toasts | Yes | `components/forms/notices.tsx`, inside the shell |
| Empty states, skeletons, forms, tables, charts | Yes | Token colours |
| Error page, "Page not found" | **No** | Any `notFound()` or error in a workspace page is drawn by `src/app/not-found.tsx` or `src/app/error.tsx`, outside the shell: old colours, no menus |
| Department home, staff home | Yes | Own title, glass and FeatureCards remain |
| Clock page `/app/[org]/clock` | Yes | `/clock/[code]` only redirects |
| Tablet kiosk `/kiosk/[token]` | **No** | Outside the shell, dark sidebar tokens. Matches the spec's "every other page" |
| `/account/security`, `/account/terms` | **Not until each has the marker** | No shared account layout exists |
| `/verify` | **No** | People meet it half-way through pay and HR pages |
| `/help`, `/onboarding`, `/suspended`, `/invite`, `/admin` | No | Outside the workspace. Help opens from the shell |

## 3. Colours

**Tokens in use that need a Sunrise value, light and dark** (uses, main places):
- Ground and boxes: `--background` 8, `--surface` 162, `--surface-muted` 159, `--table-head` 3, `--border` 403, `--input` 34, `--card-edge`, `--shadow-sm/card/md/lg`, `--mist` 4 (phone-more-sheet, your-areas)
- Text: `--foreground`, `--muted-foreground` 1,246, `--accent-text` 127
- Buttons and picks: `--primary` 179, `--primary-hover` 1 (requests), `--primary-foreground` 14, `--cta` 13, `--cta-hover`, `--cta-foreground` (the real main button), `--accent` 25, `--accent-foreground` 4, `--tint` 38, `--tint-foreground` 11, `--ink` 22, `--ink-foreground` 19, `--ring` 40
- States: `--success`, `--warning`, `--danger` with their tint, solid and text forms, `--info` 17, `--leave` 10, `--neutral-tint` 26, `--neutral-foreground`
- Charts: `--chart-line` 8, `--chart-track` 8, `--chart-highlight` 2, `--chart-covers` 2, `--hero`, `--hero-foreground` (charts/frame, assistant-panel, nav-link)
- Assistant: `--ai-surface`, `--ai-chip`, `--ai-wave-1`, `--ai-wave-2`, `--ai-border`
- Headers: `--band`, `--hero-wash`, `--gradient-word`, `--strip-1` to `--strip-4`, `--icon-disc`, `--panel-glass-fill/edge/sheen/shadow`, all `--glass-*` (a second `:root` block, `app/globals.css` about 1135-1171)
- Other: `--sidebar-foreground` (shell-controls, background-picker), `--sea-glass` 1, `--diary-booked`, `--diary-booked-edge`, `--diary-confirmed`, `--diary-checked-in` (spa status meaning: decide keep or tune)

**Fixed colours that will not change with tokens:**
- `app/globals.css`: nine `.area-*` sets, `.area-card*`, `.gloss-regulatory`, `.gloss-assistant`, `.command-band*`, `.band-*`, navy shadows in `.glass-rim` and `.glass-*`, `.tint-ink` `#2c4c7a`
- `components/app-shell/header-areas.ts:35` `HEADER_AREA_COLOURS`, used inline in `_dashboard/your-areas.tsx:131`
- `app/layout.tsx:41` browser bar colour `#eef6f3` / `#081214`; `app/manifest.ts:12`
- `bg-(image:--band)` with white text: `approvals/page.tsx:168`, `today/page.tsx:319`, `_dashboard/coming-up-list.tsx:95`, `areas/_areas/needs-you-panel.tsx:71`, `components/ui/glass-row.tsx:37`, `phone-header.tsx:56`, `phone-bar.tsx:75`, `phone-more-sheet.tsx:114`
- Spa online accent (`modules/spa/.../accent.ts`, `online-settings.tsx:12`) is shown to guests: leave
- Charts and SVGs otherwise use tokens. No `dark:` classes and no raw Tailwind colours except white and black.

**Old fault found:** `bg-card` and `bg-muted` are not defined, so they draw nothing: `modules/food-safety/components/haccp/plan-actions.tsx:59` (dialog background) and `modules/stock/components/quick-waste.tsx:19`. Not seen in a browser.

**Knock-on effects**
- Logo: the wordmark uses `text-accent-text` / `text-accent` and `--foreground`, so it changes with Sunrise. It needs its own tokens.
- Department tints mix with `--surface` and `--foreground`, so they shift wherever `.rota-classic` is missing: `modules/rota/components/day-view.tsx`, `day-agenda.tsx`, `view-toolbar.tsx`, `rota/range/page.tsx`.
- Print: today's light `:root` block also applies on paper. A light Sunrise block that is not inside `@media screen` changes `allergens/chart`, `food-safety/records`, `reports/[key]`, audit runs, event sheets, HACCP plans and `stock/order`, which print outside `.paper`. `lib/print-theme.test.ts` would not notice.
- Light Sunrise `:root:has(...)` weighs the same as `:root[data-theme="dark"]`, so a token with no dark Sunrise value shows light in dark mode.
- Radii are shared `@theme` tokens; changing them also changes the rota grid and public pages.

## 4. Access checks, plan Task 3 table against the page

| Page | Plan | Page | Result |
|---|---|---|---|
| `/staff/hr-log` | `hr_pay`, `audit.view` | also `staff` (`staff/hr-log/page.tsx:46`) | **Page stricter** |
| `/staff/reports` | `workforceReportAccess.any` | also `staff` (`staff/reports/page.tsx:64`) | **Page stricter** |
| `/housekeeping/assign` | `inspect` or `manage` | opens on either (`:48`) but needs a property (`:56`) and then `housekeeping.inspect` after department cover (`:57-59`), else a limit page | **Page stricter in effect** |
| `/stock/deliveries`, `/stock/stocktakes`, `/stock/waste` | `stock.count` or `stock.manage` | module only (`:38`, `:32`, `:46`) | Plan narrower |
| `/spa/bookings`, `/spa/waitlist` | Spa menu's rule | module only (`:43`, `:34`), plus `spa/layout.tsx` | Plan narrower |
| `/spa/vouchers` | `spa.manage` or `spa.book` | module only (`:31`), then a "no access" message (`:46`) | Same in effect |
| `/staff/pay/sickness`, `/staff/hr-log` | - | both also ask for two-step sign-in (`:73`, `:56`) | A prompt, not a refusal |
| `/settings/locations` (already in the footer) | `locations.manage` | `locations.manage` or `org.manage` (`:50`) | Menu narrower |
| All other rows | | | Match |

Matching rows checked: `/maintenance/equipment`, `/eighty-six`, `/kitchen/prep`, `/stock/costing`, `/allergens/check`, `/allergens/menus`, `/events/tasks`, `/events/rooms`, `/spa/packages`, `/rota/week-plan`, `/rota/absence`, `/rota/takings`, `/staff/new-starters`, `/staff/skills`, `/staff/competency`, `/food-safety/cleaning`, `/food-safety/deliveries`, `/food-safety/records`, `/audits/actions`, `/regulatory/licences`, `/regulatory/martyns-law`, `/reports/summary`, `/reports/performance`, `/settings/integrations`.

## 5. Finding pages

**No way in from the new menus on a computer:** `/me` (birthday, notification choices), `/today` (saved pin only), `/rota/today`, `/areas/[area]` (deliberate).
**On a phone:** no Manager Assistant link in the spec's phone header; `/more` can carry it.
**From one place only:** `/notifications` (My work), `/actions` and `/approvals` (My work), `/bar/refusals` (bar hub and department cards), `/reports/summary` (Reports page).
**From inside a page:** see the last column of the table. Rota links were read in `rota/page.tsx:619-650`.
**Addresses in the spec or plan that do not exist:** none found.
**Spec and plan disagree:** the plan has `/reports/summary` and `/reports/performance`; the spec's Reports menu has only "Performance summary" (`/reports/performance`), so the "in order, spec §4" test cannot pass for both.
**Second row of tabs:** pages show the shell's `AreaTabs` and their own module tabs. `AreaTabs` and `trailFor` follow the old `NavModel` groups, whose first tab is `/areas/*`. Task 4 edits `breadcrumb-trail.ts` and Task 9 tests that no tab links to `/areas/*`, but no step rebuilds `AreaTabs` from the new menus.

## Not confirmed
Anything visual: `bg-card`, the logo and tint shifts, and print changes are read from the code, not seen.
