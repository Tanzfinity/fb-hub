# Spa diary board implementation plan

**Goal:** a spa diary that shows booking progress by colour, lets managers block time, takes several thermal bookings at once, and moves bookings by drag and drop.

**Spec:** the owner's message of 22/12/2026: booked = grey, confirmed = light blue, checked in = green; managers can block time for treatments and the thermal suite; several thermal bookings at the same time; drag and drop on thermal and treatments. **Branch:** `claude/department-home` (it changes that branch's spa dashboard). Nothing goes live.

## Global constraints
Those of `2026-12-22-department-home.md`, plus: status is always written in words (colour is never the only cue); every drag has a keyboard and tap alternative (WCAG 2.5.7); the database decides whether a slot is free, never the screen; a refused move puts the booking back and says why; no guest or health detail in block reasons.

## Decisions
1. **Confirmed** is `spa_bookings.confirmed_at` / `confirmed_by`, for the whole booking. `spa_appointments.status` keeps its values, so the slot, voucher, report and import rules do not change. (The header's own status `confirmed` only means "live"; the app shows it as Booked until `confirmed_at` is set.) Confirming can be undone. Existing bookings start unconfirmed: we have no record that the guest confirmed.
2. **Colours** (`bookingTone()`): `checked_in` green; `booked` + confirmed light blue; `booked` grey; `completed` quiet surface with a green edge and "Completed"; cancelled / no-show faded, dashed edge, struck through, so they are not mistaken for booked grey. A clash keeps its own red edge and word on top of the status colour. Imported bookings keep a marker in words. Blocked time is hatched dark with "Blocked" and the reason.
3. **Blocks**: one row per room or therapist. New permission `spa.block`, given to roles that hold `spa.book` and also plan a rota (`rota.manage`) or hold `spa.manage`; department scope applies as for every spa write. A block over existing bookings is refused, naming how many, unless "Block anyway" is chosen; those bookings are then marked as clashes to move. A block stops new bookings, moves and free-time suggestions.
4. **Thermal**: a thermal room's column shows bookings side by side with places used ("6 of 8 places"). One form adds several separate bookings at one time, each with a guest name and number of guests: all are saved or none. Capacity still limits the room.
5. **Drag and drop**: 15-minute steps, mouse, and press-and-hold on touch. It moves time, therapist or room. Guests of one booking with the same treatment, room and time move together (couples and thermal groups). A changed therapist applies to the dragged guest only. A move shows straight away, is checked by the database, and offers Undo. `spa.book` is enough, as for today's Move form. A moved booking stays confirmed.

## Contract (exact)
SQL, all `SECURITY DEFINER`, `search_path = ''`, `authenticated` only:
- `spa_confirm_booking(p_org uuid, p_booking uuid, p_confirmed boolean) returns void` (`spa.book`; refused when no live line is still `booked`; imported bookings allowed). Audited in `spa_appointment_events` kind `confirmed` / `unconfirmed`.
- `spa_move_group(p_org uuid, p_appointment uuid, p_therapist uuid, p_room uuid, p_starts_at timestamptz) returns integer`: the dragged line takes the therapist; its group (same booking, treatment, room, start; live, manual) moves together, checked with all of them excluded and added back one by one. Returns lines moved.
- `spa_block_time(p_org uuid, p_location uuid, p_rooms uuid[], p_therapists uuid[], p_starts_at timestamptz, p_ends_at timestamptz, p_reason text, p_force boolean) returns uuid[]` (`spa.block`; 1-30 targets, 5 minutes to 24 hours, reason up to 80). Overlap without force: errcode `P0001`, message `There are N bookings in that time. Move them first, or block anyway.`
- `spa_unblock_time(p_org uuid, p_block uuid) returns void`.
- `spa_book_many(p_org uuid, p_location uuid, p_treatment uuid, p_room uuid, p_starts_at timestamptz, p_bookings jsonb) returns jsonb` (`spa.book`; treatment without a therapist only; 1-20 entries `{guest_name, guests 1-20, guest_stay_ref?, payment?}`; at most 40 guests; returns `[{booking_id, ref}]`).
- Table `public.spa_blocks(id, organisation_id, location_id, department_id, room_id, therapist_id, starts_at, ends_at, reason, created_by, created_at)`, exactly one of room/therapist; select under the same rule as `spa_appointments`; no direct writes. `spa_slot_problem` returns `blocked`; `spa_require_slot` says "That time is blocked in the diary."

App: `src/modules/spa/diary.ts` gains `bookingTone(a)`, `DiaryBlock`, and `confirmed: boolean` on `DiaryAppointment`; `DiaryBoard` (client) in `src/modules/spa/components/diary-board.tsx`; actions `confirmBookingAction`, `moveGroupAction`, `blockTimeAction`, `unblockTimeAction`, `bookManyAction` in `src/modules/spa/diary-actions.ts`.

## Tasks
| # | Task | Owns |
|---|---|---|
| S1 | Database, suite `spa_diary_board_test.sql`, rollback script, types, `spa.block` key | `supabase/`, `docs/rollback/2026-12-22-spa-diary-board.sql`, `src/core/permissions.ts`, `database.types.ts`, `permissionGroups` label |
| S2 | The board: colours, blocks shown, thermal lanes and places, drag and drop with undo; full diary page and department panel | `diary.ts`, `diary-grid.tsx`, `diary-board.tsx`, `dept-day.ts`, `today-diary-panel.tsx`, `spa/diary/page.tsx`, messages `spa.board` |
| S3 | Actions and forms: confirm, block / unblock, several thermal bookings; confirm on the booking and appointment pages; status words everywhere | `diary-actions.ts`, `diary-schemas.ts`, `block-form.tsx`, `thermal-form.tsx`, `confirm-button.tsx`, `spa/bookings`, `spa/appointments`, messages `spa.diaryForms` |
| S4 | Fresh review (security, code), accessibility and browser checks as spa manager, therapist, receptionist, restaurant manager | none |

## Review focus
- Two people drop on the last place at once: one is refused, nobody is double booked.
- Dragging across the clock change, past closing time, or onto a blocked slot: refused, booking returns.
- A thermal group larger than the places left: nothing saved, the message says how many places are free.
- A restaurant manager calling any of the five functions directly: refused.
- A phone user scrolling the diary must not move a booking by accident.
