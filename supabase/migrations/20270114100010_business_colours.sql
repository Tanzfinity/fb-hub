-- Taventra Hub · Business colours: each business chooses the colours of its own app (29/12/2026).
-- Needs nothing else. It can go live before the code: null means Sunrise, today's look.
--  * organisations.app_colours holds the name of a palette, or the business's own main and supporting colours and perhaps a page tint. No CSS is ever stored: the app works
--    every colour out from these values (src/core/business-colours).
--  * Who may change it: the row rule on organisations already asks for org.manage. The audit trigger on organisations records the change.
--  * workspace_context() sends the whole organisation row, so no function changes and no page needs another call.
--  * A demo is shared by its visitors, so it can never have colours of its own.
-- Tests: supabase/tests/business_colours_test.sql

alter table public.organisations
  add column app_colours jsonb,
  add constraint organisations_app_colours_valid check (
    app_colours is null
    or case when jsonb_typeof(app_colours) = 'object' then
      coalesce(
        app_colours - 'palette' = '{}'::jsonb
        and jsonb_typeof(app_colours -> 'palette') = 'string'
        and app_colours ->> 'palette' in (
          'wine-peach', 'pearl-winter', 'mulled-wine', 'ocean-breeze', 'pearl-mauve', 'eucalyptus-glow',
          'dreamy-periwinkle', 'mint-lagoon', 'elite-blue', 'bordo', 'dutch-white', 'deep-green',
          'mushroom-brown', 'dark-merlot', 'smoky-grey', 'cocoa-brown', 'golden-amber'
        ), false)
      or coalesce(
        app_colours - array['main', 'support', 'page'] = '{}'::jsonb
        and jsonb_typeof(app_colours -> 'main') = 'string'
        and app_colours ->> 'main' ~ '^#[0-9a-f]{6}$'
        and jsonb_typeof(app_colours -> 'support') = 'string'
        and app_colours ->> 'support' ~ '^#[0-9a-f]{6}$'
        and (not app_colours ? 'page'
          or (jsonb_typeof(app_colours -> 'page') = 'string' and app_colours ->> 'page' ~ '^#[0-9a-f]{6}$')
        ), false)
    else false end
  ),
  add constraint organisations_app_colours_not_demo check (app_colours is null or not is_demo);

comment on column public.organisations.app_colours is
  'Colours of the signed-in app: {"palette": name}, or {"main", "support", optional "page"} as #rrggbb. Null is Sunrise. Editable by org.manage.';

grant update (app_colours) on public.organisations to authenticated;
