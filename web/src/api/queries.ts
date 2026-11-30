import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './client'
import {
  herdPredictionsSchema,
  predictionSchema,
  predictionsSchema,
  readPredictionResponse,
} from './predictions'
import type * as T from './types'

type Q = Record<string, string | number | boolean | null | undefined>

export const keys = {
  me: ['me'] as const,
  animal: (id: string) => ['animal', id] as const,
}

export const useMe = () =>
  useQuery({
    queryKey: keys.me,
    queryFn: () => api.get<T.Me>('/auth/me'),
    retry: false,
    staleTime: 5 * 60_000,
  })

export const useDemoAccounts = () =>
  useQuery({
    queryKey: ['demo-accounts'],
    queryFn: () =>
      api.get<{ login: string; password: string; full_name: string; role: T.Role }[]>('/auth/demo-accounts'),
    staleTime: Infinity,
    retry: false,
  })

export const useSearch = (q: string) =>
  useQuery({
    queryKey: ['search', q],
    queryFn: () => api.get<T.SearchHit[]>('/search', { q }),
    enabled: q.trim().length > 0,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  })

export const useAnimals = (query: Q) =>
  useQuery({
    queryKey: ['animals', query],
    queryFn: () => api.get<T.Page<T.AnimalListItem>>('/animals', query),
    placeholderData: keepPreviousData,
  })

export const useAnimal = (id: string) =>
  useQuery({ queryKey: keys.animal(id), queryFn: () => api.get<T.AnimalDetail>(`/animals/${id}`) })

export const useTimeline = (id: string, types?: string) =>
  useQuery({
    queryKey: ['animal', id, 'timeline', types ?? 'all'],
    queryFn: () => api.get<T.TimelineEvent[]>(`/animals/${id}/timeline`, { types }),
    placeholderData: keepPreviousData,
  })

export const useLactations = (id: string) =>
  useQuery({
    queryKey: ['animal', id, 'lactations'],
    queryFn: () => api.get<T.Lactation[]>(`/animals/${id}/lactations`),
  })

export const useReproduction = (id: string, enabled = true) =>
  useQuery({
    queryKey: ['animal', id, 'repro'],
    queryFn: () =>
      api.get<{ inseminations: T.Insemination[]; calvings: T.Calving[] }>(`/animals/${id}/reproduction`),
    enabled,
  })

export const useCalvings = (id: string) =>
  useQuery({
    queryKey: ['animal', id, 'calvings'],
    queryFn: () => api.get<T.Calving[]>(`/animals/${id}/calvings`),
  })

export const useHealth = (id: string, enabled = true) =>
  useQuery({
    queryKey: ['animal', id, 'health'],
    queryFn: () =>
      api.get<{ treatments: T.Treatment[]; procedures: T.VetProcedure[] }>(`/animals/${id}/health`),
    enabled,
  })

export const useMovements = (id: string) =>
  useQuery({
    queryKey: ['animal', id, 'movements'],
    queryFn: () => api.get<T.Movement[]>(`/animals/${id}/movements`),
  })

export const useOffspring = (id: string) =>
  useQuery({
    queryKey: ['animal', id, 'offspring'],
    queryFn: () => api.get<T.Offspring[]>(`/animals/${id}/offspring`),
  })

export const useChangeLog = (id: string) =>
  useQuery({
    queryKey: ['animal', id, 'changelog'],
    queryFn: () => api.get<T.ChangeLogEntry[]>(`/animals/${id}/changelog`),
  })

export const useCertificate = (id: string) =>
  useQuery({
    queryKey: ['animal', id, 'certificate'],
    queryFn: () => api.get<T.Certificate>(`/animals/${id}/certificate`),
  })

export const useHerdSummary = () =>
  useQuery({ queryKey: ['herd'], queryFn: () => api.get<T.HerdSummary>('/herd/summary') })

export const useHerdGaps = (query: Q) =>
  useQuery({
    queryKey: ['herd-gaps', query],
    queryFn: () =>
      api.get<{ total: number; codes: T.GapCodeSummary[]; page: T.Page<T.GapAnimal> }>('/herd/gaps', query),
    placeholderData: keepPreviousData,
  })

export const useReproAnalytics = (period: '12m' | 'all') =>
  useQuery({
    queryKey: ['analytics', 'repro', period],
    queryFn: () => api.get<T.ReproAnalytics>('/analytics/reproduction', { period }),
    placeholderData: keepPreviousData,
  })

