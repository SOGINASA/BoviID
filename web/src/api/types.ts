/**
 * API contract for /api/v1 (spec tab «Архитектура → API»).
 * Hand-written until the Go API publishes OpenAPI; then replaced by
 * `openapi-typescript` output in schema.d.ts. Keep field names identical
 * to the Go DTOs.
 */

export type Role = 'zootech' | 'vet' | 'operator' | 'manager' | 'admin'

export type Permission =
  | 'registry:write'
  | 'repro:read'
  | 'repro:write'
  | 'calvings:write'
  | 'milk:write'
  | 'vet:read'
  | 'vet:write'
  | 'vet:withhold'
  | 'movements:write'
  | 'disposal:read'
  | 'disposal:write'
  | 'imports:read'
  | 'imports:write'
  | 'users:write'
  | 'audit:read'
  | 'groups:write'

export interface User {
  id: string
  login: string
  full_name: string
  role: Role
  active: boolean
}

export interface Me {
  user: User
  permissions: Permission[]
  as_of_date: string
}

export interface ApiErrorBody {
  code: string
  message: string
  details?: Record<string, string>
}

export interface Page<T> {
  items: T[]
  total: number
  limit: number
  offset: number
}

export type Sex = 'female' | 'male'
export type AnimalStatus = 'in_herd' | 'sold' | 'culled' | 'died' | 'disposed'
export type Origin = 'own' | 'import' | 'purchase'
export type MatchConfidence = 'exact' | 'normalized' | 'inferred' | 'manual'
/** Physiological state on AS_OF_DATE */
export type PhysState =
  | 'pregnant'
  | 'open'
  | 'inseminated'
  | 'dry'
  | 'calf'
  | 'young'
  | 'bull_calf'
  | 'disposed'

export interface SourceRef {
  sheet: string
  row: number
}

export interface MilkWithhold {
  until: string
  drug: string
  diagnosis: string
  treatment_id: string
}

export interface Alarm {
  code: 'leukosis_positive' | 'milk_withhold'
  date: string
  text: string
}

export interface Gap {
  code: GapCode
  text: string
  month?: string
}

export type GapCode =
  | 'no_inzh'
  | 'no_dam'
  | 'no_sire'
  | 'no_vet_events'
  | 'overdue_test'
  | 'calving_no_insemination'
  | 'lactation_no_milk_tests'
  | 'unresolved_records'
  | 'group_mismatch'
  | 'missed_milk_test_month'

export interface AnimalListItem {
  id: string
  inv: number | null
  inzh: string | null
  name: string | null
  sex: Sex
  birth_date: string | null
  breed: string | null
  group: string | null
  status: AnimalStatus
  phys: PhysState
  repro_days: number | null
  lactation_no: number
  dim: number | null
  last_milk_kg: number | null
  milk_withhold_until: string | null
  gaps_count: number
  has_alarm: boolean
}

export interface SearchHit {
  id: string
  inv: number | null
  inzh: string | null
  name: string | null
  group: string | null
  status: AnimalStatus
  matched: 'inv' | 'inzh' | 'name'
}

export interface Identifier {
  kind: 'inzh' | 'inventory'
  value: string
  valid_from: string | null
  valid_to: string | null
  note: string | null
}

export interface Bull {
  id: string
  code: string
  name: string
  breed: string
  supplier: string | null
  country: string | null
}

export interface PedigreeAnimal {
  id: string
  inv: number | null
  inzh: string | null
  name: string | null
  birth_date: string | null
  breed: string | null
}

export interface PedigreeNode {
  animal: PedigreeAnimal | null
  bull: Bull | null
  raw: string | null
  dam: PedigreeNode | null
  sire: PedigreeNode | null
}

export interface ReproState {
  state: 'pregnant' | 'open' | 'inseminated'
  since: string | null
  days?: number
  expected_calving?: string
  attempts: number
  consecutive_open: number
}

export interface AnimalState {
  group: string | null
  phys: PhysState
  lactation_no: number
  dim: number | null
  repro: ReproState | null
  milk_withhold: MilkWithhold | null
  on_treatment: boolean
  last_milk: { date: string; kg: number; scc_k: number | null } | null
}

export interface Disposal {
  date: string
  kind: 'sale' | 'breeding_sale' | 'cull_sale' | 'forced_cull' | 'death' | 'other'
  reason: string | null
  live_weight_kg: number | null
  act_no: string | null
}

export interface AnimalDetail {
  id: string
  inv: number | null
  inzh: string | null
  name: string | null
  sex: Sex
  birth_date: string | null
  breed: string | null
  origin: Origin
  origin_country: string | null
  foreign_id: string | null
  arrival_date: string | null
  status: AnimalStatus
  created_from: 'registry' | 'calving_log' | 'manual'
  identifiers: Identifier[]
  /** The inventory number was earlier carried by another animal */
  previous_holders: { id: string; name: string | null; until: string | null }[]
  pedigree: PedigreeNode
  state: AnimalState
  gaps: Gap[]
  alarms: Alarm[]
  disposal: Disposal | null
  source: SourceRef | null
  offspring_count: number
}

