-- Signature of the letters (questions 308 and 378, answered on 07/12/2026).
--
-- « Directeur signataire »: the Director who signs for the firm (quotes, invoices, « direction ») is chosen in Paramètres du
-- cabinet by a Director, among the Directors in office (setting `firm.signature.director`, Director only, never under a
-- delegation); without a choice, or once the one chosen is no longer in office, the Director in office created first, as
-- before.
--
-- The image of the signature of a Director, put by that Director in Paramètres du cabinet (a PNG or a JPEG, real type and
-- size checked by the API, then read by ClamAV): the letters of the firm carry that of the Directeur signataire, the latest
-- one found clean and not withdrawn. Without one, a letter is signed as before (« Pour le cabinet …, Service recouvrement »).

CREATE TABLE director_signatures (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  -- Whose signature: always the Director who put it (policy below).
  director_id uuid NOT NULL REFERENCES users (id),
  storage_key text NOT NULL UNIQUE CHECK (storage_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  kind text NOT NULL CHECK (kind IN ('PNG', 'JPEG')),
  -- 2 Mo at most: a signature is a small image.
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 2097152),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  scan_status scan_status NOT NULL DEFAULT 'PENDING',
  scanned_at timestamptz(3),
  -- Withdrawn by its Director, or replaced by a newer one found clean: never used again, its file erased by the worker.
  withdrawn_at timestamptz(3),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT director_signatures_scanned CHECK ((scan_status = 'PENDING') = (scanned_at IS NULL))
);
CREATE INDEX director_signatures_director ON director_signatures (director_id, created_at DESC);

CALL app.secure('director_signatures');

-- The team sees whether a Director has a signature, never its key; a Director puts and withdraws their own only.
CREATE POLICY staff_read ON director_signatures FOR SELECT TO legarec_staff USING (true);
CREATE POLICY staff_add ON director_signatures FOR INSERT TO legarec_staff
  WITH CHECK ((SELECT app.staff_role()) = 'DIRECTOR' AND director_id = (SELECT app.user_id()) AND scan_status = 'PENDING' AND scanned_at IS NULL
    AND withdrawn_at IS NULL);
CREATE POLICY staff_withdraw ON director_signatures FOR UPDATE TO legarec_staff
  USING ((SELECT app.staff_role()) = 'DIRECTOR' AND director_id = (SELECT app.user_id()) AND withdrawn_at IS NULL)
  WITH CHECK (director_id = (SELECT app.user_id()) AND withdrawn_at IS NOT NULL);
GRANT SELECT (id, director_id, kind, size_bytes, scan_status, scanned_at, withdrawn_at, created_at),
  INSERT (director_id, storage_key, kind, size_bytes, sha256, scan_status), UPDATE (withdrawn_at) ON director_signatures TO legarec_staff;
-- The analysis by ClamAV (task `scan-signature`), the erasure of a file withdrawn, and the letters, which read the image.
CREATE POLICY worker_read ON director_signatures FOR SELECT TO legarec_worker USING (true);
CREATE POLICY worker_scan ON director_signatures FOR UPDATE TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, director_id, storage_key, kind, scan_status, scanned_at, withdrawn_at, created_at), UPDATE (scan_status, scanned_at, withdrawn_at)
  ON director_signatures TO legarec_worker;
-- The sweep of the files without a row: this column holds keys too.
CREATE POLICY definer_read ON director_signatures FOR SELECT TO legarec_definer USING (true);
GRANT SELECT (id, director_id, storage_key, kind, scan_status, withdrawn_at, created_at) ON director_signatures TO legarec_definer;

-- `app.firm_signer` takes the Director in office created first when none is chosen.
GRANT SELECT (created_at) ON users TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE OR REPLACE FUNCTION app.referenced_files(keys text[]) RETURNS SETOF text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  -- The purge alone; and never a question larger than a batch of the sweep.
  IF current_setting('role') <> 'legarec_retention' OR keys IS NULL OR cardinality(keys) > 1000 THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT d.storage_key FROM public.documents d WHERE d.storage_key = ANY (keys);
  RETURN QUERY SELECT a.storage_key FROM public.creditor_agreements a WHERE a.storage_key = ANY (keys);
  RETURN QUERY SELECT r.storage_key FROM public.call_recordings r WHERE r.storage_key = ANY (keys);
  RETURN QUERY SELECT s.storage_key FROM public.director_signatures s WHERE s.storage_key = ANY (keys);
END
$$;

