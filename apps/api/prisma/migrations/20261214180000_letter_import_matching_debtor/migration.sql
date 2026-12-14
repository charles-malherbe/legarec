-- Each letter imported from MySendingBox joins its debtor on its own wherever it can be told apart (request of the user,
-- 14/12/2026: « Associer chaque importation MySendingBox à un debiteur automatiquement »). Before, a letter waited for a
-- person as soon as the postal code differed or the debtor had several cases. Now, among the cases its author reads:
-- 1 the name (or the company) and the postal code, as before;
-- 2 else the name and the city, or the name alone for a company (it moved: the postal code of the case is the old one);
-- 3 else, no name answering, the street and the postal code (« Service comptable » at the address of the debtor).
-- Only the first way that finds a case counts. Several cases of one debtor: the one open on the day the letter left, else
-- the one still open, else the latest. Several debtors: the one alone at the same street, else a person chooses. Still
-- never on a case its author does not act on. A letter to someone Legarec has no case for keeps waiting, tried again by
-- each import.
GRANT SELECT (recipient_city) ON letter_imports TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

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
  letter_street text;
  letter_postal text;
  letter_city text;
  debtors_found integer;
  best uuid;
BEGIN
  IF NOT coalesce(app.actor_kind() = 'STAFF' AND (app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER') OR app.reads_as_delegate(NULL)), false) THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT i.id, i.provider_ref, i.sent_at, i.postage, i.tracking_number, i.delivered_at, i.recipient_name, i.recipient_company, i.recipient_line,
    i.recipient_postal_code, i.recipient_city, i.simulated, i.status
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
    letter_street := app.street_key(letter.recipient_line);
    letter_postal := nullif(replace(letter.recipient_postal_code, ' ', ''), '');
    letter_city := nullif(regexp_replace(lower(unaccent(coalesce(letter.recipient_city, ''))), '[^a-z]', '', 'g'), '');
    plain_keys := array_remove(ARRAY[app.plain_name(regexp_replace(letter.recipient_name, civility, '', 'i')),
      app.plain_name(regexp_replace(letter.recipient_company, civility, '', 'i'))], NULL);
    word_keys := array_remove(ARRAY[app.name_words(letter.recipient_name), app.name_words(letter.recipient_company)], NULL);
    IF cardinality(plain_keys) = 0 AND cardinality(word_keys) = 0 AND (letter_street IS NULL OR letter_postal IS NULL) THEN
      RETURN NULL;
    END IF;
    -- Each case the author reads gets the first way it answers the address: 1 the name and the postal code, 2 the name and
    -- the city (or any city for a company: it moved), 3 the street and the postal code without the name. Only the first way
    -- any case answers is used: a name found elsewhere never lets a mere street decide.
    WITH found AS (
      SELECT c.id, c.debtor_id, k.street AS on_street, c.opened_on, c.closed_on IS NULL AS still_open,
        c.opened_on <= (letter.sent_at AT TIME ZONE 'Europe/Paris')::date
          AND (c.closed_on IS NULL OR c.closed_on >= (letter.sent_at AT TIME ZONE 'Europe/Paris')::date) AS open_then,
        CASE
          WHEN k.named AND k.postal THEN 1
          WHEN k.named AND (d.kind = 'COMPANY' OR (letter_city IS NOT NULL
            AND regexp_replace(lower(unaccent(coalesce(c.debtor_city, ''))), '[^a-z]', '', 'g') = letter_city)) THEN 2
          WHEN NOT k.named AND k.street AND k.postal THEN 3
        END AS way
      FROM public.cases c JOIN public.debtors d ON d.id = c.debtor_id,
        LATERAL (SELECT
          coalesce(app.plain_name(regexp_replace(coalesce(c.deposited_name, d.name), civility, '', 'i')) = ANY (plain_keys)
            OR app.name_words(coalesce(c.deposited_name, d.name)) = ANY (word_keys), false) AS named,
          coalesce(letter_postal IS NOT NULL AND replace(c.debtor_postal_code, ' ', '') = letter_postal, false) AS postal,
          coalesce(letter_street IS NOT NULL AND app.street_key(c.debtor_address) = letter_street, false) AS street) k
      WHERE c.anonymized_at IS NULL AND app.can_read_case(c.officer_id)
    ), first_way AS (
      SELECT f.* FROM found f WHERE f.way = (SELECT min(g.way) FROM found g)
    )
    SELECT count(*), count(DISTINCT w.debtor_id), count(*) FILTER (WHERE w.on_street), min(w.id::text) FILTER (WHERE w.on_street)::uuid,
      (array_agg(w.id ORDER BY w.open_then DESC, w.still_open DESC, w.opened_on DESC, w.id DESC))[1]
    INTO candidates, debtors_found, same_street, on_street, best
    FROM first_way w;
    IF candidates = 0 THEN
      RETURN NULL;
    END IF;
    -- One debtor: their case open on the day the letter left, else the one still open, else the latest.
    IF debtors_found = 1 THEN
      chosen := best;
    ELSIF same_street = 1 THEN
      chosen := on_street;
    ELSE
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