export type EventType =
  | 'birth'
  | 'arrival'
  | 'insemination'
  | 'pregnancy_check'
  | 'calving'
  | 'milk_test'
  | 'treatment'
  | 'vet_procedure'
  | 'movement'
  | 'disposal'

export interface TimelineEvent {
  id: string
  type: EventType
  date: string
  title: string
  summary: string
  actor: string | null
  actor_role: string | null
  source: SourceRef | null
  match: MatchConfidence
  tone?: 'danger' | 'warning' | 'ok' | null
  created_at?: string | null
}

export interface MilkTestPoint {
  date: string
  dim: number
  milk_kg: number | null
  fat_pct: number | null
  protein_pct: number | null
  scc_k: number | null
  suspect: boolean
}

export interface Lactation {
  id: string
  number: number
  start_date: string
  end_date: string | null
  days: number
  yield_305: number | null
  complete_305: boolean
  peak_kg: number | null
  avg_fat: number | null
  avg_protein: number | null
  tests: MilkTestPoint[]
}

export interface Insemination {
  id: string
  date: string
  bull: string | null
  bull_code: string | null
  sexed: boolean
  technician: string | null
  heat_detection: 'observation' | 'synchronization'
  check_date: string | null
  check_result: 'pregnant' | 'open' | null
  source: SourceRef | null
}

export interface Calving {
  id: string
  date: string
  lactation_no: number
  ease: 'easy' | 'assisted' | 'difficult'
  twins: boolean
  retained_placenta: boolean
  calves: {
    animal_id: string | null
    inv: number | null
    sex: Sex | null
    weight_kg: number | null
    alive: boolean
  }[]
  source: SourceRef | null
}

export interface Treatment {
  id: string
  date: string
  diagnosis: string
  diagnosis_raw: string
  category: string
  drug: string
  dose: string | null
  route: string | null
  course_days: number
  milk_withdrawal_days: number
  milk_ok_from: string | null
  vet: string | null
  match: MatchConfidence
  source: SourceRef | null
}

export interface VetProcedure {
  id: string
  date: string
  procedure: string
  code: string
  kind: 'vaccination' | 'test'
  product: string | null
  batch_no: string | null
  result: 'negative' | 'positive' | null
  source: SourceRef | null
}

export interface Movement {
  id: string
  date: string
  from_group: string | null
  to_group: string | null
  reason: string | null
  inferred: boolean
  source: SourceRef | null
}

export interface ChangeLogEntry {
  id: string
  at: string
  has_time: boolean
  who: string
  who_role: string | null
  what: string
  source: SourceRef | null
  kind: 'event' | 'gap'
}

export interface Offspring {
  id: string
  inv: number | null
  name: string | null
  sex: Sex
  birth_date: string | null
  status: AnimalStatus
}

export interface Certificate {
  generated_at: string
  animal: AnimalDetail
  tests: VetProcedure[]
  vaccinations: VetProcedure[]
  diseases_12m: Treatment[]
  calvings: Calving[]
  productivity: { lactations: number; avg_305: number | null; last_305: number | null }
  public_token: string | null
}

export interface HerdGroupRow {
  name: string
  kind: string
  total: number
  pregnant: number
  open: number
  inseminated: number
  on_treatment: number
  with_gaps: number
}

export interface HerdSummary {
  as_of: string
  totals: {
    in_herd: number
    lactating: number
    avg_milk_last_test: number | null
    last_test_month: string | null
    with_gaps: number
    alarms: number
    milk_withhold: number
  }
  groups: HerdGroupRow[]
  monthly_milk: { month: string; avg_kg: number; n: number }[]
  disposal_reasons: { reason: string; count: number }[]
}

export interface GapCodeSummary {
  code: GapCode
  title: string
  count: number
}

export interface GapAnimal extends AnimalListItem {
  gaps: Gap[]
}

export interface TodayRow {
  animal_id: string
  inv: number | null
  name: string | null
  group: string | null
  cells: Record<string, string | number | null>
}

export interface TodayList {
  key:
    | 'milk_withhold'
    | 'dry_off'
    | 'preg_check'
    | 'calvings'
    | 'repeat_breeders'
    | 'high_scc'
    | 'overdue_tests'
    | 'data_review'
  title: string
  empty: string
  total: number
  columns: { key: string; title: string; numeric?: boolean; mono?: boolean }[]
  rows: TodayRow[]
}

export interface Today {
  as_of: string
  lists: TodayList[]
}

export interface ImportRuleFix {
  rule: string
  title: string
  count: number
  examples: [string, string][]
}

