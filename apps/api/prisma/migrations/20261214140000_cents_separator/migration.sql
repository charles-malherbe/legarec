-- « Séparateur des centimes » (request of the user, 14/12/2026), chosen in Paramètres du cabinet › Cabinet: the point of
-- the decision of 13/12/2026 by default (« 13 547.25 € »), or the comma (« 13 547,25 € »). Read before anyone is known, by
-- the API for each request and by the worker for each task, so that the screens of the three portals, the PDF, the
-- e-mails, the SMS and the letters write the amounts alike: 'point' or 'comma', nothing else of the settings.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.cents_separator() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM public.settings s WHERE s.key = 'firm.cabinet.cents' AND s.value = to_jsonb(U&'Virgule (13\202F547,25\00A0€)'::text)
  ) THEN 'comma' ELSE 'point' END
$$;
REVOKE ALL ON FUNCTION app.cents_separator() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.cents_separator() TO legarec_public, legarec_worker;

-- The label of a line typed by hand writes its unit price with the separator chosen, when the invoice is issued; the lines
-- of the invoices already issued are kept as they are.
-- Lines as typed: [{ "label": …, "quantity": …, "unit_cents": … }]; each one a line of the invoice, its label with the
-- quantity when it is not 1. The VAT, 20 %, is rounded on the total (as the screen shows it) and spread on the lines, the
-- last one taking what rounding leaves. Refused (22023) when something is off; the total before tax must be above 0.
CREATE OR REPLACE FUNCTION app.invoice_lines(lines jsonb) RETURNS TABLE (line_no integer, label text, net_cents bigint, vat_cents bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  typed jsonb;
  total bigint;
  last_one integer;
  -- The character before the cents of the unit price, as every amount is written.
  mark text := CASE app.cents_separator() WHEN 'comma' THEN ',' ELSE '.' END;
BEGIN
  IF jsonb_typeof(lines) IS DISTINCT FROM 'array' OR jsonb_array_length(lines) NOT BETWEEN 1 AND 100
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(lines) e WHERE jsonb_typeof(e) <> 'object' OR jsonb_typeof(e -> 'label') IS DISTINCT FROM 'string'
      OR jsonb_typeof(e -> 'quantity') IS DISTINCT FROM 'number' OR jsonb_typeof(e -> 'unit_cents') IS DISTINCT FROM 'number'
      OR length(btrim(e ->> 'label')) NOT BETWEEN 1 AND 200 OR (e ->> 'quantity')::numeric NOT BETWEEN 0 AND 1000000
      OR (e ->> 'unit_cents')::numeric NOT BETWEEN -100000000000 AND 100000000000 OR (e ->> 'unit_cents')::numeric <> trunc((e ->> 'unit_cents')::numeric)) THEN
    PERFORM app.refuse('22023');
  END IF;
  typed := (
    SELECT jsonb_agg(jsonb_build_object('line_no', x.ordinality, 'label', btrim(x.value ->> 'label') || CASE WHEN (x.value ->> 'quantity')::numeric = 1 THEN ''
        ELSE ' (' || replace(rtrim(rtrim(to_char((x.value ->> 'quantity')::numeric, 'FM9999990.000'), '0'), '.'), '.', ',') || ' × '
          || replace(to_char((x.value ->> 'unit_cents')::numeric / 100, 'FM999999999990.00'), '.', mark) || ' €)' END,
      'net', round((x.value ->> 'quantity')::numeric * (x.value ->> 'unit_cents')::numeric)::bigint))
    FROM jsonb_array_elements(lines) WITH ORDINALITY x);
  total := (SELECT sum(t.net) FROM jsonb_to_recordset(typed) AS t (net bigint));
  last_one := jsonb_array_length(typed);
  IF total <= 0 OR EXISTS (SELECT 1 FROM jsonb_to_recordset(typed) AS t (label text) WHERE length(t.label) > 200) THEN
    PERFORM app.refuse('22023');
  END IF;
  RETURN QUERY
  SELECT t.line_no, t.label, t.net,
    CASE WHEN t.line_no = last_one
      THEN round(total * 0.2)::bigint - coalesce((SELECT sum(round(u.net * 0.2)) FROM jsonb_to_recordset(typed) AS u (line_no integer, net bigint) WHERE u.line_no < t.line_no), 0)::bigint
      ELSE round(t.net * 0.2)::bigint END
  FROM jsonb_to_recordset(typed) AS t (line_no integer, label text, net bigint) ORDER BY t.line_no;
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
