-- F&B Hub · Stage I fix: HR & Pay needs Staff Management, so it is only
-- recommended for business types that also recommend Staff Management.
-- (Recommending it everywhere stopped new workspaces from being created for
-- those business types: found by the Stage I database tests.)
update public.business_templates
  set recommended_modules = array_remove(recommended_modules, 'hr_pay')
  where 'hr_pay' = any (recommended_modules)
    and not ('staff' = any (recommended_modules));
