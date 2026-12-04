-- Delivery reports of the SMS of the team (lot R): every few minutes, with the reading of the SMS account, the worker asks
-- OVH again what became of the SMS sent in the last 3 days (`GET /sms/<account>/outgoing/<id>`, signed API): delivered
-- (`delivered_at`), or not delivered (`FAILED`, `UNDELIVERED`). Without an answer within 3 days, the SMS stays « envoyé ».

ALTER TABLE exchanges ADD COLUMN delivered_at timestamptz(3);
CREATE INDEX exchanges_sms_reports ON exchanges (occurred_at) WHERE channel = 'SMS' AND direction = 'OUT' AND state = 'SENT' AND delivered_at IS NULL;

GRANT SELECT (delivered_at), UPDATE (delivered_at) ON exchanges TO legarec_worker;
GRANT SELECT (delivered_at) ON exchanges TO legarec_staff;