export const usePredictions = (id: string, enabled = true) =>
  useQuery({
    queryKey: ['animal', id, 'predictions'],
    queryFn: async () =>
      readPredictionResponse(predictionsSchema, await api.get<unknown>(`/animals/${id}/predictions`)),
    enabled: enabled && !!id,
    retry: false,
    staleTime: 5 * 60_000,
  })

/** Conception chance for a planned insemination; 503 model_not_ready until ML is trained. */
export interface InseminationPlanExtra {
  sexed?: boolean
  technician?: string
  heat_detection?: 'observation' | 'synchronization'
}

export const usePredictInsemination = (
  animalId: string | null,
  bullId: string,
  date: string,
  extra: InseminationPlanExtra = {},
) =>
  useQuery({
    queryKey: [
      'predict',
      'insemination',
      animalId,
      bullId,
      date,
      extra.sexed,
      extra.technician,
      extra.heat_detection,
    ],
    queryFn: async () =>
      readPredictionResponse(
        predictionSchema,
        await api.post<unknown>('/predict/insemination', {
          animal_id: animalId,
          bull_id: bullId,
          date,
          ...extra,
          technician: extra.technician?.trim() || undefined,
        }),
      ),
    enabled: !!animalId && !!bullId && !!date,
    retry: false,
    staleTime: 60_000,
  })

export const useHerdPredictions = (offset = 0, enabled = true) =>
  useQuery({
    queryKey: ['herd-predictions', offset],
    queryFn: async () =>
      readPredictionResponse(
        herdPredictionsSchema,
        await api.get<unknown>('/herd/predictions', { limit: 10, offset }),
      ),
    enabled,
    retry: false,
    staleTime: 60_000,
  })

export const useToday = () => useQuery({ queryKey: ['today'], queryFn: () => api.get<T.Today>('/today') })

export const useDictionaries = () =>
  useQuery({
    queryKey: ['dictionaries'],
    queryFn: () => api.get<T.Dictionaries>('/dictionaries'),
    staleTime: Infinity,
  })

export const useImports = () =>
  useQuery({ queryKey: ['imports'], queryFn: () => api.get<T.ImportBatch[]>('/imports') })
export const useImport = (id: string) =>
  useQuery({
    queryKey: ['imports', id],
    queryFn: () => api.get<T.ImportBatch>(`/imports/${id}`),
    // a fresh upload is loaded in the background: poll until it settles
    refetchInterval: (q) =>
      q.state.data?.status === 'running' || q.state.data?.status === 'queued' ? 3000 : false,
  })

export const useDocBatches = (enabled = true) =>
  useQuery({
    queryKey: ['doc-batches'],
    queryFn: () => api.get<T.DocBatch[]>('/doc-batches'),
    enabled,
  })
export const useDocBatch = (id: string) =>
  useQuery({
    queryKey: ['doc-batches', id],
    queryFn: () => api.get<T.DocBatch>(`/doc-batches/${id}`),
  })

export const useIssueCounts = (enabled = true) =>
  useQuery({
    queryKey: ['issues', 'counts'],
    queryFn: () => api.get<T.IssueCounts>('/import-issues/counts'),
    enabled,
  })

export const useIssues = (query: Q) =>
  useQuery({
    queryKey: ['issues', query],
    queryFn: () => api.get<T.Page<T.ImportIssue>>('/import-issues', query),
    placeholderData: keepPreviousData,
  })

export const useUsers = () => useQuery({ queryKey: ['users'], queryFn: () => api.get<T.User[]>('/users') })
export const useAudit = (query: Q) =>
  useQuery({
    queryKey: ['audit', query],
    queryFn: () => api.get<T.Page<T.AuditEntry>>('/audit', query),
    placeholderData: keepPreviousData,
  })

// ------------------------------------------------------------- mutations

/** Invalidate everything derived from animal events. */
function useInvalidateHerd() {
  const qc = useQueryClient()
  return (animalId?: string) => {
    if (animalId) qc.invalidateQueries({ queryKey: ['animal', animalId] })
    for (const k of ['animals', 'herd', 'herd-gaps', 'today', 'search', 'audit', 'issues'])
      qc.invalidateQueries({ queryKey: [k] })
  }
}

