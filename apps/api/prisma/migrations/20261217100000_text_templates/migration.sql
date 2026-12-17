-- Les modèles de Paramètres › Modèles deviennent des textes à champs (décision de l'utilisateur du 15/12/2026, fin de
-- Handlebars, lot 4a) : des parties nommées de texte brut avec des {{champs}}, sans HTML, sans condition ni boucle ; la mise
-- en page, les listes et tout ce qui dépend des données sont les composants React de packages/documents.
--   * Une version écrite en texte garde `format = 'text'` et `source` = `{"zones":{"objet":"…","corps":"…"}}` (un objet JSON
--     de textes, vérifié ici). Les e-mails transactionnels (`email:<nom>`) restent en Handlebars jusqu'au lot 4b.
--   * Les versions d'avant (`format = 'hbs'`) sont converties une fois par le worker (`template-conversion`) : sans condition
--     ni boucle, elles deviennent des parties de texte et gardent leur état (le Handlebars reste dans `legacy_source`) ;
--     sinon elles sont archivées (en attente : annulées), le modèle repasse à la version du catalogue, et le Directeur
--     reçoit une notification qui les nomme. Chaque conversion est dans le journal d'audit.
--   * Un document de Facturation émis avant (question 458 : il se réimprime à l'identique) garde son PDF : rendu une seule
--     fois avec le Handlebars de son émission (`billing-freeze`), rangé dans le stockage des documents (sha256), relu à
--     chaque réimpression (`frozen_billing_pdfs`).

-- ── Versions des modèles ──────────────────────────────────────────────────────────────────────────────────────────────
CREATE FUNCTION app.text_template_source(source text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  parsed jsonb;
BEGIN
  BEGIN
    parsed := source::jsonb;
  EXCEPTION WHEN others THEN
    RETURN false;
  END;
  RETURN jsonb_typeof(parsed) = 'object'
    AND (SELECT array_agg(k) FROM jsonb_object_keys(parsed) k) = ARRAY['zones']
    AND jsonb_typeof(parsed -> 'zones') = 'object'
    AND (SELECT count(*) FROM jsonb_object_keys(parsed -> 'zones')) BETWEEN 1 AND 20
    AND NOT EXISTS (SELECT 1 FROM jsonb_each(parsed -> 'zones') z WHERE jsonb_typeof(z.value) <> 'string' OR z.key !~ '^[a-z0-9_-]{1,40}$');
END
$$;
REVOKE ALL ON FUNCTION app.text_template_source(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.text_template_source(text) TO legarec_definer;

ALTER TABLE template_versions ADD COLUMN format text NOT NULL DEFAULT 'hbs' CHECK (format IN ('hbs', 'text'));
-- The Handlebars of a version converted into text (15/12/2026), kept as it was; what the conversion did to a version of before.
ALTER TABLE template_versions ADD COLUMN legacy_source text CHECK (octet_length(legacy_source) <= 500000);
ALTER TABLE template_versions ADD COLUMN conversion text CHECK (conversion IN ('CONVERTED', 'ARCHIVED', 'LEFT'));
ALTER TABLE template_versions ADD CONSTRAINT template_versions_text CHECK (format <> 'text' OR app.text_template_source(source));
CREATE INDEX template_versions_legacy ON template_versions (created_at) WHERE format = 'hbs' AND conversion IS NULL;

GRANT INSERT (format), UPDATE (source, format, legacy_source, conversion) ON template_versions TO legarec_definer;
-- Read whole by Prisma (a row without `select`): the source of before is the firm's own text, nothing more.
GRANT SELECT (format, legacy_source, conversion) ON template_versions TO legarec_staff;
GRANT SELECT (format, legacy_source, conversion) ON template_versions TO legarec_worker;

ALTER TYPE notification_kind ADD VALUE 'TEMPLATES_ARCHIVED';

-- ── PDF figés des documents émis avant ────────────────────────────────────────────────────────────────────────────────
CREATE TABLE frozen_billing_pdfs (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  billing_document_id uuid UNIQUE REFERENCES billing_documents (id),
  commercial_document_id uuid UNIQUE REFERENCES commercial_documents (id),
  storage_key text UNIQUE CHECK (storage_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  sha256 text CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  size integer CHECK (size BETWEEN 1 AND 52428800),
  frozen_at timestamptz(3),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT frozen_billing_pdfs_one CHECK ((billing_document_id IS NULL) <> (commercial_document_id IS NULL)),
  CONSTRAINT frozen_billing_pdfs_written CHECK (
    (storage_key IS NULL) = (sha256 IS NULL) AND (storage_key IS NULL) = (size IS NULL) AND (storage_key IS NULL) = (frozen_at IS NULL))
);
CREATE INDEX frozen_billing_pdfs_waiting ON frozen_billing_pdfs (created_at) WHERE storage_key IS NULL;
-- Every document issued until now was printed by Handlebars: each is frozen once.
INSERT INTO frozen_billing_pdfs (billing_document_id) SELECT d.id FROM billing_documents d ORDER BY d.id;
INSERT INTO frozen_billing_pdfs (commercial_document_id) SELECT d.id FROM commercial_documents d WHERE d.number IS NOT NULL ORDER BY d.id;

CALL app.secure('frozen_billing_pdfs');
-- Written and read by the worker alone, which prints the documents; the definer reads every key for the sweep of the files.
CREATE POLICY worker_all ON frozen_billing_pdfs TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, billing_document_id, commercial_document_id, storage_key, sha256, size) ON frozen_billing_pdfs TO legarec_worker;
CREATE POLICY definer_all ON frozen_billing_pdfs TO legarec_definer USING (true) WITH CHECK (true);
GRANT SELECT, INSERT (billing_document_id, commercial_document_id), UPDATE (storage_key, sha256, size, frozen_at) ON frozen_billing_pdfs TO legarec_definer;
-- The forgetter removes it with its invoice, 10 years after (20261126200000_accounting_retention).
CREATE POLICY forgetter_all ON frozen_billing_pdfs TO legarec_forgetter USING (true) WITH CHECK (true);
GRANT SELECT (billing_document_id), DELETE ON frozen_billing_pdfs TO legarec_forgetter;
-- And the purge reads the keys it holds, through app.referenced_files and app.copied_files.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- As in 20261126020000_templates, with the way the version is written: text for a template of Paramètres › Modèles, an
-- object of texts under `zones` (refused otherwise); Handlebars for a transactional e-mail.
CREATE OR REPLACE FUNCTION app.import_template(code text, wanted_source text, wanted_name text, ok boolean, found_checks jsonb, warned boolean, restored boolean) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  added uuid := app.uuid_v7();
  written text := CASE WHEN code LIKE 'email:%' THEN 'hbs' ELSE 'text' END;
BEGIN
  PERFORM app.template_editor();
  IF written = 'text' AND NOT app.text_template_source(wanted_source) THEN
    PERFORM app.refuse('22023');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('template:' || code, 0));
  IF EXISTS (SELECT 1 FROM public.template_versions v WHERE v.template_code = code AND v.state = 'WAITING') THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.template_versions v SET state = 'CANCELLED', updated_at = now() WHERE v.template_code = code AND v.state IN ('IMPORTED', 'RESTORED');
  INSERT INTO public.template_versions (id, template_code, source, file_name, accepted, checks, has_warnings, state, imported_by, on_behalf_of_id, format)
  VALUES (added, code, wanted_source, wanted_name, ok, found_checks, warned, CASE WHEN restored THEN 'RESTORED' ELSE 'IMPORTED' END::template_state, app.user_id(),
    app.on_behalf_of(), written);
  PERFORM app.log(CASE WHEN restored THEN 'TEMPLATE_RESTORED' ELSE 'TEMPLATE_IMPORTED' END, 'template_version', added, '{}');
END
$$;

-- As in 20261214100000_billing_template_versions, with the way it is written: a version of Handlebars is never printed
-- again, but from the PDF frozen once.
CREATE OR REPLACE FUNCTION app.kept_template(version uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object('code', v.template_code, 'source', v.source, 'format', v.format) FROM public.template_versions v WHERE v.id = version
$$;

-- The worker converting the versions of before, and it alone.
CREATE FUNCTION app.template_converter() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' OR app.setting('job') IS DISTINCT FROM 'template-conversion' THEN
    PERFORM app.refuse('42501');
  END IF;
END
$$;

-- The versions of Paramètres › Modèles still in Handlebars, oldest first: none once converted.
-- A template the firm added says its kind and its name (the worker reads no other row of custom_templates).
CREATE FUNCTION app.legacy_template_versions() RETURNS TABLE (id uuid, template_code text, source text, state text, custom_kind text, custom_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM app.template_converter();
  RETURN QUERY SELECT v.id, v.template_code, v.source, v.state::text, c.kind::text, c.name FROM public.template_versions v
    LEFT JOIN public.custom_templates c ON c.code = v.template_code
    WHERE v.format = 'hbs' AND v.conversion IS NULL AND v.template_code NOT LIKE 'email:%'
      AND v.state IN ('PUBLISHED', 'ARCHIVED', 'IMPORTED', 'RESTORED', 'WAITING')
    ORDER BY v.created_at LIMIT 200;
END
$$;

-- A version without condition nor loop, as text: its zones in place of its source, which is kept; its state unchanged.
CREATE FUNCTION app.convert_template_version(version uuid, zones text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM app.template_converter();
  IF NOT app.text_template_source(zones) THEN
    PERFORM app.refuse('22023');
  END IF;
  UPDATE public.template_versions v SET legacy_source = v.source, source = zones, format = 'text', conversion = 'CONVERTED', updated_at = now()
  WHERE v.id = version AND v.format = 'hbs' AND v.conversion IS NULL AND v.template_code NOT LIKE 'email:%';
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  PERFORM app.log('TEMPLATE_CONVERTED', 'template_version', version, '{}');
  RETURN true;
END
$$;

-- A version with a condition or a loop: archived if in service (the catalogue comes back), cancelled if waiting, left as it
-- is if already archived. True when it changed what the firm uses: the Director is told.
CREATE FUNCTION app.archive_template_version(version uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  old record;
BEGIN
  PERFORM app.template_converter();
  SELECT v.state, v.template_code INTO old FROM public.template_versions v
  WHERE v.id = version AND v.format = 'hbs' AND v.conversion IS NULL AND v.template_code NOT LIKE 'email:%' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('template:' || old.template_code, 0));
  UPDATE public.template_versions v SET
    state = CASE WHEN v.state = 'PUBLISHED' THEN 'ARCHIVED' WHEN v.state IN ('IMPORTED', 'RESTORED', 'WAITING') THEN 'CANCELLED' ELSE v.state END::template_state,
    conversion = CASE WHEN v.state = 'ARCHIVED' THEN 'LEFT' ELSE 'ARCHIVED' END,
    updated_at = now()
  WHERE v.id = version;
  PERFORM app.log('TEMPLATE_LEGACY_ARCHIVED', 'template_version', version, '{}');
  RETURN old.state::text <> 'ARCHIVED';
END
$$;

-- One notification to each active Director: the templates archived by the conversion are named by the notification.
CREATE FUNCTION app.tell_templates_archived() RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  archived integer;
BEGIN
  PERFORM app.template_converter();
  archived := (SELECT count(DISTINCT v.template_code) FROM public.template_versions v WHERE v.conversion = 'ARCHIVED');
  IF archived = 0 OR EXISTS (SELECT 1 FROM public.notifications n WHERE n.kind::text = 'TEMPLATES_ARCHIVED') THEN
    RETURN;
  END IF;
  INSERT INTO public.notifications (user_id, kind, actor_id, target_id, case_count)
  SELECT u.id, 'TEMPLATES_ARCHIVED'::text::public.notification_kind, u.id, u.id, archived FROM public.users u WHERE u.role = 'DIRECTOR' AND u.status = 'ACTIVE';
END
$$;

-- The templates the conversion archived, for the text of its notification: whoever reads the templates.
CREATE FUNCTION app.archived_template_codes() RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT DISTINCT v.template_code FROM public.template_versions v WHERE v.conversion = 'ARCHIVED' AND app.staff_role() IS NOT NULL ORDER BY 1
$$;

-- The documents of Facturation whose PDF is to freeze: those issued before 15/12/2026, and any pinned since to a version of
-- Handlebars (issued before its conversion), added on the way. The worker freezing them alone.
CREATE FUNCTION app.billing_to_freeze(wanted integer) RETURNS TABLE (id uuid, billing_document_id uuid, commercial_document_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' OR app.setting('job') IS DISTINCT FROM 'billing-freeze' OR wanted NOT BETWEEN 1 AND 100 THEN
    PERFORM app.refuse('42501');
  END IF;
  INSERT INTO public.frozen_billing_pdfs (billing_document_id)
  SELECT d.id FROM public.billing_documents d JOIN public.template_versions v ON v.id = d.template_version_id
  WHERE v.format = 'hbs' AND NOT EXISTS (SELECT 1 FROM public.frozen_billing_pdfs f WHERE f.billing_document_id = d.id)
  ON CONFLICT DO NOTHING;
  INSERT INTO public.frozen_billing_pdfs (commercial_document_id)
  SELECT d.id FROM public.commercial_documents d JOIN public.template_versions v ON v.id = d.template_version_id
  WHERE d.number IS NOT NULL AND v.format = 'hbs' AND NOT EXISTS (SELECT 1 FROM public.frozen_billing_pdfs f WHERE f.commercial_document_id = d.id)
  ON CONFLICT DO NOTHING;
  RETURN QUERY SELECT f.id, f.billing_document_id, f.commercial_document_id FROM public.frozen_billing_pdfs f
    WHERE f.storage_key IS NULL ORDER BY f.created_at, f.id LIMIT wanted;
END
$$;

-- The frozen PDF of one document, for any task of the worker that prints it (a reprint, an e-mail that joins it): its row,
-- added if the document is pinned to a version of Handlebars; nothing when it prints with React.
CREATE FUNCTION app.frozen_billing_pdf(billing uuid, commercial uuid) RETURNS TABLE (id uuid, storage_key text, sha256 text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' OR (billing IS NULL) = (commercial IS NULL) THEN
    PERFORM app.refuse('42501');
  END IF;
  IF billing IS NOT NULL THEN
    INSERT INTO public.frozen_billing_pdfs (billing_document_id)
    SELECT d.id FROM public.billing_documents d JOIN public.template_versions v ON v.id = d.template_version_id WHERE d.id = billing AND v.format = 'hbs'
    ON CONFLICT DO NOTHING;
  ELSE
    INSERT INTO public.frozen_billing_pdfs (commercial_document_id)
    SELECT d.id FROM public.commercial_documents d JOIN public.template_versions v ON v.id = d.template_version_id
    WHERE d.id = commercial AND d.number IS NOT NULL AND v.format = 'hbs'
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN QUERY SELECT f.id, f.storage_key, f.sha256 FROM public.frozen_billing_pdfs f
    WHERE f.billing_document_id IS NOT DISTINCT FROM billing AND f.commercial_document_id IS NOT DISTINCT FROM commercial;
END
$$;

-- Written once: a second writer finds the first PDF, and reads it (its own file goes with the sweep of the night).
CREATE FUNCTION app.freeze_billing_pdf(frozen uuid, key text, digest text, bytes integer) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  kept text;
  document uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.frozen_billing_pdfs f SET storage_key = key, sha256 = digest, size = bytes, frozen_at = now()
  WHERE f.id = frozen AND f.storage_key IS NULL
  RETURNING coalesce(f.billing_document_id, f.commercial_document_id) INTO document;
  IF document IS NOT NULL THEN
    PERFORM app.log('BILLING_PDF_FROZEN', 'billing_document', document, '{}');
  END IF;
  SELECT f.storage_key INTO kept FROM public.frozen_billing_pdfs f WHERE f.id = frozen;
  RETURN kept;
END
$$;

-- As in 20261214100000_billing_template_versions, read also by the worker freezing the PDF of a document of before.
CREATE OR REPLACE FUNCTION app.billing_print(target uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  found jsonb;
BEGIN
  IF NOT ((app.actor_kind() = 'STAFF' AND app.acts_as_director('ADMINISTRATIVE')) OR app.actor_kind() = 'CREDITOR'
      OR (app.actor_kind() = 'SYSTEM' AND app.setting('job') = 'billing-freeze')) THEN
    PERFORM app.refuse('42501');
  END IF;
  -- Another creditor's document, or none: the same answer.
  IF app.actor_kind() = 'CREDITOR' AND NOT app.partner_document(target) THEN
    PERFORM app.refuse('LG404');
  END IF;
  SELECT jsonb_build_object('id', d.id, 'kind', d.kind, 'number', d.number, 'issuedOn', d.issued_on, 'dueOn', d.due_on, 'net', d.net_cents, 'vat', d.vat_cents,
      'gross', d.gross_cents, 'reason', d.reason, 'scope', d.scope, 'followUp', d.follow_up, 'snapshot', d.snapshot,
      'client', jsonb_build_object('name', c.name, 'legalName', coalesce(nullif(c.legal_name, ''), c.name), 'address', c.address,
        'postalCode', c.postal_code, 'city', c.city, 'siren', c.siren, 'vatNumber', c.vat_number),
      'corrected', (SELECT jsonb_build_object('number', i.number, 'issuedOn', i.issued_on) FROM public.billing_documents i WHERE i.id = d.corrected_id),
      'settledOn', CASE WHEN d.kind = 'INVOICE' THEN app.invoice_settled_on(d.id) END,
      'settledBy', (SELECT s.method FROM public.invoice_settlements s WHERE s.invoice_id = d.id),
      'coversUntil', (SELECT b.covers_until FROM public.remittances r JOIN public.remittance_batches b ON b.id = r.batch_id WHERE r.invoice_id = d.id LIMIT 1),
      'lines', (SELECT coalesce(jsonb_agg(jsonb_build_object('label', l.label, 'net', l.net_cents, 'vat', l.vat_cents, 'gross', l.gross_cents) ORDER BY l.id), '[]')
        FROM public.billing_lines l WHERE l.document_id = d.id),
      'template', app.kept_template(d.template_version_id))
  INTO found
  FROM public.billing_documents d JOIN public.creditors c ON c.id = d.creditor_id
  WHERE d.id = target;
  IF found IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  RETURN found;
END
$$;

CREATE OR REPLACE FUNCTION app.commercial_print(target uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT ((app.actor_kind() = 'STAFF' AND app.acts_as_director('ADMINISTRATIVE')) OR (app.actor_kind() = 'SYSTEM' AND app.setting('job') = 'billing-freeze')) THEN
    RETURN NULL;
  END IF;
  RETURN (
    SELECT jsonb_build_object('id', d.id, 'kind', d.kind, 'templateId', d.template_id, 'number', d.number, 'issuedOn', d.issued_on,
        'validUntil', d.valid_until, 'net', d.net_cents, 'vat', d.vat_cents, 'gross', d.gross_cents, 'snapshot', d.snapshot, 'terms', d.terms,
        'decision', d.decision, 'decidedOn', d.decided_on, 'creditorId', d.creditor_id,
        'lines', CASE WHEN d.kind = 'QUOTE' THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('label', l.label, 'net', l.net_cents, 'vat', l.vat_cents,
          'gross', l.net_cents + l.vat_cents) ORDER BY l.line_no), '[]') FROM app.invoice_lines(d.lines) l) ELSE '[]' END,
        'template', app.kept_template(d.template_version_id))
    FROM public.commercial_documents d WHERE d.id = target AND d.number IS NOT NULL);
END
$$;

-- As in 20261209120000_firm_signature, with the frozen PDFs of Facturation.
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
  RETURN QUERY SELECT f.storage_key FROM public.frozen_billing_pdfs f WHERE f.storage_key = ANY (keys);
END
$$;

-- As in 20261213050000_copied_files, with the frozen PDFs of Facturation: copied into the bucket as the documents are.
CREATE OR REPLACE FUNCTION app.copied_files(keys text[]) RETURNS SETOF text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  -- The purge alone, as for the sweep; and never a question larger than a batch.
  IF current_setting('role') <> 'legarec_retention' OR keys IS NULL OR cardinality(keys) > 1000 THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT d.storage_key FROM public.documents d WHERE d.storage_key = ANY (keys);
  RETURN QUERY SELECT a.storage_key FROM public.creditor_agreements a WHERE a.storage_key = ANY (keys);
  RETURN QUERY SELECT f.storage_key FROM public.frozen_billing_pdfs f WHERE f.storage_key = ANY (keys);
END
$$;

REVOKE ALL ON FUNCTION app.template_converter(), app.legacy_template_versions(), app.convert_template_version(uuid, text), app.archive_template_version(uuid),
  app.tell_templates_archived(), app.archived_template_codes(), app.billing_to_freeze(integer), app.frozen_billing_pdf(uuid, uuid),
  app.freeze_billing_pdf(uuid, text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.legacy_template_versions(), app.convert_template_version(uuid, text), app.archive_template_version(uuid),
  app.tell_templates_archived(), app.billing_to_freeze(integer), app.frozen_billing_pdf(uuid, uuid), app.freeze_billing_pdf(uuid, text, text, integer),
  app.billing_print(uuid), app.commercial_print(uuid) TO legarec_worker;
GRANT EXECUTE ON FUNCTION app.archived_template_codes() TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- As in 20261206130000_manual_invoices, with the frozen PDF of an invoice and of its credit notes.
GRANT CREATE ON SCHEMA app TO legarec_forgetter;
SET LOCAL ROLE legarec_forgetter;
CREATE OR REPLACE FUNCTION app.forget_invoices(targets uuid[]) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  family uuid[];
BEGIN
  SELECT targets || coalesce(array_agg(c.id), '{}') INTO family FROM public.billing_documents c WHERE c.corrected_id = ANY (targets);
  DELETE FROM public.credit_note_drafts f WHERE f.invoice_id = ANY (targets);
  DELETE FROM public.credit_note_refunds f WHERE f.credit_note_id = ANY (family);
  DELETE FROM public.invoice_settlements s WHERE s.invoice_id = ANY (targets);
  DELETE FROM public.billing_pdfs p WHERE p.document_id = ANY (family);
  -- Its file goes with the sweep of the night, held by no row any more.
  DELETE FROM public.frozen_billing_pdfs z WHERE z.billing_document_id = ANY (family);
  -- The lines of a credit note cite those of its invoice: gone in the same statement.
  DELETE FROM public.billing_lines l WHERE l.document_id = ANY (family);
  DELETE FROM public.billing_documents d WHERE d.id = ANY (family);
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_forgetter;
