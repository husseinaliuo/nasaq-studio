-- Video sizes (16 Dec 2026): the user picks the frame's shape (tall, square or wide) and every
-- part is drawn and made at that shape. A generation started before this was tall.
ALTER TABLE generations ADD COLUMN aspect_ratio TEXT NOT NULL DEFAULT '9:16'
  CHECK (aspect_ratio IN ('9:16', '1:1', '16:9'));
