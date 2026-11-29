-- +goose Up
-- Every list row, passport and scan looks up an animal's current number and ИНЖ by
-- animal_id; without this index each lookup read the whole identifiers table
-- (the registry page took seconds on production).
CREATE INDEX IF NOT EXISTS animal_identifiers_animal_idx ON animal_identifiers(animal_id, kind, valid_from DESC);

-- +goose Down
DROP INDEX IF EXISTS animal_identifiers_animal_idx;
