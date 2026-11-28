-- +goose Up
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  login text NOT NULL UNIQUE,
  full_name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('zootech','vet','operator','manager','admin')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Dictionaries. *_aliases map spellings found in the source Excel to canonical rows.
CREATE TABLE breeds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE
);
CREATE TABLE breed_aliases (
  alias text PRIMARY KEY,
  breed_id uuid NOT NULL REFERENCES breeds(id) ON DELETE CASCADE
);
CREATE TABLE groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  kind text NOT NULL,
  sort integer NOT NULL DEFAULT 0
);
CREATE TABLE group_aliases (
  alias text PRIMARY KEY,
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE
);
CREATE TABLE bulls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  breed_id uuid REFERENCES breeds(id),
  supplier text,
  country text
);
CREATE TABLE bull_aliases (
  alias text PRIMARY KEY,
  bull_id uuid NOT NULL REFERENCES bulls(id) ON DELETE CASCADE
);
CREATE TABLE diagnoses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  category text NOT NULL DEFAULT 'прочее'
);
CREATE TABLE diagnosis_aliases (
  alias text PRIMARY KEY,
  diagnosis_id uuid NOT NULL REFERENCES diagnoses(id) ON DELETE CASCADE
);
CREATE TABLE drugs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  default_course_days integer NOT NULL DEFAULT 0 CHECK(default_course_days >= 0),
  default_milk_withdrawal_days integer NOT NULL DEFAULT 0 CHECK(default_milk_withdrawal_days >= 0),
  default_route text,
  default_dose text
);
CREATE TABLE procedure_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  kind text NOT NULL CHECK(kind IN ('vaccination','test')),
  default_product text
);
CREATE TABLE staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  role text NOT NULL CHECK(role IN ('technician','vet')),
  UNIQUE(name,role)
);

CREATE TABLE animals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sex text NOT NULL CHECK(sex IN ('female','male')),
  birth_date date,
  breed_id uuid REFERENCES breeds(id),
  name text,
  origin text NOT NULL DEFAULT 'own' CHECK(origin IN ('own','import','purchase')),
  origin_country text,
  foreign_id text,
  arrival_date date,
  dam_id uuid REFERENCES animals(id),
  sire_bull_id uuid REFERENCES bulls(id),
  status text NOT NULL DEFAULT 'in_herd' CHECK(status IN ('in_herd','sold','culled','died','disposed')),
  created_from text NOT NULL DEFAULT 'manual' CHECK(created_from IN ('registry','calving_log','manual')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX animals_status_group_idx ON animals(status,id);
CREATE INDEX animals_name_trgm_idx ON animals USING gin (name gin_trgm_ops);

-- Inventory numbers and INZH are reused over time, so they are intervals.
-- The exclusion constraint forbids overlapping intervals of the same value.
CREATE TABLE animal_identifiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  animal_id uuid NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('inzh','inventory')),
  value text NOT NULL,
  valid_from date NOT NULL,
  valid_to date,
  note text,
  CHECK(valid_to IS NULL OR valid_to >= valid_from),
  CHECK(kind <> 'inzh' OR value ~ '^KZT[0-9]{9}$'),
  EXCLUDE USING gist (
    kind WITH =,
    value WITH =,
    daterange(valid_from, CASE WHEN valid_to IS NULL THEN NULL ELSE valid_to + 1 END, '[)') WITH &&
  )
);
CREATE INDEX animal_identifiers_lookup_idx ON animal_identifiers(kind,value);
CREATE INDEX animal_identifiers_value_trgm_idx ON animal_identifiers USING gin (value gin_trgm_ops);

