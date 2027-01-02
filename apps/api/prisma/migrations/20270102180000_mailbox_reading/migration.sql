-- Why a mailbox is not read (02/01/2027): « Au moins une boîte n'a pas été lue depuis 30 minutes » named neither the mailbox
-- nor the cause. A closed list, never what the server said. `skipped_message_at`: a message the application could not write,
-- left in the mailbox at OVH, so that it no longer keeps the following ones from being read.
ALTER TABLE mailboxes
  ADD COLUMN read_error text CONSTRAINT mailboxes_read_error CHECK (read_error IN ('NO_PASSWORD', 'PASSWORD_REFUSED', 'UNREACHABLE', 'FAILED')),
  ADD COLUMN skipped_message_at timestamptz(3);

GRANT SELECT (read_error, skipped_message_at, last_synced_at) ON mailboxes TO legarec_staff;
GRANT SELECT (read_error, skipped_message_at), UPDATE (read_error, skipped_message_at) ON mailboxes TO legarec_worker;
