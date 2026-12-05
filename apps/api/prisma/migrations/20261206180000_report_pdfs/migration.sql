-- Question 272 : « Générer le PDF » de la page Rapports. Les mêmes chiffres que l'export Excel de la période et du créancier
-- choisis, lus avec les droits de qui le demande (Directeur, Responsable, Gestionnaire : ses dossiers) ; le worker écrit le
-- PDF avec Chromium, lu une fois par qui l'a demandé, puis effacé ; demander de nouveau efface sa demande précédente.

CREATE TABLE report_pdfs (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  requested_by uuid NOT NULL REFERENCES users (id),
  -- NULL: every creditor the person reads.
  creditor_id uuid REFERENCES creditors (id),
  period text NOT NULL CHECK (period IN ('month', 'quarter', 'year')),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'READY', 'FAILED')),
  failure text CHECK (failure IN ('NOT_AVAILABLE')),
  pdf bytea CHECK (octet_length(pdf) <= 10485760),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT report_pdfs_state CHECK (
    CASE status
      WHEN 'PENDING' THEN pdf IS NULL AND failure IS NULL
      WHEN 'READY' THEN pdf IS NOT NULL AND failure IS NULL
      ELSE pdf IS NULL AND failure IS NOT NULL
    END)
);
CREATE INDEX report_pdfs_requested_by ON report_pdfs (requested_by);
CREATE INDEX report_pdfs_creditor ON report_pdfs (creditor_id);

CALL app.secure('report_pdfs');
-- Whoever reads the reports (never the Developer): their own rows only.
CREATE POLICY staff_own ON report_pdfs TO legarec_staff
  USING (requested_by = (SELECT app.user_id()))
  WITH CHECK (requested_by = (SELECT app.user_id()) AND app.staff_role()::text IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
    AND status = 'PENDING' AND pdf IS NULL AND failure IS NULL);
GRANT SELECT (id, requested_by, creditor_id, period, status, failure, pdf, created_at), INSERT (requested_by, creditor_id, period), DELETE ON report_pdfs TO legarec_staff;
-- The worker writes the PDF, or why there is none.
CREATE POLICY worker_all ON report_pdfs TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, requested_by, creditor_id, period, status), UPDATE (status, failure, pdf) ON report_pdfs TO legarec_worker;