-- « Directeur signataire »: the Director in office chosen in Paramètres du cabinet, or else the one created first; whether
-- they were chosen; and their signature in use, the latest found clean and not withdrawn (NULL without one). No row
-- without a Director in office. For the team (Paramètres du cabinet, billing) and for the worker (the letters).
CREATE FUNCTION app.firm_signer(OUT director_id uuid, OUT first_name text, OUT last_name text, OUT chosen boolean, OUT signature_id uuid)
RETURNS SETOF record
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  wanted uuid;
BEGIN
  SELECT CASE WHEN s.value #>> '{}' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (s.value #>> '{}')::uuid END INTO wanted
  FROM public.settings s WHERE s.key = 'firm.signature.director';
  RETURN QUERY
  SELECT u.id, u.first_name, u.last_name, u.id IS NOT DISTINCT FROM wanted,
    (SELECT g.id FROM public.director_signatures g WHERE g.director_id = u.id AND g.scan_status = 'CLEAN' AND g.withdrawn_at IS NULL
     ORDER BY g.created_at DESC, g.id DESC LIMIT 1)
  FROM public.users u WHERE u.role = 'DIRECTOR' AND u.status = 'ACTIVE'
  ORDER BY u.id IS NOT DISTINCT FROM wanted DESC, u.created_at, u.id LIMIT 1;
END
$$;
REVOKE ALL ON FUNCTION app.firm_signer() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.firm_signer() TO legarec_staff, legarec_worker;

-- « Directeur signataire » is chosen by a Director only, like the identity of the firm, never under a delegation.
CREATE OR REPLACE FUNCTION app.save_setting(wanted text, new_value jsonb, version_id uuid, previous bytea) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT (CASE
    WHEN wanted IN ('firm.cabinet.siren', 'firm.cabinet.vat', 'firm.cabinet.iban', 'firm.cabinet.bic', 'firm.cabinet.holder', 'firm.cabinet.bankName',
      'firm.cabinet.chequePayee', 'firm.cabinet.chequeAddress', 'firm.cabinet.letters', 'firm.signature.director') THEN coalesce(app.staff_role() = 'DIRECTOR', false)
    WHEN wanted LIKE 'firm.%' THEN app.administers_office()
    WHEN wanted LIKE 'technical.%' THEN app.acts_as_director('TECHNICAL')
    ELSE false
  END) THEN
    PERFORM app.refuse('42501');
  END IF;
  INSERT INTO public.settings AS s (key, value, updated_by, on_behalf_of_id) VALUES (wanted, new_value, app.user_id(), app.on_behalf_of())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, version = s.version + 1, updated_by = EXCLUDED.updated_by, on_behalf_of_id = EXCLUDED.on_behalf_of_id, updated_at = now();
  INSERT INTO public.setting_versions (id, key, previous_cipher, changed_by, on_behalf_of_id) VALUES (version_id, wanted, previous, app.user_id(), app.on_behalf_of());
END
$$;

-- « Confirmer l'adresse » (question 341, answered on 07/12/2026): the manager and the Director, on a case they act on, as
-- « Modifier le débiteur »; no longer the claims officer.
CREATE OR REPLACE FUNCTION app.confirm_debtor_address(target uuid, returned uuid) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  found_case uuid;
  may boolean;
  waiting uuid;
BEGIN
  IF app.staff_role() IS NULL OR app.staff_role() NOT IN ('DIRECTOR', 'COLLECTION_MANAGER') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.id, app.can_act_on_case(c.officer_id) AND c.anonymized_at IS NULL, c.address_check_sending INTO found_case, may, waiting
  FROM public.cases c WHERE c.id = target AND app.can_read_case(c.officer_id) FOR UPDATE;
  IF found_case IS NULL THEN
    RETURN NULL;
  END IF;
  IF NOT may THEN
    PERFORM app.refuse('42501');
  END IF;
  IF waiting IS NULL OR waiting <> returned THEN
    RETURN 'CHANGED';
  END IF;
  UPDATE public.cases c SET address_check_since = NULL, address_check_sending = NULL, address_checked_at = clock_timestamp() WHERE c.id = target;
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_id, actor_label, on_behalf_of_id)
  SELECT c.id, c.creditor_id, 'ADDRESS_CONFIRMED', 'Adresse confirmée', 'Après un courrier revenu : les courriers peuvent repartir', 'info',
    app.actor_kind(), app.actor_id(), app.actor_label(), app.on_behalf_of()
  FROM public.cases c WHERE c.id = target;
  RETURN 'DONE';
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