-- Denormalised current state for lists and the passport header.
CREATE TABLE animal_state (
  animal_id uuid PRIMARY KEY REFERENCES animals(id) ON DELETE CASCADE,
  group_id uuid REFERENCES groups(id),
  phys text NOT NULL DEFAULT 'young',
  lactation_no integer NOT NULL DEFAULT 0,
  dim integer,
  repro_days integer,
  last_milk_kg numeric(8,2),
  treatment_until date,
  milk_withhold_until date,
  milk_withhold_drug text,
  milk_withhold_diagnosis text,
  milk_withhold_treatment_id uuid,
  on_treatment boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE animal_gaps (
  animal_id uuid NOT NULL REFERENCES animals(id) ON DELETE CASCADE,
  code text NOT NULL,
  detail text NOT NULL,
  PRIMARY KEY(animal_id,code,detail)
);

-- Common event envelope preserves source attribution and supports a single timeline.
-- The payload is JSONB until the importer writes validated domain fields.
CREATE TABLE animal_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  animal_id uuid NOT NULL REFERENCES animals(id),
  type text NOT NULL CHECK(type IN (
    'birth','arrival','insemination','pregnancy_check','calving',
    'milk_test','treatment','vet_procedure','movement','disposal'
  )),
  event_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id),
  source text NOT NULL CHECK(source IN ('import','manual')),
  import_batch_id uuid,
  source_sheet text,
  source_row integer,
  raw jsonb NOT NULL DEFAULT '{}'::jsonb,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  match_confidence text NOT NULL DEFAULT 'exact'
    CHECK(match_confidence IN ('exact','normalized','inferred','manual')),
  deleted_at timestamptz,
  CHECK(
    (source='import' AND import_batch_id IS NOT NULL AND source_sheet IS NOT NULL AND source_row IS NOT NULL)
    OR source='manual'
  )
);
CREATE INDEX animal_events_animal_date_idx ON animal_events(animal_id,event_date DESC,id);
CREATE INDEX animal_events_import_row_idx ON animal_events(source_sheet,source_row) WHERE source='import';
CREATE INDEX treatments_milk_ok_idx ON animal_events((payload->>'milk_ok_from'))
  WHERE type='treatment' AND deleted_at IS NULL;

CREATE TABLE import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name text NOT NULL,
  file_sha256 text NOT NULL UNIQUE,
  status text NOT NULL CHECK(status IN ('queued','running','done','failed')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  user_id uuid REFERENCES users(id),
  stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  error text
);
ALTER TABLE animal_events
  ADD CONSTRAINT animal_events_batch_fk FOREIGN KEY(import_batch_id) REFERENCES import_batches(id);
CREATE TABLE import_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES import_batches(id),
  sheet text NOT NULL,
  row integer NOT NULL,
  code text NOT NULL,
  severity text NOT NULL CHECK(severity IN ('info','warning','error')),
  message text NOT NULL,
  raw jsonb NOT NULL DEFAULT '{}'::jsonb,
  candidates jsonb NOT NULL DEFAULT '[]'::jsonb,
  animal_id uuid REFERENCES animals(id),
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved','ignored')),
  resolved_by uuid REFERENCES users(id),
  resolved_at timestamptz,
  resolution jsonb
);
CREATE INDEX import_issues_status_code_idx ON import_issues(status,code,sheet,row);

CREATE TABLE audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id),
  at timestamptz NOT NULL DEFAULT now(),
  entity text NOT NULL,
  entity_id text NOT NULL,
  animal_id uuid REFERENCES animals(id),
  action text NOT NULL CHECK(action IN ('create','update','delete','resolve')),
  summary text NOT NULL,
  before jsonb,
  after jsonb
);
CREATE INDEX audit_log_at_idx ON audit_log(at DESC,id);
CREATE INDEX audit_log_animal_idx ON audit_log(animal_id,at DESC);

CREATE TABLE public_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  animal_id uuid NOT NULL REFERENCES animals(id),
  token_hash text NOT NULL UNIQUE,
  token_ciphertext bytea NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE UNIQUE INDEX public_links_one_active_idx ON public_links(animal_id) WHERE revoked_at IS NULL;

CREATE TABLE predictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  animal_id uuid NOT NULL REFERENCES animals(id),
  model text NOT NULL,
  model_version text NOT NULL,
  target_ref text,
  score numeric(8,6) NOT NULL CHECK(score BETWEEN 0 AND 1),
  factors jsonb NOT NULL DEFAULT '[]'::jsonb,
  computed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX predictions_animal_model_idx ON predictions(animal_id,model,computed_at DESC);

INSERT INTO groups(name,kind,sort) VALUES
  ('Телята до 3 мес','calves',10),
  ('Тёлки 3–6 мес','heifers',20),
  ('Тёлки 6–12 мес','heifers',30),
  ('Тёлки случного возраста','heifers',40),
  ('Нетели','heifers',50),
  ('Родильное','maternity',60),
  ('Новотельные','lactating',70),
  ('Раздой','lactating',80),
  ('Дойное 1','lactating',90),
  ('Дойное 2','lactating',100),
  ('Сухостой','dry',110),
  ('Госпиталь','hospital',120),
  ('Профилакторий','hospital',130),
  ('Карантин','quarantine',140)
ON CONFLICT(name) DO NOTHING;

-- +goose Down
DROP TABLE IF EXISTS
  predictions, public_links, audit_log, import_issues, animal_events, import_batches,
  animal_gaps, animal_state, animal_identifiers, animals, staff, procedure_types, drugs,
  diagnosis_aliases, diagnoses, bull_aliases, bulls, group_aliases, groups,
  breed_aliases, breeds, users
CASCADE;
