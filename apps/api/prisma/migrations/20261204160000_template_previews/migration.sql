-- « Télécharger l'aperçu (PDF) » of a template (Paramètres › Modèles): the API asks, the worker writes the PDF with Chromium,
-- from the version in service and an example of the preview (TEMPLATE_SAMPLES): nothing of a real case. One row per request,
-- read by whoever asked alone; asking again removes their former ones, so that at most one is kept for each colleague.

CREATE TABLE template_previews (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  requested_by uuid NOT NULL REFERENCES users (id),
  template_code text NOT NULL CHECK (char_length(template_code) BETWEEN 1 AND 80),
  sample integer NOT NULL CHECK (sample BETWEEN 0 AND 20),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'READY', 'FAILED')),
  failure text CHECK (failure IN ('FIRM_INCOMPLETE', 'UNREADABLE_MESSAGE', 'NOT_AVAILABLE')),
  pdf bytea CHECK (octet_length(pdf) <= 10485760),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT template_previews_state CHECK (
    CASE status
      WHEN 'PENDING' THEN pdf IS NULL AND failure IS NULL
      WHEN 'READY' THEN pdf IS NOT NULL AND failure IS NULL
      ELSE pdf IS NULL AND failure IS NOT NULL
    END)
);
CREATE INDEX template_previews_requested_by ON template_previews (requested_by);

CALL app.secure('template_previews');
-- The colleague who asks: their own rows only, asked as pending; read once written; removed when asking again.
CREATE POLICY staff_own ON template_previews TO legarec_staff
  USING (requested_by = (SELECT app.user_id()))
  WITH CHECK (requested_by = (SELECT app.user_id()) AND status = 'PENDING' AND pdf IS NULL AND failure IS NULL);
GRANT SELECT (id, requested_by, template_code, sample, status, failure, pdf, created_at), INSERT (requested_by, template_code, sample), DELETE
  ON template_previews TO legarec_staff;
-- The worker writes the PDF, or why there is none.
CREATE POLICY worker_all ON template_previews TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, requested_by, template_code, sample, status), UPDATE (status, failure, pdf) ON template_previews TO legarec_worker;
