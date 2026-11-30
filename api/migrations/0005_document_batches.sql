-- +goose Up
-- Document intake: a draft batch of files of any kind (spreadsheets, Word, plain text, CSV,
-- photos of paper journals). Files are read into draft rows; nothing reaches animal_events
-- until a person checks the rows and applies them through the same checks as manual entry.
CREATE TABLE doc_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX doc_batches_created_idx ON doc_batches(created_at DESC);

CREATE TABLE doc_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES doc_batches(id) ON DELETE CASCADE,
  name text NOT NULL,
  kind text NOT NULL CHECK(kind IN ('table','text','image')),
  mime text NOT NULL,
  size_bytes integer NOT NULL,
  sha256 text NOT NULL,
  data bytea NOT NULL,
  note text,
  uploaded_by uuid NOT NULL REFERENCES users(id),
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(batch_id, sha256)
);
CREATE INDEX doc_files_batch_idx ON doc_files(batch_id, uploaded_at);

CREATE TABLE doc_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES doc_batches(id) ON DELETE CASCADE,
  file_id uuid NOT NULL REFERENCES doc_files(id) ON DELETE CASCADE,
  seq integer NOT NULL,
  ref text NOT NULL,
  -- where the record came from, kept on the event as source_sheet / source_row
  source_label text NOT NULL DEFAULT '',
  line integer NOT NULL DEFAULT 0,
  quote text NOT NULL DEFAULT '',
  event_type text,
  animal_ref text NOT NULL DEFAULT '',
  animal_id uuid REFERENCES animals(id),
  event_date date,
  fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL CHECK(status IN ('ready','check','skipped','applied')),
  problem text,
  event_id uuid REFERENCES animal_events(id),
  applied_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX doc_rows_batch_idx ON doc_rows(batch_id, file_id, seq);

-- +goose Down
DROP TABLE IF EXISTS doc_rows;
DROP TABLE IF EXISTS doc_files;
DROP TABLE IF EXISTS doc_batches;
