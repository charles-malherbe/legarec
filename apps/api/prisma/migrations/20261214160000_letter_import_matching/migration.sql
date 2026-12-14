-- The letters imported from MySendingBox join their case on their own more often (request of the user, 14/12/2026: « Pour
-- import suivi des courriers : rattacher automatiquement les courriers aux débiteurs »). The rule of question 452 stays (one
-- case alone that the author of the import reads, of the same postal code and the same name, on a case they act on), and
-- goes further where it stays safe:
-- - the company of the address counts as well as its name: MySendingBox keeps both (« M. Jean Martin », « Bâtiplus SAS »),
--   and the import kept only the first;
-- - the words of a name in any order (« DURAND Paul » is « Paul Durand »), and « Ets » or « Établissements » left out as
--   the legal forms already were;
-- - two cases or more of that name and postal code: the one alone whose street is also the same;
-- - each import tries again the letters still waiting, read by an earlier one (the case may have come since).
-- A SIREN or a SIRET is never on a letter of MySendingBox: nothing to compare there.

-- ---------------------------------------------------------------- The company of the address

ALTER TABLE letter_imports
  ADD COLUMN recipient_company text CHECK (char_length(recipient_company) BETWEEN 1 AND 45 AND recipient_company !~ '[[:cntrl:]]');
GRANT SELECT (recipient_company), INSERT (recipient_company) ON letter_imports TO legarec_staff;
GRANT SELECT (recipient_line, recipient_company) ON letter_imports TO legarec_definer;

-- Letters still waiting from an earlier import, matched by this one.
ALTER TABLE letter_import_runs ADD COLUMN earlier_count integer NOT NULL DEFAULT 0 CHECK (earlier_count >= 0);
GRANT SELECT (earlier_count), UPDATE (earlier_count) ON letter_import_runs TO legarec_staff;

-- ---------------------------------------------------------------- Matching

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- The words of a name, sorted and put together, without its civility, accents, punctuation, legal form, « Ets » nor
-- « Établissements »: « M. DURAND Paul » and « Paul Durand » give the same. Null without any word.
CREATE FUNCTION app.name_words(name text) RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT nullif(string_agg(word, '' ORDER BY word), '')
  FROM regexp_split_to_table(
    regexp_replace(
      replace(replace(lower(unaccent(regexp_replace(name, '^\s*(monsieur|madame|mademoiselle|mme|mlle|mr|m)\.?\s+', '', 'i'))), '.', ''), '&', ' et '),
      '\m(sasu?|sarl|eurl|sa|snc|scs|sca|sci|scop|selarl|selas|ei|eirl|gie|ste|societe|ets|etablissements?)\M', ' ', 'g'),
    '[^a-z0-9]+') AS word
  WHERE word <> ''
$$;

