-- Taventra Hub · Roll back of spa online booking (20261225100000 to 20261225100060).
-- The previous app version works with these database changes, so nothing needs to be removed: this closes the
-- booking page of every spa. Guests' private links still work. Bookings already made stay in the diary.
-- One spa can do the same from Spa set-up → Online booking.
-- Requests nobody has answered stay on Bookings; accept or decline them there.

update public.spa_settings set online_enabled = false, updated_at = now() where online_enabled;
