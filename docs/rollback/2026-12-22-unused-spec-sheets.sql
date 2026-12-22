-- Undo 20261223270000 (owner's say only). The app keeps working: files of removed or replaced
-- spec sheets are then left in storage again. Deleted files do not come back.
drop policy if exists "Allergen managers can delete unused spec sheets" on storage.objects;
