-- +goose Up
-- Store the full public Prediction contract so screens read precomputed results.
ALTER TABLE predictions ADD COLUMN herd_avg numeric(8,6) CHECK (herd_avg BETWEEN 0 AND 1);
ALTER TABLE predictions ADD COLUMN as_of date;
CREATE INDEX predictions_model_asof_idx ON predictions(model, as_of, score DESC);

-- +goose Down
DROP INDEX IF EXISTS predictions_model_asof_idx;
ALTER TABLE predictions DROP COLUMN IF EXISTS as_of;
ALTER TABLE predictions DROP COLUMN IF EXISTS herd_avg;