export interface ImportSheetReport {
  sheet: string
  rows: number
  accepted: number
  fixed: number
  review: number
  rejected: number
  issues: number
  fixes: ImportRuleFix[]
}

export interface ImportBatch {
  id: string
  file_name: string
  file_sha256: string
  started_at: string
  finished_at: string | null
  status: 'queued' | 'running' | 'done' | 'failed'
  user: string | null
  totals: { rows: number; accepted: number; fixed: number; review: number; rejected: number }
  sheets: ImportSheetReport[]
  new_calves_from_calving_log: number
  /** Why a failed import stopped (Russian, from the import service). */
  error?: string | null
}

export interface IssueCandidate {
  animal: AnimalListItem
  reasons: string[]
}

export interface ImportIssue {
  id: string
  batch_id: string
  sheet: string
  row: number
  code: string
  severity: 'info' | 'warning' | 'error'
  message: string
  raw: Record<string, string | number | null>
  candidates: IssueCandidate[]
  linked_animal: AnimalListItem | null
  status: 'open' | 'resolved' | 'ignored'
  resolution: string | null
}

export interface IssueCounts {
  total_open: number
  by_sheet: { sheet: string; count: number }[]
  by_code: { code: string; title: string; count: number }[]
}

export interface AuditEntry {
  id: string
  at: string
  user: string
  role: Role
  entity: string
  entity_id: string
  animal_id: string | null
  action: 'create' | 'update' | 'delete' | 'resolve'
  summary: string
}

export interface Dictionaries {
  groups: { id?: string; name: string; kind: string }[]
  bulls: Bull[]
  breeds?: string[]
  diagnoses: { name: string; category: string }[]
  drugs: {
    name: string
    course_days: number
    milk_withdrawal_days: number
    route: string | null
    dose: string | null
  }[]
  procedures: { name: string; kind: 'vaccination' | 'test'; product: string }[]
  technicians: string[]
  vets: string[]
  disposal_reasons: string[]
}

export interface PublicVerify {
  inzh: string | null
  inv: number | null
  sex: Sex
  breed: string | null
  birth_date: string | null
  status: AnimalStatus
  dam: string | null
  sire: string | null
  procedures_12m: {
    date: string
    procedure: string
    result: 'negative' | 'positive' | null
    batch_no: string | null
  }[]
  generated_at: string
}

export type NewEventType =
  | 'insemination'
  | 'pregnancy-check'
  | 'calving'
  | 'treatment'
  | 'vet-procedure'
  | 'movement'
  | 'disposal'

export interface EventCreated {
  id: string
  animal_id: string
  message: string
  milk_ok_from?: string | null
  calf_id?: string | null
}

export interface ReproStat {
  key: string
  label: string
  sub: string | null
  n: number
  pregnant: number
  rate: number
  ci_low: number
  ci_high: number
  /** n < 30 — interval is wide, do not draw conclusions */
  small: boolean
}

export interface ReproAnalytics {
  as_of: string
  period: '12m' | 'all'
  total: number
  pregnant: number
  herd_rate: number
  by_bull: ReproStat[]
  by_technician: ReproStat[]
  by_detection: ReproStat[]
  by_attempt: ReproStat[]
  by_sexed: ReproStat[]
}

/** SHAP factor: contribution to the score in percentage points, Russian text from the feature dictionary. */
export interface PredictionFactor {
  text: string
  delta_pp: number
}

export interface Prediction {
  score: number
  herd_avg: number
  factors: PredictionFactor[]
  model: string
  model_version: string
  computed_at: string
}

/** GET /animals/{id}/predictions (ML service via Go API). */
export interface Predictions {
  models_ready: boolean
  conception: Prediction | null
  cull_risk_90d: Prediction | null
}

/** GET /herd/predictions: model-selected risk threshold; scores are not computed in the UI. */
export interface HerdPredictions {
  models_ready: boolean
  as_of: string
  threshold: number | null
  total: number
  limit: number
  offset: number
  items: {
    animal_id: string
    inv: number | null
    name: string | null
    group: string | null
    prediction: Prediction
  }[]
}

/** GET /scan/resolve?code= — camera scan of a printout QR or an ear-tag barcode. */
export interface ScanResolved {
  animal_id: string
  matched: 'qr' | 'inzh' | 'inv'
}

/** GET /ml/models — metrics.json of each served model (ml/boviid_ml/models/conception_v2.py: summary). */
export interface ModelMetrics {
  n: number
  positive_rate: number
  mean_prediction: number
  roc_auc: number | null
  average_precision: number | null
  brier: number
  log_loss: number
}

export interface CalibrationBin {
  from: number
  to: number
  n: number
  mean_prediction: number | null
  observed_rate: number | null
}

