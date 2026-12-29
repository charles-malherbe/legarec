-- What MySendingBox asks for a letter (request of the user, 29/12/2026: « Dans rédaction mettre prix envoi payant comme
-- MySendingBox »): the price of the shortest letter Legarec posts, by way of sending, read from the account of the firm by
-- the worker (`POST /letters/price`), since the API itself reaches no provider. Never typed nor guessed: no line while
-- MySendingBox has not answered. Neither a case nor a letter: two amounts.
CREATE TABLE letter_prices (
  channel text PRIMARY KEY CHECK (channel IN ('LETTER', 'REGISTERED_LETTER')),
  price_cents integer NOT NULL CHECK (price_cents > 0),
  read_at timestamptz(3) NOT NULL
);
CALL app.secure('letter_prices');
CREATE POLICY worker_all ON letter_prices TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (channel, price_cents, read_at), INSERT (channel, price_cents, read_at), UPDATE (price_cents, read_at) ON letter_prices TO legarec_worker;
CREATE POLICY staff_read ON letter_prices FOR SELECT TO legarec_staff USING ((SELECT app.staff_role()) IS NOT NULL);
GRANT SELECT (channel, price_cents, read_at) ON letter_prices TO legarec_staff;
