-- The tab « Contacts » of a debtor (request of the user, 22/12/2026): the e-mails and phones that Société Contacts
-- (api.societe-contacts.com) publishes for a company, proposed to the colleague who opens the tab, never added by themselves.

ALTER TYPE secret_name ADD VALUE 'SOCIETE_CONTACTS_API_KEY' AFTER 'ENRICHMENT_API_KEY';
-- A coordinate taken from that list says so.
ALTER TYPE contact_source ADD VALUE 'DIRECTORY';

-- One line per SIREN, kept thirty days: read again when somebody opens the tab after that.
CREATE TABLE company_contacts (
  siren text PRIMARY KEY CHECK (siren ~ '^[0-9]{9}$'),
  checked_at timestamptz(3) NOT NULL DEFAULT now(),
  -- Five at most of each, in the order of the provider, those no longer seen on the website of the company last. Checked by the worker.
  emails text[] NOT NULL DEFAULT '{}' CHECK (cardinality(emails) <= 5),
  phones text[] NOT NULL DEFAULT '{}' CHECK (cardinality(phones) <= 5)
);
CREATE INDEX company_contacts_checked ON company_contacts (checked_at);
CALL app.secure('company_contacts');
-- Seen by whoever reads a debtor with that SIREN: their own policies decide. A debtor anonymized has no SIREN left.
CREATE POLICY staff_read ON company_contacts FOR SELECT TO legarec_staff USING (siren IN (SELECT d.siren FROM public.debtors d));
CREATE POLICY worker_all ON company_contacts TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (siren, checked_at, emails, phones) ON company_contacts TO legarec_staff;
GRANT SELECT (siren, checked_at, emails, phones), INSERT (siren, checked_at, emails, phones), UPDATE (checked_at, emails, phones), DELETE
  ON company_contacts TO legarec_worker;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- The key as the vault keeps it, encrypted: the worker alone calls the provider.
CREATE FUNCTION app.societe_contacts_key(OUT id uuid, OUT value_cipher bytea)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT s.id, s.value_cipher FROM public.vault_secrets s
  WHERE s.name::text = 'SOCIETE_CONTACTS_API_KEY' AND s.status = 'VALID' AND s.value_cipher IS NOT NULL ORDER BY s.created_at DESC LIMIT 1
$$;
-- Whether a key is there, for the screen: nothing of it.
CREATE FUNCTION app.societe_contacts_ready() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.vault_secrets s
    WHERE s.name::text = 'SOCIETE_CONTACTS_API_KEY' AND s.status = 'VALID' AND s.value_cipher IS NOT NULL)
$$;
REVOKE EXECUTE ON FUNCTION app.societe_contacts_key(), app.societe_contacts_ready() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.societe_contacts_key() TO legarec_worker;
GRANT EXECUTE ON FUNCTION app.societe_contacts_ready() TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