export interface ModelCard {
  model: string
  model_version: string
  trained_at: string
  algorithm: string
  candidate: string
  target: string
  training: { n: number; animals: number; dates: [string, string] }
  development: { model: ModelMetrics; logistic_v1: ModelMetrics; herd_rate: ModelMetrics }
  candidates: {
    id: string
    algorithm: string
    log_loss: number
    roc_auc: number | null
    brier: number
    selection_checks: { log_loss_gain: number; winning_folds: number; unseen_guard_passed: boolean } | null
  }[]
  historical_2026: {
    status: string
    model: ModelMetrics
    v1_reference: ModelMetrics
    herd_rate?: ModelMetrics
    unseen_animals: ModelMetrics | null
    calibration: CalibrationBin[]
  } | null
  calibration: CalibrationBin[]
  herd_rate: { value: number; n: number; from: string; to: string }
  global_importance: { feature: string; label: string; mean_abs_pp: number }[]
  explanation_method: string
  ready_for_live_predictions: boolean
  independent_validation_available: boolean
  requires_review: string[]
}

export interface ModelRegistry {
  models: (ModelCard | CullModelCard)[]
}

/** metrics.json of cull_risk_90d (ml/boviid_ml/models/cull_risk.py: summary). */
export interface CullModelCard {
  model: 'cull_risk_90d'
  model_version: string
  trained_at: string
  algorithm: string
  candidate: string
  target: string
  training: { n: number; animals: number; positives: number; snapshots: [string, string] }
  test_period: { n: number; animals: number; positives: number; snapshots: [string, string] }
  candidates: {
    id: string
    algorithm: string
    log_loss: number
    roc_auc: number | null
    brier: number
    average_precision: number | null
  }[]
  validation_herd_rate: ModelMetrics
  test: {
    model: ModelMetrics
    logistic: ModelMetrics
    herd_rate: ModelMetrics
    unseen_animals: ModelMetrics | null
    at_threshold: {
      flagged_share: number
      precision: number | null
      recall: number | null
      lift: number | null
    }
  }
  calibration: CalibrationBin[]
  threshold: { value: number; rule: string }
  herd_rate: { value: number }
  global_importance: { feature: string; label: string; mean_abs_pp: number }[]
  explanation_method: string
  ready_for_live_predictions: boolean
}

/** GET /groups — herd group with the number of animals currently in it. */
export interface HerdGroup {
  id: string
  name: string
  kind: GroupKind
  sort: number
  animals: number
}

export type GroupKind = 'calves' | 'heifers' | 'maternity' | 'lactating' | 'dry' | 'hospital' | 'quarantine'

/** POST /animals */
export interface NewAnimalBody {
  sex: Sex
  birth_date?: string
  inv: string
  inzh?: string
  name?: string
  breed?: string
  group: string
  origin: 'own' | 'purchase' | 'import'
  origin_country?: string
  arrival_date?: string
  dam_inv?: string
  sire_bull_id?: string
}

// ── Document intake (/doc-batches): files of any kind → draft rows → events
export type DocRowType =
  | 'insemination'
  | 'pregnancy_check'
  | 'calving'
  | 'treatment'
  | 'vet_procedure'
  | 'movement'
  | 'disposal'
export type DocRowStatus = 'ready' | 'check' | 'skipped' | 'applied'
export type DocFileKind = 'table' | 'text' | 'image'

export interface DocCounts {
  total: number
  ready: number
  check: number
  skipped: number
  applied: number
}

export interface DocFile {
  id: string
  name: string
  kind: DocFileKind
  mime: string
  size: number
  uploaded_at: string
  note: string | null
  rows: number
  ready: number
  check: number
  skipped: number
  applied: number
}

export interface DocRow {
  id: string
  file_id: string
  seq: number
  /** place in the file: «Осеменения», стр. 5 / абз. 3 / вручную, запись 1 */
  ref: string
  quote: string
  type: DocRowType | null
  animal_ref: string
  animal: { id: string; inv: number | null; inzh: string | null; name: string | null; status: string } | null
  date: string | null
  fields: Record<string, string | number | boolean>
  status: DocRowStatus
  problem: string | null
  event_id: string | null
  applied_at: string | null
}

export interface DocBatch {
  id: string
  title: string
  created_at: string
  updated_at: string
  user: string | null
  files: DocFile[]
  counts: DocCounts
  rows?: DocRow[]
}

export interface DocUploadResult {
  batch: DocBatch
  added: string[]
  rejected: { name: string; message: string }[]
  rows_added: number
  message: string
}

export interface DocApplyResult {
  applied: number
  check: number
  forbidden: number
  failed: number
  message: string
  batch: DocBatch
}

export interface DocRowInput {
  file_id?: string
  type?: DocRowType | ''
  animal_ref?: string
  date?: string
  fields?: Record<string, string | number | boolean>
  skipped?: boolean
  confirm_duplicate?: boolean
}
