# Recipe costing and gross profit per dish — design

Status: approved by the owner on 18/12/2026 (roadmap, competitor report idea).

## Why

Chefs and owners need to price dishes properly and see quickly when a supplier price rise eats into a dish's profit. Today the app knows each dish (Allergens) and what each stock item costs per unit at each site (Stock), but nothing joins them and no selling prices exist.

## What it is, and is not

- It shows **expected** cost and gross profit per portion, from recipe amounts and current stock prices. It does not show real profit from sales: takings are daily totals with no per-dish sales. Per-dish sales need a till link (later).
- It never changes allergen records, never sets or suggests prices on its own, and shows nothing to customers.

## Goals

1. **Costing card on each Allergens dish** (`/allergens/dishes/[recipeId]`, a "Costing" section), for people with `stock.manage`:
   - Ingredient lines: a stock item with an amount and unit, e.g. "Beef mince, 180 g", or a sub-recipe with a number of portions.
   - For a sub-recipe: how many portions the recipe makes (its yield).
   - Per site: the menu price including VAT, and the VAT rate (0%, 5% or 20%; default 20%).
   - The target gross profit % for the dish (default 70%).
   - The result for each site: cost per portion, food cost %, gross profit % and gross profit per portion in £, against the target.
2. **Recipe costing page** (`/stock/costing`): every dish costed at the chosen site, sortable by GP %, cost or price. Dishes below target are marked red. A note on a dish whose cost has moved 5% or more since its price was last saved ("Cost up 8% since the price was set").
3. **Action Centre:** "Dish below target GP" (priority 3, Work) for each dish and site below target, for `stock.manage` holders at that site.
4. **Download:** a "Dish costing" report in the reports hub (csv/xlsx/pdf, below-target rows in red), logged like every other report download.

## Non-goals

- Real profit from till sales, menu engineering (popularity × profit), suggested prices, yield/waste factors per ingredient, labour cost per dish, nutritional data.
- Costing for drinks made from stock items is possible with the same tools (a "dish" is any Allergens recipe), but there is no special cocktail or spirit-measure handling.

## Anti-goals

- Changing a costing line must never trigger an allergen review or touch the approved allergen record.
- No price or cost is ever shown to people without `stock.manage` (stock costs are already restricted to them).

## Constraints and rules

- Money in integer pence where stored; costs worked out as numeric and shown to the penny; percentages to one decimal.
- **GP % = (price without VAT − cost) ÷ price without VAT.** Price without VAT = price including VAT ÷ (1 + VAT rate). Food cost % = cost ÷ price without VAT.
- **Units:** a line's unit converts to the stock item's unit within mass (g ↔ kg) and volume (ml ↔ litre); otherwise the line must use the stock item's own unit (each, bottle, portion …). The form only offers units that work.
- **Sites:** stock items belong to one site. A line points at one stock item; at another site it uses the active stock item with the same name (case and spaces ignored). If there is none, that line shows "No price at this site" and the dish's cost there is marked incomplete (no GP shown, no Action Centre item).
- **Sub-recipes:** cost per portion = the sub-recipe's total cost ÷ its yield. Nesting up to 5 levels; a loop or a missing yield makes the dish incomplete rather than an error.
- **"Cost moved since price set":** when a price is saved, the cost at that moment is kept with it. The note shows when today's cost differs by 5% or more.
- **Access:** Stock and Allergens modules on, `stock.manage` at the site. Costings are business-wide per dish (lines, yield, target); prices are per site. Writes only through `SECURITY DEFINER` functions; RLS select for `stock.manage` holders; nothing for anon; cross-tenant isolation tests.
- All wording British English, through next-intl; 360 px and 1440 px, light and dark, 0 axe violations.

## Approaches

- **A. Costing attached to Allergens dishes, kept in separate tables (chosen by the owner).** One list of dishes; costing changes never touch allergen approvals. Needs the Allergens module on.
- B. A separate dish list inside Stock. Works without Allergens, but staff keep two lists of dishes that drift apart.
- C. Quantities added to the allergen recipe lines. One record, but every portion change would force an allergen re-approval. Rejected.

## Data (builder's detail; my calls marked)

- `rc_costings` (one per dish): recipe_id, organisation_id, yield_portions (for sub-recipes, 1–1000, default 1), target_gp_pct (1–95, default 70), updated_by/at.
- `rc_lines`: costing lines; either st_item_id + quantity + unit, or sub_recipe_id + portions; sort_order; note ≤ 60.
- `rc_prices`: recipe_id, location_id, price_pence (incl. VAT, 1–100,000,000), vat_rate (0, 5, 20), cost_at_set (numeric pence), set_by/at.
- `rc_costing(org, location)`: one SQL function that returns, per dish at the site, cost, completeness, price, GP %, target and the cost-moved flag. The page, the Action Centre item and the report all use it, so the numbers always agree.
- Action Centre: `private.action_items_for` is copied from its latest version with the one new kind, `dish_gp_below_target`, ref id md5(kind:recipe:location).
- Report: `public.log_export` is copied from its latest version with the new kind `dish_costing` (Stock module and `stock.manage`).
- Demo sample data at the next requested rebuild.

## Left to the builder

Exact layout of the card and page within DESIGN_SYSTEM.md, message wording, help guide text, sort defaults, and how the stock item picker searches.
