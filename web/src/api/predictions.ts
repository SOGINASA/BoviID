import { z } from 'zod'
import { ApiError } from './client'

const probability = z.number().finite().min(0).max(1)
export const predictionSchema = z.object({
  score: probability,
  herd_avg: probability,
  factors: z.array(z.object({ text: z.string().trim().min(1), delta_pp: z.number().finite() })),
  model: z.string().trim().min(1),
  model_version: z.string().trim().min(1),
  computed_at: z.string().datetime({ offset: true }),
})

export const predictionsSchema = z
  .object({
    models_ready: z.boolean(),
    conception: predictionSchema.nullable(),
    cull_risk_90d: predictionSchema.nullable(),
  })
  .refine((value) => value.models_ready || (!value.conception && !value.cull_risk_90d), {
    message: 'Model readiness conflicts with prediction values',
  })

export const herdPredictionsSchema = z
  .object({
    models_ready: z.boolean(),
    as_of: z.string().date(),
    threshold: probability.nullable(),
    total: z.number().int().nonnegative(),
    limit: z.number().int().positive(),
    offset: z.number().int().nonnegative(),
    items: z.array(
      z.object({
        animal_id: z.string().min(1),
        inv: z.number().int().nonnegative().nullable(),
        name: z.string().nullable(),
        group: z.string().nullable(),
        prediction: predictionSchema,
      }),
    ),
  })
  .refine(
    (value) =>
      value.models_ready
        ? value.threshold !== null && value.items.every((row) => row.prediction.score >= value.threshold!)
        : value.total === 0 && value.items.length === 0 && value.threshold === null,
    {
      message: 'Invalid risk group or missing model threshold',
    },
  )
  .refine(
    (value) =>
      (value.items.length <= value.limit && value.total >= value.offset + value.items.length) ||
      value.items.length === 0,
    {
      message: 'Invalid prediction pagination',
    },
  )
  .refine((value) => new Set(value.items.map((row) => row.animal_id)).size === value.items.length, {
    message: 'Duplicate animal in risk group',
  })

export function readPredictionResponse<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw)
  if (!result.success)
    throw new ApiError(
      502,
      'invalid_prediction',
      'Сервис вернул некорректный прогноз. Повторите запрос позже.',
    )
  return result.data
}

export function isModelNotReady(error: unknown) {
  return error instanceof ApiError && error.status === 503 && error.code === 'model_not_ready'
}
