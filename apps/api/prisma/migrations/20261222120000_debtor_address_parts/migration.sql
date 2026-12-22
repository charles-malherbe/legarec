-- An imported address was kept whole in the street (request of the user, 22/12/2026): the street, the postal code and the
-- city are now separated when a case opens, whatever opens it (import, deposit accepted), and for the cases already there.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- « 12 rue Haute, 69003 Lyon », « 12 RUE HAUTE 69003 LYON CEDEX 03 », « 12 rue Haute, Lyon 69003 ». Nothing (NULL
-- everywhere) when the postal code or the city is not sure: the address then stays whole, as it was typed.
CREATE FUNCTION app.address_parts(address text, OUT street text, OUT postal_code text, OUT city text)
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  line text;
  found text[];
BEGIN
  line := btrim(regexp_replace(regexp_replace(coalesce(address, ''), '[\r\n]+', ', ', 'g'), '\s+', ' ', 'g'), ' ,;-');
  line := regexp_replace(line, '\s*[,;(]\s*france\s*\)?$', '', 'i');
  line := regexp_replace(line, '\mfr?-\s?(?=\d{5}\M)', '', 'i');
  -- The last five digits followed by a name: « BP 12345 69003 Lyon » is in 69003.
  found := regexp_match(line, '^(.*[^\s,;-])[\s,;-]+(\d{5})[\s,;-]+([^\s\d,;-][^,;]*)$');
  IF found IS NULL THEN
    found := regexp_match(line, '^(.*[^\s,;-])\s*[,;]\s*([^\s\d,;][^\d,;]*[^\s\d,;-])[\s-]+(\d{5})$');
    IF found IS NULL THEN
      RETURN;
    END IF;
    found := ARRAY[found[1], found[3], found[2]];
  END IF;
  street := found[1];
  postal_code := found[2];
  city := btrim(found[3]);
  -- « LYON FRANCE », never « FORT DE FRANCE » nor « ROISSY EN FRANCE ».
  IF city ~* '\sfrance$' AND city !~* '[\s-](de|en)\sfrance$' THEN
    city := btrim(regexp_replace(city, '\s+france$', '', 'i'), ' -');
  END IF;
END
$$;

-- Only when neither the postal code nor the city was given: what a colleague typed in its own field is never touched.
CREATE FUNCTION app.separate_address() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  parts record;
BEGIN
  SELECT * INTO parts FROM app.address_parts(NEW.debtor_address);
  IF parts.postal_code IS NOT NULL THEN
    NEW.debtor_address := parts.street;
    NEW.debtor_postal_code := parts.postal_code;
    NEW.debtor_city := parts.city;
  END IF;
  RETURN NEW;
END
$$;
REVOKE EXECUTE ON FUNCTION app.address_parts(text), app.separate_address() FROM PUBLIC;
-- The owner of the tables sets the trigger and separates the addresses below.
GRANT EXECUTE ON FUNCTION app.address_parts(text), app.separate_address() TO legarec_owner;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
CREATE TRIGGER cases_separate_address BEFORE INSERT ON cases FOR EACH ROW
  WHEN (NEW.debtor_address IS NOT NULL AND coalesce(NEW.debtor_postal_code, '') = '' AND coalesce(NEW.debtor_city, '') = '')
  EXECUTE FUNCTION app.separate_address();

-- The cases already imported. The address itself does not change: an address « à vérifier » stays so, hence the trigger off.
ALTER TABLE cases NO FORCE ROW LEVEL SECURITY;
ALTER TABLE cases DISABLE TRIGGER cases_address_changed;
UPDATE cases c SET debtor_address = p.street, debtor_postal_code = p.postal_code, debtor_city = p.city
FROM (SELECT k.id, a.* FROM cases k, app.address_parts(k.debtor_address) a
      WHERE k.debtor_address IS NOT NULL AND coalesce(k.debtor_postal_code, '') = '' AND coalesce(k.debtor_city, '') = '') p
WHERE p.id = c.id AND p.postal_code IS NOT NULL;
ALTER TABLE cases ENABLE TRIGGER cases_address_changed;
ALTER TABLE cases FORCE ROW LEVEL SECURITY;