-- A street as it is compared: « 12, rue des Artisans » is « 12 RUE DES ARTISANS ». Null without a letter or a digit.
CREATE FUNCTION app.street_key(street text) RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT nullif(regexp_replace(lower(unaccent(street)), '[^a-z0-9]', '', 'g'), '')
$$;
-- Called by app.match_letter_import only.
REVOKE ALL ON FUNCTION app.name_words(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.street_key(text) FROM PUBLIC;

-- As before (migration 20261213060000_letter_imports), with the import finding more of the cases (14/12/2026): among the
-- cases its author reads, those of the same postal code whose debtor has the name or the company of the address, compared
-- as before (`app.plain_name`, after the civility) or word by word in any order (`app.name_words`); one alone, or one alone
-- of them at the same street. Still on a case its author acts on, else the letter waits for a person.
CREATE OR REPLACE FUNCTION app.match_letter_import(target uuid, wanted uuid) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  letter record;
  chosen uuid;
  creditor_of uuid;
  officer uuid;
  candidates integer;
  same_street integer;
  on_street uuid;
  added uuid;
  by_import constant boolean := wanted IS NULL;
  civility constant text := '^\s*(monsieur|madame|mademoiselle|mme|mlle|mr|m)\.?\s+';
  plain_keys text[];
  word_keys text[];
BEGIN
  IF NOT coalesce(app.actor_kind() = 'STAFF' AND (app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER') OR app.reads_as_delegate(NULL)), false) THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT i.id, i.provider_ref, i.sent_at, i.postage, i.tracking_number, i.delivered_at, i.recipient_name, i.recipient_company, i.recipient_line,
    i.recipient_postal_code, i.simulated, i.status
  INTO letter FROM public.letter_imports i WHERE i.id = target FOR UPDATE;
  IF letter.id IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF letter.status <> 'PENDING' THEN
    IF by_import THEN
      RETURN NULL;
    END IF;
    PERFORM app.refuse('LG409');
  END IF;
  IF by_import THEN
    IF (letter.recipient_name IS NULL AND letter.recipient_company IS NULL) OR letter.recipient_postal_code IS NULL THEN
      RETURN NULL;
    END IF;
    plain_keys := array_remove(ARRAY[app.plain_name(regexp_replace(letter.recipient_name, civility, '', 'i')),
      app.plain_name(regexp_replace(letter.recipient_company, civility, '', 'i'))], NULL);
    word_keys := array_remove(ARRAY[app.name_words(letter.recipient_name), app.name_words(letter.recipient_company)], NULL);
    SELECT count(*), min(c.id::text)::uuid,
      count(*) FILTER (WHERE app.street_key(c.debtor_address) = app.street_key(letter.recipient_line)),
      min(c.id::text) FILTER (WHERE app.street_key(c.debtor_address) = app.street_key(letter.recipient_line))::uuid
    INTO candidates, chosen, same_street, on_street
    FROM public.cases c JOIN public.debtors d ON d.id = c.debtor_id
    WHERE c.anonymized_at IS NULL AND app.can_read_case(c.officer_id)
      AND replace(c.debtor_postal_code, ' ', '') = replace(letter.recipient_postal_code, ' ', '')
      AND (app.plain_name(regexp_replace(coalesce(c.deposited_name, d.name), civility, '', 'i')) = ANY (plain_keys)
        OR app.name_words(coalesce(c.deposited_name, d.name)) = ANY (word_keys));
    IF candidates > 1 AND same_street = 1 THEN
      chosen := on_street;
    ELSIF candidates <> 1 THEN
      RETURN NULL;
    END IF;
  ELSE
    chosen := wanted;
  END IF;
  SELECT c.creditor_id, c.officer_id INTO creditor_of, officer FROM public.cases c WHERE c.id = chosen AND app.can_read_case(c.officer_id);
  IF creditor_of IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF NOT app.can_act_on_case(officer) OR NOT app.case_writable(chosen) THEN
    IF by_import THEN
      RETURN NULL;
    END IF;
    IF NOT app.can_act_on_case(officer) THEN
      PERFORM app.refuse('42501');
    END IF;
    PERFORM app.refuse('LG409');
  END IF;
  -- What MySendingBox already said, as the worker would have written it: delivered, so posted; a number for a registered
  -- letter only. Nothing for a letter made up by the simulation.
  INSERT INTO public.sendings (case_id, creditor_id, channel, template, status, simulated, provider_ref, tracking_number, sent_at, created_at,
    confirmed_at, delivered_at)
  VALUES (chosen, creditor_of, letter.postage, 'IMPORTED', 'SENT', letter.simulated, letter.provider_ref,
    CASE WHEN NOT letter.simulated AND letter.postage = 'REGISTERED_LETTER' THEN letter.tracking_number END, letter.sent_at, letter.sent_at,
    CASE WHEN NOT letter.simulated AND letter.delivered_at IS NOT NULL THEN letter.sent_at END,
    CASE WHEN NOT letter.simulated THEN letter.delivered_at END)
  RETURNING id INTO added;
  UPDATE public.letter_imports SET status = 'MATCHED', case_id = chosen, creditor_id = creditor_of, sending_id = added, automatic = by_import,
    matched_by = app.user_id(), matched_at = now()
  WHERE id = target;
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_id, actor_label, on_behalf_of_id)
  VALUES (chosen, creditor_of, 'LETTER_IMPORTED', 'Courrier importé de MySendingBox',
    CASE letter.postage WHEN 'REGISTERED_LETTER' THEN 'Courrier recommandé' ELSE 'Courrier simple' END
      || ' · envoyé le ' || to_char(letter.sent_at AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY')
      || CASE WHEN by_import THEN ' · rattaché automatiquement' ELSE '' END,
    'info', app.actor_kind(), app.actor_id(), app.actor_label(), app.on_behalf_of());
  -- Its file and its proofs: asked of MySendingBox by the worker, never for a letter made up.
  IF NOT letter.simulated THEN
    PERFORM app.enqueue('maintenance', 'imported-letter', jsonb_build_object('sending', added), NULL, NULL);
  END IF;
  RETURN chosen;
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
