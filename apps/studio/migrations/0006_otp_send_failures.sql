-- Why the SMS provider (OTPIQ) refused to send a sign-in code: its HTTP status and its own
-- message, so the owner can see the reason. No phone number and no code are kept here.
CREATE TABLE IF NOT EXISTS otp_send_failures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  status INTEGER NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);