const EVENT_PATH: Record<T.NewEventType, string> = {
  insemination: 'inseminations',
  'pregnancy-check': 'pregnancy-checks',
  calving: 'calvings',
  treatment: 'treatments',
  'vet-procedure': 'vet-procedures',
  movement: 'movements',
  disposal: 'disposal',
}

export function useCreateEvent(type: T.NewEventType) {
  const invalidate = useInvalidateHerd()
  return useMutation({
    mutationFn: ({ animalId, body }: { animalId: string; body: Record<string, unknown> }) =>
      api.post<T.EventCreated>(`/animals/${animalId}/${EVENT_PATH[type]}`, body),
    onSuccess: (r) => invalidate(r.animal_id),
  })
}

export function useBulkVetProcedure() {
  const invalidate = useInvalidateHerd()
  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.post<{ count: number; message: string }>('/vet-procedures/bulk', body),
    onSuccess: () => invalidate(),
  })
}

export function useResolveIssue() {
  const invalidate = useInvalidateHerd()
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: string
      action: 'link' | 'create' | 'ignore' | 'set_inzh' | 'accept'
      animal_id?: string
      value?: string
      sex?: 'female' | 'male'
    }) => api.post<T.ImportIssue>(`/import-issues/${id}/resolve`, body),
    onSuccess: (r) => invalidate(r.linked_animal?.id),
  })
}

export function usePublicLink(animalId: string) {
  const qc = useQueryClient()
  const issue = useMutation({
    mutationFn: () => api.post<{ token: string }>(`/animals/${animalId}/public-link`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['animal', animalId, 'certificate'] }),
  })
  const revoke = useMutation({
    mutationFn: () => api.del<{ ok: true }>(`/animals/${animalId}/public-link`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['animal', animalId, 'certificate'] }),
  })
  return { issue, revoke }
}

export function useUpdateUser() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; active?: boolean; role?: T.Role }) =>
      api.patch<T.User>(`/users/${id}`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] })
      qc.invalidateQueries({ queryKey: ['audit'] })
    },
  })
}

export function useUndoEvent() {
  const invalidate = useInvalidateHerd()
  return useMutation({
    mutationFn: (eventId: string) => api.del<{ ok: true; animal_id: string }>(`/events/${eventId}`),
    onSuccess: (r) => invalidate(r.animal_id),
  })
}

/** Served models with validation metrics (Go proxies the ML service registry). */
export const useMlModels = () =>
  useQuery({
    queryKey: ['ml', 'models'],
    queryFn: () => api.get<T.ModelRegistry>('/ml/models'),
    staleTime: 10 * 60_000,
  })

// ------------------------------------------------------------------ registry & groups

export const useGroups = () =>
  useQuery({ queryKey: ['groups'], queryFn: () => api.get<T.HerdGroup[]>('/groups') })

function useInvalidateGroups() {
  const qc = useQueryClient()
  return () => {
    for (const k of ['groups', 'dictionaries', 'herd', 'animals', 'audit'])
      qc.invalidateQueries({ queryKey: [k] })
  }
}

export function useCreateGroup() {
  const done = useInvalidateGroups()
  return useMutation({
    mutationFn: (body: { name: string; kind: T.GroupKind }) => api.post<T.HerdGroup>('/groups', body),
    onSuccess: done,
  })
}

export function useUpdateGroup() {
  const done = useInvalidateGroups()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; name?: string; kind?: T.GroupKind }) =>
      api.patch<T.HerdGroup>(`/groups/${id}`, body),
    onSuccess: done,
  })
}

export function useDeleteGroup() {
  const done = useInvalidateGroups()
  return useMutation({
    mutationFn: (id: string) => api.del<{ ok: true }>(`/groups/${id}`),
    onSuccess: done,
  })
}

export function useCreateAnimal() {
  const invalidate = useInvalidateHerd()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: T.NewAnimalBody) =>
      api.post<{ id: string; animal_id: string; message: string }>('/animals', body),
    onSuccess: (r) => {
      invalidate(r.animal_id)
      qc.invalidateQueries({ queryKey: ['groups'] })
    },
  })
}

export function useUpdateAnimal(id: string) {
  const invalidate = useInvalidateHerd()
  return useMutation({
    mutationFn: (body: Partial<Record<keyof T.NewAnimalBody, string>>) =>
      api.patch<{ id: string; message: string }>(`/animals/${id}`, body),
    onSuccess: () => invalidate(id),
  })
}
