-- A voice per saved character (task 1.13): an id from the voice library in packages/api
-- (voices.ts). NULL: the writer picks a voice that fits the person.
ALTER TABLE characters ADD COLUMN voice_id TEXT;
