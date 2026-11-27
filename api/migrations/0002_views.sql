-- +goose Up
CREATE VIEW animal_timeline AS
SELECT e.id, e.animal_id, e.type, e.event_date, e.created_at,
       e.created_by, u.full_name AS actor_name, u.role AS actor_role,
       e.source, e.import_batch_id, e.source_sheet, e.source_row,
       e.match_confidence, e.payload, e.raw
FROM animal_events e
LEFT JOIN users u ON u.id = e.created_by
WHERE e.deleted_at IS NULL;

CREATE VIEW animal_milk_withhold AS
SELECT animal_id, event_date AS treatment_date,
       NULLIF(payload->>'milk_ok_from','')::date AS milk_ok_from,
       payload->>'drug' AS drug, payload->>'diagnosis' AS diagnosis, id AS treatment_id
FROM animal_events
WHERE type='treatment' AND deleted_at IS NULL
  AND NULLIF(payload->>'milk_ok_from','') IS NOT NULL;

-- +goose Down
DROP VIEW IF EXISTS animal_milk_withhold;
DROP VIEW IF EXISTS animal_timeline;
