-- Rollback of 20270207100040_assign_open_shift.sql: put the old app back first: the new one calls it.
drop function public.assign_open_shift(uuid, uuid, uuid);
