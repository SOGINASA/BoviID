import { describe, expect, it } from 'vitest'
import { ApiError } from './client'
import {
  herdPredictionsSchema,
  isModelNotReady,
  predictionSchema,
  predictionsSchema,
  readPredictionResponse,
} from './predictions'

// Synthetic contract examples; never used as live farm predictions.
const prediction = {
  score: 0.31,
  herd_avg: 0.38,
  factors: [{ text: 'Фактор для теста', delta_pp: -2.5 }],
  model: 'test',
  model_version: 'test-1',
  computed_at: '2026-10-31T10:00:00Z',
}
const herd = {
  models_ready: true,
  as_of: '2026-10-31',
  threshold: 0.4,
  total: 1,
  limit: 10,
  offset: 0,
  items: [
    { animal_id: 'test-id', inv: 1, name: null, group: null, prediction: { ...prediction, score: 0.5 } },
  ],
}

describe('prediction response contract', () => {
  it('accepts an actual probability and an explicitly unavailable model', () => {
    expect(readPredictionResponse(predictionSchema, prediction).score).toBe(0.31)
    expect(
      readPredictionResponse(predictionsSchema, {
        models_ready: false,
        conception: null,
        cull_risk_90d: null,
      }).models_ready,
    ).toBe(false)
  })

  it.each([-0.01, 31, NaN, Infinity, '0.31', null])(
    'rejects invalid probability %s instead of rendering a percent',
    (score) => {
      expect(() => readPredictionResponse(predictionSchema, { ...prediction, score })).toThrow(ApiError)
    },
  )

  it.each([
    { factors: [{ text: 'Фактор', delta_pp: Infinity }] },
    { factors: [{ text: '', delta_pp: -2 }] },
    { model_version: '' },
    { computed_at: 'not-a-date' },
    { herd_avg: 38 },
  ])('rejects incomplete model evidence %j', (change) => {
    expect(() => readPredictionResponse(predictionSchema, { ...prediction, ...change })).toThrow(ApiError)
  })

  it('does not accept predictions from a model declared unavailable', () => {
    expect(
      predictionsSchema.safeParse({ models_ready: false, conception: prediction, cull_risk_90d: null })
        .success,
    ).toBe(false)
  })

  it('distinguishes no trained model from a trained model with no high-risk animals', () => {
    expect(
      herdPredictionsSchema.safeParse({ ...herd, models_ready: false, threshold: null, total: 0, items: [] })
        .success,
    ).toBe(true)
    expect(herdPredictionsSchema.safeParse({ ...herd, total: 0, items: [] }).success).toBe(true)
    expect(herdPredictionsSchema.safeParse({ ...herd, threshold: null }).success).toBe(false)
  })

  it('accepts model-selected risk threshold and prevents duplicate/incorrect group membership', () => {
    expect(herdPredictionsSchema.safeParse(herd).success).toBe(true)
    expect(herdPredictionsSchema.safeParse({ ...herd, threshold: 0.7 }).success).toBe(false)
    expect(
      herdPredictionsSchema.safeParse({ ...herd, total: 2, items: [...herd.items, ...herd.items] }).success,
    ).toBe(false)
    expect(herdPredictionsSchema.safeParse({ ...herd, total: 0 }).success).toBe(false)
  })

  it('does not label a network or server failure as an untrained model', () => {
    expect(isModelNotReady(new ApiError(503, 'model_not_ready', 'test'))).toBe(true)
    expect(isModelNotReady(new ApiError(503, 'rules_unavailable', 'test'))).toBe(false)
    expect(isModelNotReady(new ApiError(0, 'network', 'test'))).toBe(false)
  })
})
