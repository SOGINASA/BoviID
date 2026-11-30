/**
 * Dev-only mock of the Go API (/api/v1), backed by fixtures built from the
 * customer's Excel (mock/build_fixtures.py). Enabled with VITE_MOCK=1.
 * Mirrors the contract in src/api/types.ts and the role matrix from the spec;
 * permissions are enforced here, the UI only hides controls.
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import type * as T from '../src/api/types'

// ------------------------------------------------------------------ data

/* eslint-disable @typescript-eslint/no-explicit-any */
type Raw = any

interface Db {
  meta: { as_of_date: string; file_name: string; file_sha256: string; config: Record<string, number> }
  groups: { id?: string; name: string; kind: string; sort: number }[]
  bulls: T.Bull[]
  animals: Raw[]
  states: Record<string, Raw>
  gaps: Record<string, T.Gap[]>
  lactations: Raw[]
  events: Record<string, Raw[]>
  import: Raw
  issues: Raw[]
}

const DATA = path.resolve(__dirname, '.data/db.json')

let db: Db
const byId = new Map<string, Raw>()
const evByAnimal = new Map<string, Map<string, Raw[]>>()
const lacByAnimal = new Map<string, Raw[]>()
const offspring = new Map<string, string[]>()
const invIndex = new Map<number, string[]>()
const bullById = new Map<string, T.Bull>()
const audit: T.AuditEntry[] = []
const publicLinks = new Map<string, string>() // token -> animal id
const groupKind = new Map<string, string>()
const groupSort = new Map<string, number>()

function load() {
  if (db) return
  if (!fs.existsSync(DATA)) {
    throw new Error('Нет mock/.data/db.json — выполните `npm run fixtures` (нужен Excel в data/)')
  }
  db = JSON.parse(fs.readFileSync(DATA, 'utf8'))
  db.groups.forEach((g: Raw, i: number) => (g.id ??= `grp-${i + 1}`))
  for (const g of db.groups) {
    groupKind.set(g.name, g.kind)
    groupSort.set(g.name, g.sort)
  }
  for (const b of db.bulls) bullById.set(b.id, b)
  for (const a of db.animals) {
    byId.set(a.id, a)
    if (a.inv != null) invIndex.set(a.inv, [...(invIndex.get(a.inv) ?? []), a.id])
    if (a.dam_id) offspring.set(a.dam_id, [...(offspring.get(a.dam_id) ?? []), a.id])
  }
  for (const [type, list] of Object.entries(db.events)) {
    for (const e of list) indexEvent(type, e)
  }
  for (const m of evByAnimal.values()) for (const l of m.values()) l.sort((x, y) => cmp(x.date, y.date))
  for (const l of db.lactations) lacByAnimal.set(l.animal_id, [...(lacByAnimal.get(l.animal_id) ?? []), l])
}

function indexEvent(type: string, e: Raw) {
  if (!e.animal_id) return
  let m = evByAnimal.get(e.animal_id)
  if (!m) evByAnimal.set(e.animal_id, (m = new Map()))
  m.set(type, [...(m.get(type) ?? []), e])
}

const ev = (id: string, type: string): Raw[] => evByAnimal.get(id)?.get(type) ?? []
const cmp = (a: string | null, b: string | null) => (a ?? '').localeCompare(b ?? '')

// ------------------------------------------------------------------ auth

const ROLE_TITLE: Record<T.Role, string> = {
  zootech: 'Зоотехник',
  vet: 'Ветврач',
  operator: 'Оператор',
  manager: 'Руководитель',
  admin: 'Администратор',
}

const PERMISSIONS: Record<T.Role, T.Permission[]> = {
  zootech: [
    'registry:write',
    'repro:read',
    'repro:write',
    'calvings:write',
    'milk:write',
    'vet:read',
    'vet:withhold',
    'movements:write',
    'disposal:read',
    'imports:read',
    'imports:write',
    'groups:write',
  ],
  vet: [
    'repro:read',
    'vet:read',
    'vet:write',
    'vet:withhold',
    'disposal:read',
    'imports:read',
    'imports:write',
  ],
  operator: ['calvings:write', 'vet:withhold', 'movements:write'],
  manager: [
    'repro:read',
    'vet:read',
    'vet:withhold',
    'disposal:read',
    'disposal:write',
    'imports:read',
    'users:write',
    'audit:read',
    'registry:write',
    'groups:write',
  ],
  admin: [
    'registry:write',
    'repro:read',
    'repro:write',
    'calvings:write',
    'milk:write',
    'vet:read',
    'vet:write',
    'vet:withhold',
    'movements:write',
    'disposal:read',
    'disposal:write',
    'imports:read',
    'imports:write',
    'users:write',
    'audit:read',
    'groups:write',
  ],
}

/** Demo credentials (dev mock only; real ones are seeded by `cli seed-users --demo`). */
const users: (T.User & { password: string })[] = [
  {
    id: 'u1',
    login: 'zootech',
    password: 'demo2026',
    full_name: 'Ахметова А.',
    role: 'zootech',
    active: true,
  },
  { id: 'u2', login: 'vet', password: 'demo2026', full_name: 'Нурланова Д.', role: 'vet', active: true },
  {
    id: 'u3',
    login: 'operator',
    password: 'demo2026',
    full_name: 'Иванова Т.',
    role: 'operator',
    active: true,
  },
  {
    id: 'u4',
    login: 'manager',
    password: 'demo2026',
    full_name: 'Сагындыков Р.',
    role: 'manager',
    active: true,
  },
]
const sessions = new Map<string, string>() // sid -> user id

class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, string>,
  ) {
    super(message)
  }
}

function currentUser(req: IncomingMessage): T.User & { password: string } {
  const sid = /(?:^|;\s*)boviid_sid=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]
  const u = sid ? users.find((x) => x.id === sessions.get(sid)) : undefined
  if (!u || !u.active) throw new HttpError(401, 'unauthorized', 'Войдите в систему')
  return u
}

const can = (u: T.User, p: T.Permission) => PERMISSIONS[u.role].includes(p)

function need(u: T.User, p: T.Permission, who: string) {
  if (!can(u, p)) throw new HttpError(403, 'forbidden', `Недостаточно прав: раздел доступен ${who}`)
}

// ------------------------------------------------------------------ format (server-side text)

const fmtDate = (d: string | null | undefined) =>
  d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '—'
const fmtNum = (n: number | null | undefined, digits = 1) =>
  n == null
    ? '—'
    : n.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits })
const addDays = (d: string, n: number) => {
  const x = new Date(d + 'T00:00:00Z')
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
const asOf = () => db.meta.as_of_date

const EASE: Record<string, string> = { easy: 'лёгкий', assisted: 'с помощью', difficult: 'тяжёлый' }
const DISPOSAL_KIND: Record<string, string> = {
  sale: 'Продажа',
  breeding_sale: 'Продажа на племя',
  cull_sale: 'Выбраковка (продажа)',
  forced_cull: 'Вынужденная выбраковка',
  death: 'Гибель',
  other: 'Другое',
}

// ------------------------------------------------------------------ projections

function listItem(a: Raw): T.AnimalListItem {
  const s = db.states[a.id] ?? {}
  const g = db.gaps[a.id] ?? []
  return {
    id: a.id,
    inv: a.inv,
    inzh: a.inzh,
    name: a.name,
    sex: a.sex,
    birth_date: a.birth_date,
    breed: a.breed,
    group: a.status === 'in_herd' ? (s.group ?? a.current_group) : null,
    status: a.status,
    phys: s.phys ?? 'young',
    repro_days: s.repro?.days ?? null,
    lactation_no: s.lactation_no ?? 0,
    dim: s.dim ?? null,
    last_milk_kg: s.last_milk?.kg ?? null,
    milk_withhold_until: s.milk_withhold?.until ?? null,
    gaps_count: g.length,
    has_alarm: (s.alarms ?? []).length > 0,
  }
}

function pedAnimal(a: Raw): T.PedigreeAnimal {
  return { id: a.id, inv: a.inv, inzh: a.inzh, name: a.name, birth_date: a.birth_date, breed: a.breed }
}

function pedigree(a: Raw, depth: number): T.PedigreeNode {
  const dam = a.dam_id ? byId.get(a.dam_id) : null
  const sire = a.sire_bull_id ? (bullById.get(a.sire_bull_id) ?? null) : null
  return {
    animal: pedAnimal(a),
    bull: null,
    raw: null,
    dam:
      depth > 0
        ? dam
          ? pedigree(dam, depth - 1)
          : {
              animal: null,
              bull: null,
              raw: a.dam_raw != null ? String(a.dam_raw) : null,
              dam: null,
              sire: null,
            }
        : null,
    sire:
      depth > 0
        ? { animal: null, bull: sire, raw: sire ? null : (a.sire_raw ?? null), dam: null, sire: null }
        : null,
  }
}

function detail(a: Raw, u: T.User): T.AnimalDetail {
  const s = db.states[a.id] ?? {}
  const identifiers: T.Identifier[] = []
  const end = a.disposal_date ?? null
  if (a.inv != null)
    identifiers.push({
      kind: 'inventory',
      value: String(a.inv),
      valid_from: a.birth_date ?? a.arrival_date,
      valid_to: end,
      note: null,
    })
  if (a.inzh)
    identifiers.push({
      kind: 'inzh',
      value: a.inzh,
      valid_from: a.birth_date,
      valid_to: null,
      note: a.inzh_raw && a.inzh_raw !== a.inzh ? `в источнике: ${a.inzh_raw}` : null,
    })
  else if (a.inzh_raw)
    identifiers.push({
      kind: 'inzh',
      value: a.inzh_raw,
      valid_from: null,
      valid_to: null,
      note: 'не прошёл проверку формата',
    })
  const prev = (invIndex.get(a.inv) ?? [])
    .filter((id) => id !== a.id)
    .map((id) => byId.get(id))
    .filter((o) => o && (o.birth_date ?? '') < (a.birth_date ?? ''))
    .map((o) => ({ id: o.id, name: o.name, until: o.disposal_date ?? null }))
  const disp = ev(a.id, 'disposal')[0]
  const alarms: T.Alarm[] = [...(s.alarms ?? [])]
  const withhold = can(u, 'vet:withhold') ? (s.milk_withhold ?? null) : null
  return {
    id: a.id,
    inv: a.inv,
    inzh: a.inzh,
    name: a.name,
    sex: a.sex,
    birth_date: a.birth_date,
    breed: a.breed,
    origin: a.origin,
    origin_country: a.origin_country,
    foreign_id: a.foreign_id,
    arrival_date: a.arrival_date,
    status: a.status,
    created_from: a.created_from,
    identifiers,
    previous_holders: prev,
    pedigree: pedigree(a, 2),
    state: {
      group: a.status === 'in_herd' ? (s.group ?? null) : null,
      phys: s.phys ?? 'young',
      lactation_no: s.lactation_no ?? 0,
      dim: s.dim ?? null,
      repro: can(u, 'repro:read') || u.role === 'operator' ? (s.repro ?? null) : null,
      milk_withhold: withhold,
      on_treatment: !!s.on_treatment,
      last_milk: s.last_milk ?? null,
    },
    gaps: db.gaps[a.id] ?? [],
    alarms,
    disposal: disp
      ? {
          date: disp.date,
          kind: disp.kind,
          reason: disp.reason,
          live_weight_kg: disp.live_weight_kg,
          act_no: disp.act_no,
        }
      : null,
    source: a.source ?? null,
    offspring_count: (offspring.get(a.id) ?? []).length,
  }
}

function src(e: Raw): T.SourceRef | null {
  return e.source ? { sheet: e.source.sheet, row: e.source.row } : null
}

function timeline(a: Raw, u: T.User, types: string[] | null): T.TimelineEvent[] {
  const out: T.TimelineEvent[] = []
  const want = (t: T.EventType) => !types || types.includes(t)
  if (want('birth') && a.birth_date && a.origin === 'own')
    out.push({
      id: `birth-${a.id}`,
      type: 'birth',
      date: a.birth_date,
      title: 'Рождение',
      summary: [a.sex === 'female' ? 'тёлочка' : 'бычок', a.weight_kg ? `${fmtNum(a.weight_kg, 0)} кг` : null]
        .filter(Boolean)
        .join(' · '),
      actor: null,
      actor_role: null,
      source: a.source ?? null,
      match: 'exact',
    })
  if (want('arrival') && a.arrival_date && a.origin !== 'own')
    out.push({
      id: `arr-${a.id}`,
      type: 'arrival',
      date: a.arrival_date,
      title: 'Поступление',
      summary: [a.origin === 'import' ? 'импорт' : 'покупка', a.origin_country, a.foreign_id]
        .filter(Boolean)
        .join(' · '),
      actor: null,
      actor_role: null,
      source: a.source ?? null,
      match: 'exact',
    })
  if (can(u, 'repro:read') && (want('insemination') || want('pregnancy_check'))) {
    for (const e of ev(a.id, 'insemination')) {
      const bull = e.bull_id ? bullById.get(e.bull_id) : null
      if (want('insemination'))
        out.push({
          id: e.id,
          type: 'insemination',
          date: e.date,
          title: 'Осеменение',
          summary: [
            bull ? `${bull.name} (${bull.code})` : (e.bull_raw ?? 'бык не указан'),
            e.heat_detection === 'synchronization' ? 'синхронизация' : 'по охоте',
            e.sexed ? 'сексированное семя' : null,
          ]
            .filter(Boolean)
            .join(' · '),
          actor: e.technician,
          actor_role: 'техник-осеменатор',
          source: src(e),
          match: e.match ?? 'exact',
          created_at: e.created_at ?? null,
        })
      if (want('pregnancy_check') && e.check_date)
        out.push({
          id: `${e.id}-us`,
          type: 'pregnancy_check',
          date: e.check_date,
          title: 'УЗИ',
          summary:
            e.check_result === 'pregnant'
              ? `стельная, осеменение ${fmtDate(e.date)}`
              : `яловая, осеменение ${fmtDate(e.date)}`,
          actor: e.technician,
          actor_role: 'техник-осеменатор',
          source: src(e),
          match: e.match ?? 'exact',
          tone: e.check_result === 'pregnant' ? 'ok' : null,
        })
    }
  }
  if (want('calving'))
    for (const e of ev(a.id, 'calving')) {
      const c = e.calves?.[0]
      const calf = c
        ? c.alive
          ? `${c.sex === 'female' ? 'тёлочка' : c.sex === 'male' ? 'бычок' : 'телёнок'}${c.weight_kg ? ` ${fmtNum(c.weight_kg, 0)} кг` : ''}${c.inv ? `, инв. № ${c.inv}` : ''}`
          : 'телёнок не выжил'
        : ''
      out.push({
        id: e.id,
        type: 'calving',
        date: e.date,
        title: `Отёл, лактация ${e.lactation_no}`,
        summary: [
          calf,
          EASE[e.ease],
          e.twins ? 'двойня' : null,
          e.retained_placenta ? 'задержание последа' : null,
        ]
          .filter(Boolean)
          .join(' · '),
        actor: e.created_by ?? null,
        actor_role: e.created_by ? null : 'оператор родильного',
        source: src(e),
        match: e.match ?? 'exact',
        tone: e.ease === 'difficult' ? 'warning' : null,
        created_at: e.created_at ?? null,
      })
    }
  if (want('milk_test'))
    for (const e of ev(a.id, 'milk_test'))
      out.push({
        id: e.id,
        type: 'milk_test',
        date: e.date,
        title: 'Контрольная дойка',
        summary: [
          `${fmtNum(e.milk_kg)} кг${e.suspect ? ' (сомнительный замер)' : ''}`,
          e.fat_pct != null ? `жир ${fmtNum(e.fat_pct, 2)}` : null,
          e.protein_pct != null ? `белок ${fmtNum(e.protein_pct, 2)}` : null,
          e.scc_k != null ? `сом. кл. ${fmtNum(e.scc_k, 0)}` : null,
        ]
          .filter(Boolean)
          .join(' · '),
        actor: null,
        actor_role: 'система доения',
        source: src(e),
        match: 'exact',
        tone: e.scc_k > db.meta.config.scc_threshold_k ? 'warning' : null,
      })
  if (want('treatment') && can(u, 'vet:read'))
    for (const e of ev(a.id, 'treatment'))
      out.push({
        id: e.id,
        type: 'treatment',
        date: e.date,
        title: 'Лечение',
        summary: [
          e.diagnosis_raw,
          `${e.drug}${e.course_days ? `, ${e.course_days} дн.` : ''}`,
          e.milk_withdrawal_days ? `молоко не сдавать до ${fmtDate(e.milk_ok_from)}` : null,
        ]
          .filter(Boolean)
          .join(' · '),
        actor: e.vet,
        actor_role: 'ветврач',
        source: src(e),
        match: e.match ?? 'exact',
        tone: e.milk_withdrawal_days ? 'danger' : null,
        created_at: e.created_at ?? null,
      })
  if (want('vet_procedure') && can(u, 'vet:read'))
    for (const e of ev(a.id, 'vet_procedure'))
      out.push({
        id: e.id,
        type: 'vet_procedure',
        date: e.date,
        title: e.procedure,
        summary: [
          e.product,
          e.batch_no ? `серия ${e.batch_no}` : null,
          e.result === 'positive' ? 'ПОЛОЖИТЕЛЬНО' : e.result === 'negative' ? 'отр.' : null,
        ]
          .filter(Boolean)
          .join(' · '),
        actor: e.created_by ?? null,
        actor_role: 'ветслужба',
        source: src(e),
        match: e.match ?? 'exact',
        tone: e.result === 'positive' ? 'danger' : null,
        created_at: e.created_at ?? null,
      })
  if (want('movement'))
    for (const e of ev(a.id, 'movement'))
      out.push({
        id: e.id,
        type: 'movement',
        date: e.date,
        title: 'Перемещение',
        summary: `${e.from_group ?? '—'} → ${e.to_group ?? '—'}${e.reason ? ` · ${e.reason}` : ''}${e.inferred ? ' · группа «Куда» восстановлена' : ''}`,
        actor: e.created_by ?? null,
        actor_role: 'бригадир',
        source: src(e),
        match: e.inferred ? 'inferred' : 'exact',
        created_at: e.created_at ?? null,
      })
  if (want('disposal'))
    for (const e of ev(a.id, 'disposal'))
      out.push({
        id: e.id,
        type: 'disposal',
        date: e.date,
        title: `Выбытие: ${DISPOSAL_KIND[e.kind] ?? e.kind}`,
        summary: [
          e.reason,
          e.live_weight_kg ? `${fmtNum(e.live_weight_kg, 0)} кг` : null,
          e.act_no ? `акт № ${e.act_no}` : null,
        ]
          .filter(Boolean)
          .join(' · '),
        actor: e.created_by ?? null,
        actor_role: 'бухгалтерия',
        source: src(e),
        match: e.match ?? 'exact',
        created_at: e.created_at ?? null,
      })
  return out.sort((x, y) => cmp(y.date, x.date) || cmp(y.id, x.id))
}

// ------------------------------------------------------------------ herd

function herdSummary(): T.HerdSummary {
  const live = db.animals.filter((a) => a.status === 'in_herd')
  const rows = new Map<string, T.HerdGroupRow>()
  for (const g of db.groups)
    rows.set(g.name, {
      name: g.name,
      kind: g.kind,
      total: 0,
      pregnant: 0,
      open: 0,
      inseminated: 0,
      on_treatment: 0,
      with_gaps: 0,
    })
  let lactating = 0
  let withGaps = 0
  let alarms = 0
  let withhold = 0
  for (const a of live) {
    const s = db.states[a.id] ?? {}
    const name = s.group ?? 'Без группы'
    if (!rows.has(name))
      rows.set(name, {
        name,
        kind: 'none',
        total: 0,
        pregnant: 0,
        open: 0,
        inseminated: 0,
        on_treatment: 0,
        with_gaps: 0,
      })
    const r = rows.get(name)!
    r.total++
    if (s.phys === 'pregnant') r.pregnant++
    if (s.phys === 'open') r.open++
    if (s.phys === 'inseminated') r.inseminated++
    if (s.on_treatment || s.milk_withhold) r.on_treatment++
    if ((db.gaps[a.id] ?? []).length) {
      r.with_gaps++
      withGaps++
    }
    if (s.dim != null && groupKind.get(s.group) !== 'dry') lactating++
    if ((s.alarms ?? []).length) alarms++
    if (s.milk_withhold) withhold++
  }
  const monthly = new Map<string, { s: number; n: number }>()
  for (const t of db.events.milk_test) {
    if (t.suspect || t.milk_kg == null) continue
    const m = t.date.slice(0, 7)
    const x = monthly.get(m) ?? { s: 0, n: 0 }
    x.s += t.milk_kg
    x.n++
    monthly.set(m, x)
  }
  const monthly_milk = [...monthly.entries()]
    .sort(([a], [b]) => cmp(a, b))
    .map(([month, x]) => ({ month, avg_kg: Math.round((x.s / x.n) * 10) / 10, n: x.n }))
  const last = monthly_milk.at(-1)
  const from = addDays(asOf(), -365)
  const reasons = new Map<string, number>()
  for (const d of db.events.disposal) {
    if (d.date < from || d.kind === 'sale' || d.kind === 'breeding_sale') continue
    const r = d.reason ?? DISPOSAL_KIND[d.kind]
    reasons.set(r, (reasons.get(r) ?? 0) + 1)
  }
  return {
    as_of: asOf(),
    totals: {
      in_herd: live.length,
      lactating,
      avg_milk_last_test: last?.avg_kg ?? null,
      last_test_month: last?.month ?? null,
      with_gaps: withGaps,
      alarms,
      milk_withhold: withhold,
    },
    groups: [...rows.values()]
      .filter((r) => r.total > 0)
      .sort((a, b) => (groupSort.get(a.name) ?? 99) - (groupSort.get(b.name) ?? 99)),
    monthly_milk,
    disposal_reasons: [...reasons.entries()]
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count),
  }
}

const GAP_TITLE: Record<T.GapCode, string> = {
  no_inzh: 'Нет ИНЖ или неверный формат',
  no_dam: 'Не указана мать',
  no_sire: 'Не указан отец',
  no_vet_events: 'Нет исследований и вакцинаций',
  overdue_test: 'Просрочено исследование (туберкулёз, бруцеллёз)',
  calving_no_insemination: 'Отёл без записи об осеменении',
  lactation_no_milk_tests: 'Лактация без контрольных доек',
  unresolved_records: 'Есть неразобранные записи импорта',
  group_mismatch: 'Группа в реестре не совпадает с перемещениями',
  missed_milk_test_month: 'Пропущен месяц контрольной дойки',
}

// ------------------------------------------------------------------ today

function todayFor(u: T.User): T.Today {
  const cfg = db.meta.config
  const live = db.animals.filter((a) => a.status === 'in_herd')
  const row = (a: Raw, cells: T.TodayRow['cells']): T.TodayRow => ({
    animal_id: a.id,
    inv: a.inv,
    name: a.name,
    group: db.states[a.id]?.group ?? null,
    cells,
  })
  const lists: T.TodayList[] = []

  const milk = live
    .filter((a) => db.states[a.id]?.milk_withhold)
    .map((a) => {
      const w = db.states[a.id].milk_withhold
      return row(a, {
        drug: w.drug,
        diagnosis: w.diagnosis,
        until: w.until,
        left: daysBetween(asOf(), w.until),
      })
    })
    .sort((x, y) => cmp(String(x.group), String(y.group)) || (x.inv ?? 0) - (y.inv ?? 0))
  lists.push({
    key: 'milk_withhold',
    title: 'Молоко не сдавать',
    empty: 'Сегодня нет коров с ограничением по молоку',
    total: milk.length,
    columns: [
      { key: 'drug', title: 'Препарат' },
      { key: 'diagnosis', title: 'Диагноз' },
      { key: 'until', title: 'Можно сдавать с' },
      { key: 'left', title: 'Осталось, дн.', numeric: true },
    ],
    rows: milk,
  })

  // Запуск: стельная дойная корова, до отёла ≈ dry_off_days — пора переводить в сухостой
  if (can(u, 'repro:read') || can(u, 'movements:write')) {
    const dryDays = cfg.dry_off_days ?? 60
    const lead = cfg.dry_off_lead_days ?? 10
    const dry: T.TodayRow[] = []
    for (const a of live) {
      const s = db.states[a.id]
      const r = s?.repro
      // calving date already passed → it is «перехаживает» in the calvings list, too late to dry off
      if (
        !r ||
        r.state !== 'pregnant' ||
        !r.expected_calving ||
        r.expected_calving <= asOf() ||
        s.dim == null
      )
        continue
      const kind = groupKind.get(s.group)
      if (kind !== 'lactating') continue
      const dryOn = addDays(r.expected_calving, -dryDays)
      const left = daysBetween(asOf(), dryOn)
      if (left > lead) continue
      const lastMilk = s.last_milk?.kg ?? null
      dry.push(
        row(a, {
          dry_on: dryOn,
          left,
          calving: r.expected_calving,
          milk: lastMilk,
          note: left < 0 ? `просрочен на ${-left} дн.` : left === 0 ? 'сегодня' : null,
        }),
      )
    }
    dry.sort((x, y) => Number(x.cells.left) - Number(y.cells.left))
    lists.push({
      key: 'dry_off',
      title: 'Запуск — перевод в сухостой',
      empty: `Нет коров, которым пора в сухостой в ближайшие ${lead} дней`,
      total: dry.length,
      columns: [
        { key: 'dry_on', title: 'Дата запуска' },
        { key: 'left', title: 'Через, дн.', numeric: true },
        { key: 'calving', title: 'Ожидаемый отёл' },
        { key: 'milk', title: 'Посл. удой, кг', numeric: true },
        { key: 'note', title: '' },
      ],
      rows: dry,
    })
  }

  if (can(u, 'repro:read')) {
    const checks: T.TodayRow[] = []
    const calvings: T.TodayRow[] = []
    const repeat: T.TodayRow[] = []
    for (const a of live) {
      const s = db.states[a.id]
      const r = s?.repro
      if (!r) continue
      if (r.state === 'inseminated' && r.days >= cfg.preg_check_from_days) {
        const last = ev(a.id, 'insemination').at(-1)
        checks.push(
          row(a, {
            inseminated: r.since,
            days: r.days,
            bull: last?.bull_id ? (bullById.get(last.bull_id)?.name ?? null) : null,
            overdue: r.days > cfg.preg_check_to_days ? 'просрочено' : null,
          }),
        )
      }
      const left = r.expected_calving ? daysBetween(asOf(), r.expected_calving) : null
      if (r.state === 'pregnant' && left != null && left <= cfg.calving_horizon_days && left >= -14)
        calvings.push(
          row(a, {
            expected: r.expected_calving,
            left,
            lactation: s.lactation_no ? s.lactation_no + 1 : 1,
            note: left < 0 ? 'перехаживает' : null,
          }),
        )
      if (r.consecutive_open >= cfg.repeat_breeder_attempts && r.state !== 'pregnant')
        repeat.push(row(a, { attempts: r.consecutive_open, last: r.since, dim: s.dim }))
    }
    checks.sort((x, y) => Number(y.cells.days) - Number(x.cells.days))
    calvings.sort((x, y) => Number(x.cells.left) - Number(y.cells.left))
    repeat.sort((x, y) => Number(y.cells.attempts) - Number(x.cells.attempts))
    lists.push({
      key: 'preg_check',
      title: 'УЗИ к проведению',
      empty: 'Нет осеменённых коров, которым пора на УЗИ',
      total: checks.length,
      columns: [
        { key: 'inseminated', title: 'Осеменение' },
        { key: 'days', title: 'Дней', numeric: true },
        { key: 'bull', title: 'Бык' },
        { key: 'overdue', title: '' },
      ],
      rows: checks,
    })
    lists.push({
      key: 'calvings',
      title: `Ожидаемые отёлы, ${cfg.calving_horizon_days} дней`,
      empty: 'В ближайший месяц отёлов не ожидается',
      total: calvings.length,
      columns: [
        { key: 'expected', title: 'Ожидаемая дата' },
        { key: 'left', title: 'Через, дн.', numeric: true },
        { key: 'lactation', title: 'Лактация', numeric: true },
        { key: 'note', title: '' },
      ],
      rows: calvings,
    })
    lists.push({
      key: 'repeat_breeders',
      title: `${cfg.repeat_breeder_attempts}+ неудачных осеменения подряд`,
      empty: 'Нет коров с повторными неудачными осеменениями',
      total: repeat.length,
      columns: [
        { key: 'attempts', title: 'Неудач подряд', numeric: true },
        { key: 'last', title: 'Последнее УЗИ' },
        { key: 'dim', title: 'Дней доения', numeric: true },
      ],
      rows: repeat,
    })
  } else if (can(u, 'calvings:write')) {
    const calvings = live
      .filter((a) => {
        const r = db.states[a.id]?.repro
        const left = r?.expected_calving ? daysBetween(asOf(), r.expected_calving) : null
        return r?.state === 'pregnant' && left != null && left <= cfg.calving_horizon_days && left >= -14
      })
      .map((a) => {
        const r = db.states[a.id].repro
        return row(a, { expected: r.expected_calving, left: daysBetween(asOf(), r.expected_calving) })
      })
      .sort((x, y) => Number(x.cells.left) - Number(y.cells.left))
    lists.push({
      key: 'calvings',
      title: `Ожидаемые отёлы, ${cfg.calving_horizon_days} дней`,
      empty: 'В ближайший месяц отёлов не ожидается',
      total: calvings.length,
      columns: [
        { key: 'expected', title: 'Ожидаемая дата' },
        { key: 'left', title: 'Через, дн.', numeric: true },
      ],
      rows: calvings,
    })
  }

  if (u.role !== 'operator') {
    const scc: T.TodayRow[] = []
    for (const a of live) {
      const s = db.states[a.id]
      if (s?.dim == null) continue
      const tests = ev(a.id, 'milk_test').filter((t) => !t.suspect && t.scc_k != null)
      const lastN = tests.slice(-cfg.scc_consecutive)
      if (
        lastN.length === cfg.scc_consecutive &&
        lastN.every((t) => t.scc_k > cfg.scc_threshold_k) &&
        lastN.at(-1).date >= addDays(asOf(), -45)
      )
        scc.push(row(a, { prev: lastN[0].scc_k, last: lastN.at(-1).scc_k, date: lastN.at(-1).date }))
    }
    scc.sort((x, y) => Number(y.cells.last) - Number(x.cells.last))
    lists.push({
      key: 'high_scc',
      title: `Сом. клетки выше ${cfg.scc_threshold_k} тыс./мл две дойки подряд`,
      empty: 'Нет коров с ростом соматических клеток',
      total: scc.length,
      columns: [
        { key: 'prev', title: 'Предыдущая', numeric: true },
        { key: 'last', title: 'Последняя', numeric: true },
        { key: 'date', title: 'Дата дойки' },
      ],
      rows: scc,
    })
  }

  if (can(u, 'vet:write') || u.role === 'manager') {
    const overdue = live
      .filter((a) => (db.gaps[a.id] ?? []).some((g) => g.code === 'overdue_test'))
      .map((a) =>
        row(a, {
          what: (db.gaps[a.id] ?? [])
            .filter((g) => g.code === 'overdue_test')
            .map((g) => g.text.replace('Исследование на ', '').replace(' просрочено', ''))
            .join('; '),
        }),
      )
    lists.push({
      key: 'overdue_tests',
      title: 'Просроченные исследования',
      empty: 'Все исследования в срок',
      total: overdue.length,
      columns: [{ key: 'what', title: 'Что просрочено' }],
      rows: overdue,
    })
  }
  return { as_of: asOf(), lists }
}

// ------------------------------------------------------------------ change log

function changeLog(a: Raw, u: T.User): T.ChangeLogEntry[] {
  const out: T.ChangeLogEntry[] = []
  for (const e of timeline(a, u, null)) {
    if (e.type === 'milk_test' || e.type === 'birth' || e.type === 'arrival' || e.type === 'pregnancy_check')
      continue
    const service = e.actor_role ? e.actor_role.charAt(0).toUpperCase() + e.actor_role.slice(1) : 'Импорт'
    out.push({
      id: e.id,
      at: e.created_at ?? e.date,
      has_time: !!e.created_at,
      who: e.actor ?? service,
      who_role: e.actor ? e.actor_role : 'журнал службы, без ФИО',
      what: `${e.title}${e.summary ? ` — ${e.summary}` : ''}`,
      source: e.source,
      kind: 'event',
    })
  }
  for (const g of db.gaps[a.id] ?? []) {
    if (g.code !== 'missed_milk_test_month' || !g.month) continue
    out.push({
      id: `gap-${g.month}`,
      at: `${g.month}-28`,
      has_time: false,
      who: '',
      who_role: null,
      what: g.text,
      source: null,
      kind: 'gap',
    })
  }
  return out.sort((x, y) => cmp(y.at, x.at))
}

// ------------------------------------------------------------------ dictionaries

function dictionaries(): T.Dictionaries {
  const drugs = new Map<string, T.Dictionaries['drugs'][number]>()
  const diagnoses = new Map<string, string>()
  const vets = new Set<string>()
  for (const t of db.events.treatment) {
    if (!drugs.has(t.drug))
      drugs.set(t.drug, {
        name: t.drug,
        course_days: t.course_days,
        milk_withdrawal_days: t.milk_withdrawal_days,
        route: t.route,
        dose: t.dose,
      })
    diagnoses.set(t.diagnosis, t.category)
    if (t.vet) vets.add(t.vet)
  }
  const procedures = new Map<string, T.Dictionaries['procedures'][number]>()
  for (const p of db.events.vet_procedure)
    if (!procedures.has(p.procedure))
      procedures.set(p.procedure, { name: p.procedure, kind: p.kind, product: p.product })
  const techs = new Set<string>(db.events.insemination.map((e) => e.technician).filter(Boolean))
  const reasons = new Set<string>(db.events.disposal.map((e) => e.reason).filter(Boolean))
  return {
    groups: db.groups.map((g) => ({ id: g.id, name: g.name, kind: g.kind })),
    breeds: [...new Set<string>(db.animals.map((a) => a.breed).filter(Boolean))].sort(),
    bulls: db.bulls,
    diagnoses: [...diagnoses.entries()]
      .map(([name, category]) => ({ name, category }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru')),
    drugs: [...drugs.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru')),
    procedures: [...procedures.values()],
    technicians: [...techs].sort(),
    vets: [...vets].sort(),
    disposal_reasons: [...reasons].sort((a, b) => a.localeCompare(b, 'ru')),
  }
}

// ------------------------------------------------------------------ import

const ISSUE_TITLE: Record<string, string> = {
  name_only: 'Только кличка, несколько кандидатов',
  name_only_inferred: 'Только кличка, привязано — подтвердить',
  name_mismatch: 'Кличка не совпадает с номером',
  animal_not_found: 'Животное не найдено',
  inzh_duplicate: 'Дубль ИНЖ',
  inzh_missing: 'Нет ИНЖ',
  inzh_invalid: 'ИНЖ неверного формата',
  status_mismatch: 'Статус реестра ≠ акт выбытия',
  twins_incomplete: 'Двойня записана одним телёнком',
  lactation_zero: '№ лактации = 0',
  inzh_ambiguous: 'ИНЖ у нескольких животных',
  inzh_not_found: 'ИНЖ не найден',
  pregnant_no_calving: 'Стельная по УЗИ, но отёла нет 300+ дней',
}

/** Queue order: matches a human can settle fastest and that block history first. */
const ISSUE_ORDER = [
  'name_only_inferred',
  'name_only',
  'name_mismatch',
  'animal_not_found',
  'inzh_duplicate',
  'inzh_missing',
  'inzh_invalid',
  'status_mismatch',
  'pregnant_no_calving',
  'lactation_zero',
  'twins_incomplete',
]

function batch(): T.ImportBatch {
  const im = db.import
  const totals = { rows: 0, accepted: 0, fixed: 0, review: 0, rejected: 0 }
  for (const s of im.sheets) for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += s[k]
  return {
    id: im.id,
    file_name: im.file_name,
    file_sha256: im.file_sha256,
    started_at: im.started_at,
    finished_at: im.started_at,
    status: 'done',
    user: 'Ахметова А.',
    totals,
    sheets: im.sheets,
    new_calves_from_calving_log: im.new_calves_from_calving_log,
  }
}

function issueDto(i: Raw): T.ImportIssue {
  return {
    id: i.id,
    batch_id: db.import.id,
    sheet: i.sheet,
    row: i.row,
    code: i.code,
    severity: i.severity,
    message: i.message,
    raw: i.raw,
    candidates: (i.candidates ?? [])
      .map(
        (c: Raw) =>
          byId.get(c.animal_id) && { animal: listItem(byId.get(c.animal_id)), reasons: c.reasons ?? [] },
      )
      .filter(Boolean),
    linked_animal: i.animal_id && byId.get(i.animal_id) ? listItem(byId.get(i.animal_id)) : null,
    status: i.status,
    resolution: i.resolution ?? null,
  }
}

// ------------------------------------------------------------------ writes

let seq = 1
const nowIso = () => new Date().toISOString()

function logAudit(
  u: T.User,
  entity: string,
  entityId: string,
  animalId: string | null,
  action: T.AuditEntry['action'],
  summary: string,
) {
  audit.unshift({
    id: `au-${audit.length + 1}`,
    at: nowIso(),
    user: u.full_name,
    role: u.role,
    entity,
    entity_id: entityId,
    animal_id: animalId,
    action,
    summary,
  })
}

function requireAnimal(id: string): Raw {
  const a = byId.get(id)
  if (!a) throw new HttpError(404, 'not_found', 'Животное не найдено')
  return a
}

function validateDate(d: string | undefined, a: Raw, field = 'date') {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d))
    throw new HttpError(422, 'validation', 'Проверьте поля', { [field]: 'Укажите дату' })
  if (d > asOf())
    throw new HttpError(422, 'validation', 'Проверьте поля', {
      [field]: `Дата позже текущей даты данных (${fmtDate(asOf())})`,
    })
  if (a.birth_date && d < a.birth_date)
    throw new HttpError(422, 'validation', 'Проверьте поля', {
      [field]: `Дата раньше даты рождения животного (${fmtDate(a.birth_date)})`,
    })
}

/** Undo support: snapshot of the animal + state taken before each manual event. */
const undo = new Map<string, { animal: Raw; state: Raw; gaps: Raw; type: string; calfId?: string | null }>()

function createEvent(u: T.User, animalId: string, type: T.NewEventType, body: Raw): T.EventCreated {
  const before = byId.get(animalId)
    ? {
        animal: structuredClone(byId.get(animalId)),
        state: structuredClone(db.states[animalId] ?? null),
        gaps: structuredClone(db.gaps[animalId] ?? []),
      }
    : null
  const out = createEventInner(u, animalId, type, body)
  if (before) undo.set(out.id, { ...before, type, calfId: out.calf_id })
  return out
}

function createEventInner(u: T.User, animalId: string, type: T.NewEventType, body: Raw): T.EventCreated {
  const a = requireAnimal(animalId)
  if (a.status !== 'in_herd' && type !== 'disposal')
    throw new HttpError(409, 'not_in_herd', 'Животное выбыло — новые события не вносятся')
  validateDate(body.date, a)
  const base = {
    animal_id: a.id,
    date: body.date,
    source: null,
    match: 'manual',
    created_at: nowIso(),
    created_by: u.full_name,
  }
  const s = (db.states[a.id] ??= { group: a.current_group, phys: 'young', lactation_no: 0, alarms: [] })
  const id = `${type}-new-${seq++}`
  switch (type) {
    case 'insemination': {
      need(u, 'repro:write', 'зоотехнику')
      if (a.sex !== 'female')
        throw new HttpError(422, 'validation', 'Проверьте поля', {
          animal_id: 'Осеменение вносится только для тёлок и коров',
        })
      const bull = bullById.get(body.bull_id)
      if (!bull)
        throw new HttpError(422, 'validation', 'Проверьте поля', { bull_id: 'Выберите быка из справочника' })
      const e = {
        ...base,
        id,
        type: 'insemination',
        bull_id: bull.id,
        sexed: !!body.sexed,
        technician: body.technician || u.full_name,
        heat_detection: body.heat_detection ?? 'observation',
        check_date: null,
        check_result: null,
      }
      db.events.insemination.push(e)
      indexEvent('insemination', e)
      const prev = s.repro
      s.repro = {
        state: 'inseminated',
        since: body.date,
        days: daysBetween(body.date, asOf()),
        attempts: (prev?.attempts ?? 0) + 1,
        consecutive_open: prev?.consecutive_open ?? 0,
      }
      s.phys = 'inseminated'
      logAudit(u, 'insemination', id, a.id, 'create', `Осеменение, бык ${bull.name}`)
      return { id, animal_id: a.id, message: `Осеменение записано · ${a.inv ?? ''}` }
    }
    case 'pregnancy-check': {
      need(u, 'repro:write', 'зоотехнику')
      const last = ev(a.id, 'insemination')
        .filter((e) => e.date <= body.date)
        .at(-1)
      if (!last)
        throw new HttpError(422, 'validation', 'Проверьте поля', { date: 'Нет осеменения до этой даты' })
      last.check_date = body.date
      last.check_result = body.result
      const prev = s.repro ?? { attempts: 1, consecutive_open: 0 }
      s.repro =
        body.result === 'pregnant'
          ? {
              state: 'pregnant',
              since: last.date,
              days: daysBetween(last.date, asOf()),
              expected_calving: addDays(last.date, db.meta.config.gestation_days),
              attempts: prev.attempts,
              consecutive_open: 0,
            }
          : {
              state: 'open',
              since: body.date,
              attempts: prev.attempts,
              consecutive_open: (prev.consecutive_open ?? 0) + 1,
            }
      s.phys = body.result
      logAudit(
        u,
        'pregnancy_check',
        last.id,
        a.id,
        'update',
        `УЗИ: ${body.result === 'pregnant' ? 'стельная' : 'яловая'}`,
      )
      return {
        id: last.id,
        animal_id: a.id,
        message: `УЗИ записано · ${body.result === 'pregnant' ? 'стельная' : 'яловая'}`,
      }
    }
    case 'calving': {
      need(u, 'calvings:write', 'зоотехнику и оператору')
      if (a.sex !== 'female')
        throw new HttpError(422, 'validation', 'Проверьте поля', {
          animal_id: 'Отёл вносится только для коров и нетелей',
        })
      const no = (s.lactation_no ?? 0) + 1
      let calfId: string | null = null
      if (body.calf_alive !== false) {
        calfId = `m${seq++}`
        const calf = {
          id: calfId,
          inv: body.calf_inv ? Number(body.calf_inv) : null,
          inzh: null,
          name: String(body.calf_name ?? '').trim() || null,
          sex: body.calf_sex,
          breed: a.breed,
          birth_date: body.date,
          origin: 'own',
          origin_country: null,
          foreign_id: null,
          arrival_date: null,
          dam_id: a.id,
          dam_raw: a.inv,
          sire_bull_id: null,
          status: 'in_herd',
          current_group: 'Профилакторий',
          created_from: 'manual',
          weight_kg: body.calf_weight ? Number(body.calf_weight) : null,
          source: null,
        }
        db.animals.push(calf)
        byId.set(calfId, calf)
        if (calf.inv) invIndex.set(calf.inv, [...(invIndex.get(calf.inv) ?? []), calfId])
        offspring.set(a.id, [...(offspring.get(a.id) ?? []), calfId])
        db.states[calfId] = { group: 'Профилакторий', phys: 'calf', lactation_no: 0, alarms: [] }
        db.gaps[calfId] = [{ code: 'no_inzh', text: 'Нет ИНЖ — присвойте бирку' }]
      }
      const e = {
        ...base,
        id,
        type: 'calving',
        lactation_no: no,
        ease: body.ease ?? 'easy',
        twins: false,
        retained_placenta: false,
        calves: [
          {
            animal_id: calfId,
            inv: body.calf_inv ? Number(body.calf_inv) : null,
            sex: body.calf_sex,
            weight_kg: body.calf_weight ? Number(body.calf_weight) : null,
            alive: body.calf_alive !== false,
          },
        ],
      }
      db.events.calving.push(e)
      indexEvent('calving', e)
      Object.assign(s, {
        lactation_no: no,
        dim: daysBetween(body.date, asOf()),
        repro: null,
        phys: 'open',
        group: 'Новотельные',
      })
      logAudit(u, 'calving', id, a.id, 'create', `Отёл, лактация ${no}`)
      return {
        id,
        animal_id: a.id,
        calf_id: calfId,
        message: `Отёл записан · лактация ${no}${calfId ? ' · телёнок создан' : ''}`,
      }
    }
    case 'treatment': {
      need(u, 'vet:write', 'ветврачу')
      if (!body.diagnosis || !body.drug)
        throw new HttpError(422, 'validation', 'Проверьте поля', {
          ...(body.diagnosis ? {} : { diagnosis: 'Укажите диагноз' }),
          ...(body.drug ? {} : { drug: 'Укажите препарат' }),
        })
      const course = Number(body.course_days ?? 0)
      const wd = Number(body.milk_withdrawal_days ?? 0)
      const ok = addDays(body.date, course + wd)
      const e = {
        ...base,
        id,
        type: 'treatment',
        diagnosis: body.diagnosis,
        diagnosis_raw: body.diagnosis,
        category: 'other',
        drug: body.drug,
        dose: body.dose ?? null,
        route: body.route ?? null,
        course_days: course,
        milk_withdrawal_days: wd,
        milk_ok_from: ok,
        vet: u.full_name,
      }
      db.events.treatment.push(e)
      indexEvent('treatment', e)
      if (wd > 0 && ok > asOf())
        s.milk_withhold = { until: ok, drug: body.drug, diagnosis: body.diagnosis, treatment_id: id }
      if (addDays(body.date, course) > asOf()) s.on_treatment = true
      logAudit(u, 'treatment', id, a.id, 'create', `Лечение: ${body.diagnosis}, ${body.drug}`)
      return {
        id,
        animal_id: a.id,
        milk_ok_from: wd > 0 ? ok : null,
        message:
          wd > 0
            ? `Лечение записано · для ${a.inv ?? ''} молоко не сдавать до ${fmtDate(ok).slice(0, 5)}`
            : 'Лечение записано',
      }
    }
    case 'vet-procedure': {
      need(u, 'vet:write', 'ветврачу')
      const e = {
        ...base,
        id,
        type: 'vet_procedure',
        procedure: body.procedure,
        code: 'other',
        kind: body.kind ?? 'test',
        product: body.product ?? null,
        batch_no: body.batch_no ?? null,
        result: body.result ?? null,
      }
      db.events.vet_procedure.push(e)
      indexEvent('vet_procedure', e)
      logAudit(u, 'vet_procedure', id, a.id, 'create', body.procedure)
      return { id, animal_id: a.id, message: `${body.procedure} записано` }
    }
    case 'movement': {
      need(u, 'movements:write', 'зоотехнику и оператору')
      if (!groupKind.has(body.to_group))
        throw new HttpError(422, 'validation', 'Проверьте поля', { to_group: 'Выберите группу' })
      if (body.to_group === s.group)
        throw new HttpError(422, 'validation', 'Проверьте поля', { to_group: 'Животное уже в этой группе' })
      const e = {
        ...base,
        id,
        type: 'movement',
        from_group: s.group ?? null,
        to_group: body.to_group,
        reason: body.reason ?? null,
        inferred: false,
      }
      db.events.movement.push(e)
      indexEvent('movement', e)
      s.group = body.to_group
      a.current_group = body.to_group
      logAudit(u, 'movement', id, a.id, 'create', `Перевод: ${e.from_group ?? '—'} → ${body.to_group}`)
      return { id, animal_id: a.id, message: `Переведена в «${body.to_group}»` }
    }
    case 'disposal': {
      need(u, 'disposal:write', 'руководителю')
      if (a.status !== 'in_herd') throw new HttpError(409, 'not_in_herd', 'Животное уже выбыло')
      const e = {
        ...base,
        id,
        type: 'disposal',
        kind: body.kind,
        reason: body.reason ?? null,
        live_weight_kg: body.live_weight_kg ? Number(body.live_weight_kg) : null,
        act_no: body.act_no ?? null,
      }
      db.events.disposal.push(e)
      indexEvent('disposal', e)
      a.status =
        body.kind === 'death'
          ? 'died'
          : body.kind === 'sale' || body.kind === 'breeding_sale'
            ? 'sold'
            : body.kind === 'other'
              ? 'disposed'
              : 'culled'
      a.disposal_date = body.date
      s.phys = 'disposed'
      logAudit(u, 'disposal', id, a.id, 'create', `Выбытие: ${DISPOSAL_KIND[body.kind]}`)
      return { id, animal_id: a.id, message: 'Выбытие оформлено' }
    }
  }
  throw new HttpError(404, 'not_found', 'Неизвестный тип события')
}

// ------------------------------------------------------------------ router

type Handler = (ctx: {
  req: IncomingMessage
  params: Record<string, string>
  query: URLSearchParams
  body: Raw
}) => unknown
const routes: { method: string; re: RegExp; keys: string[]; fn: Handler }[] = []

function route(method: string, pattern: string, fn: Handler) {
  const keys: string[] = []
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$')
  routes.push({ method, re, keys, fn })
}

const meOf = (u: T.User): T.Me => ({ user: strip(u), permissions: PERMISSIONS[u.role], as_of_date: asOf() })
const strip = (u: T.User & { password?: string }): T.User => ({
  id: u.id,
  login: u.login,
  full_name: u.full_name,
  role: u.role,
  active: u.active,
})

const loginAttempts = new Map<string, number[]>()

route('POST', '/auth/login', ({ req, body }) => {
  const ip = req.socket.remoteAddress ?? ''
  const recent = (loginAttempts.get(ip) ?? []).filter((t) => Date.now() - t < 60_000)
  if (recent.length >= 20)
    throw new HttpError(429, 'rate_limited', 'Слишком много попыток входа, подождите минуту')
  loginAttempts.set(ip, [...recent, Date.now()])
  const u = users.find(
    (x) =>
      x.login ===
      String(body?.login ?? '')
        .trim()
        .toLowerCase(),
  )
  if (!u || u.password !== body?.password)
    throw new HttpError(401, 'bad_credentials', 'Неверный логин или пароль')
  if (!u.active) throw new HttpError(403, 'inactive', 'Учётная запись отключена руководителем')
  const sid = crypto.randomBytes(16).toString('hex')
  sessions.set(sid, u.id)
  return { __cookie: `boviid_sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200`, body: meOf(u) }
})
route('POST', '/auth/logout', () => ({
  __cookie: 'boviid_sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0',
  body: { ok: true },
}))
route('GET', '/auth/me', ({ req }) => meOf(currentUser(req)))
route('GET', '/auth/demo-accounts', () =>
  users.map((u) => ({ login: u.login, password: u.password, full_name: u.full_name, role: u.role })),
)

route('GET', '/search', ({ req, query }) => {
  currentUser(req)
  const q = (query.get('q') ?? '').trim()
  if (!q) return []
  const hits: T.SearchHit[] = []
  const push = (a: Raw, matched: T.SearchHit['matched']) => {
    if (!hits.some((h) => h.id === a.id))
      hits.push({
        id: a.id,
        inv: a.inv,
        inzh: a.inzh,
        name: a.name,
        group: a.status === 'in_herd' ? (db.states[a.id]?.group ?? null) : null,
        status: a.status,
        matched,
      })
  }
  const compact = q.replace(/\s+/g, '').toUpperCase()
  const inzhQ = compact.startsWith('T') ? 'KZ' + compact : compact
  const order = (x: Raw, y: Raw) => (x.status === 'in_herd' ? 0 : 1) - (y.status === 'in_herd' ? 0 : 1)
  if (/^\d{1,6}$/.test(q)) {
    db.animals
      .filter((a) => a.inv != null && String(a.inv).startsWith(q))
      .sort((x, y) => String(x.inv).length - String(y.inv).length || order(x, y))
      .slice(0, 10)
      .forEach((a) => push(a, 'inv'))
  }
  if (/^(KZT?|T)?\d{3,}$/.test(inzhQ) || /^KZ/.test(inzhQ)) {
    db.animals
      .filter((a) => a.inzh && (a.inzh.includes(inzhQ) || a.inzh.endsWith(compact.replace(/^\D+/, ''))))
      .sort(order)
      .slice(0, 10)
      .forEach((a) => push(a, 'inzh'))
  }
  if (/[a-zа-яёәғқңөұүһі]/i.test(q)) {
    const ql = q.toLocaleLowerCase('ru')
    db.animals
      .filter((a) => a.name && String(a.name).toLocaleLowerCase('ru').startsWith(ql))
      .sort(order)
      .slice(0, 10)
      .forEach((a) => push(a, 'name'))
  }
  return hits.slice(0, 10)
})

function filterAnimals(query: URLSearchParams): Raw[] {
  const status = query.get('status') ?? 'in_herd'
  const group = query.get('group')
  const sex = query.get('sex')
  const phys = query.get('phys')
  const gaps = query.get('gaps')
  const milk = query.get('milk_withhold')
  const alarm = query.get('alarm')
  const gap = query.get('gap')
  return db.animals.filter((a) => {
    const s = db.states[a.id] ?? {}
    if (status === 'in_herd' && a.status !== 'in_herd') return false
    if (status === 'disposed' && a.status === 'in_herd') return false
    if (group && s.group !== group) return false
    if (sex && a.sex !== sex) return false
    if (phys === 'on_treatment' ? !(s.on_treatment || s.milk_withhold) : phys && s.phys !== phys) return false
    if (gaps === '1' && !(db.gaps[a.id] ?? []).length) return false
    if (gap && !(db.gaps[a.id] ?? []).some((g) => g.code === gap)) return false
    if (milk === '1' && !s.milk_withhold) return false
    if (alarm === '1' && !(s.alarms ?? []).length) return false
    return true
  })
}

const SORTS: Record<string, (a: T.AnimalListItem) => string | number> = {
  inv: (a) => a.inv ?? 0,
  name: (a) => a.name ?? '',
  birth_date: (a) => a.birth_date ?? '',
  group: (a) => groupSort.get(a.group ?? '') ?? 99,
  dim: (a) => a.dim ?? -1,
  last_milk_kg: (a) => a.last_milk_kg ?? -1,
  gaps_count: (a) => a.gaps_count,
}

function paged<X>(items: X[], query: URLSearchParams): T.Page<X> {
  const limit = Math.min(200, Number(query.get('limit') ?? 50))
  const offset = Number(query.get('offset') ?? 0)
  return { items: items.slice(offset, offset + limit), total: items.length, limit, offset }
}

route('GET', '/animals', ({ req, query }) => {
  currentUser(req)
  const items = filterAnimals(query).map(listItem)
  const sort = query.get('sort') ?? 'inv'
  const dir = query.get('dir') === 'desc' ? -1 : 1
  const key = SORTS[sort] ?? SORTS.inv
  items.sort((x, y) => {
    const a = key(x)
    const b = key(y)
    return (
      (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'ru')) *
      dir
    )
  })
  return paged(items, query)
})
route('GET', '/animals/:id', ({ req, params }) => detail(requireAnimal(params.id), currentUser(req)))
route('GET', '/animals/:id/timeline', ({ req, params, query }) => {
  const types = query.get('types')
  return timeline(requireAnimal(params.id), currentUser(req), types ? types.split(',') : null)
})
route('GET', '/animals/:id/lactations', ({ req, params }) => {
  currentUser(req)
  const a = requireAnimal(params.id)
  return (lacByAnimal.get(a.id) ?? [])
    .map(
      (l): T.Lactation => ({
        id: l.id,
        number: l.number,
        start_date: l.start_date,
        end_date: l.end_date,
        days: l.days,
        yield_305: l.yield_305,
        complete_305: l.complete_305,
        peak_kg: l.peak_kg,
        avg_fat: l.avg_fat,
        avg_protein: l.avg_protein,
        tests: ev(a.id, 'milk_test')
          .filter((t) => t.date >= l.start_date && (!l.end_date || t.date < l.end_date))
          .map((t) => ({
            date: t.date,
            dim: daysBetween(l.start_date, t.date),
            milk_kg: t.milk_kg,
            fat_pct: t.fat_pct,
            protein_pct: t.protein_pct,
            scc_k: t.scc_k,
            suspect: t.suspect,
          })),
      }),
    )
    .sort((x, y) => y.number - x.number)
})
route('GET', '/animals/:id/reproduction', ({ req, params }) => {
  need(currentUser(req), 'repro:read', 'зоотехнику, ветврачу и руководителю')
  const a = requireAnimal(params.id)
  return {
    inseminations: ev(a.id, 'insemination')
      .map(
        (e): T.Insemination => ({
          id: e.id,
          date: e.date,
          bull: e.bull_id ? (bullById.get(e.bull_id)?.name ?? null) : (e.bull_raw ?? null),
          bull_code: e.bull_id,
          sexed: e.sexed,
          technician: e.technician,
          heat_detection: e.heat_detection,
          check_date: e.check_date,
          check_result: e.check_result,
          source: src(e),
        }),
      )
      .reverse(),
    calvings: ev(a.id, 'calving')
      .map(
        (e): T.Calving => ({
          id: e.id,
          date: e.date,
          lactation_no: e.lactation_no,
          ease: e.ease,
          twins: e.twins,
          retained_placenta: e.retained_placenta,
          calves: e.calves,
          source: src(e),
        }),
      )
      .reverse(),
  }
})
route('GET', '/animals/:id/calvings', ({ req, params }) => {
  currentUser(req)
  const a = requireAnimal(params.id)
  return ev(a.id, 'calving')
    .map(
      (e): T.Calving => ({
        id: e.id,
        date: e.date,
        lactation_no: e.lactation_no,
        ease: e.ease,
        twins: e.twins,
        retained_placenta: e.retained_placenta,
        calves: e.calves,
        source: src(e),
      }),
    )
    .reverse()
})
route('GET', '/animals/:id/health', ({ req, params }) => {
  const u = currentUser(req)
  need(u, 'vet:read', 'ветврачу, зоотехнику и руководителю')
  const a = requireAnimal(params.id)
  return {
    treatments: ev(a.id, 'treatment')
      .map(
        (e): T.Treatment => ({
          id: e.id,
          date: e.date,
          diagnosis: e.diagnosis,
          diagnosis_raw: e.diagnosis_raw,
          category: e.category,
          drug: e.drug,
          dose: e.dose,
          route: e.route,
          course_days: e.course_days,
          milk_withdrawal_days: e.milk_withdrawal_days,
          milk_ok_from: e.milk_ok_from,
          vet: e.vet,
          match: e.match ?? 'exact',
          source: src(e),
        }),
      )
      .reverse(),
    procedures: ev(a.id, 'vet_procedure').map(procDto).reverse(),
  }
})
const procDto = (e: Raw): T.VetProcedure => ({
  id: e.id,
  date: e.date,
  procedure: e.procedure,
  code: e.code,
  kind: e.kind,
  product: e.product,
  batch_no: e.batch_no != null ? String(e.batch_no) : null,
  result: e.result,
  source: src(e),
})
route('GET', '/animals/:id/movements', ({ req, params }) => {
  currentUser(req)
  return ev(requireAnimal(params.id).id, 'movement')
    .map(
      (e): T.Movement => ({
        id: e.id,
        date: e.date,
        from_group: e.from_group,
        to_group: e.to_group,
        reason: e.reason,
        inferred: e.inferred,
        source: src(e),
      }),
    )
    .reverse()
})
route('GET', '/animals/:id/offspring', ({ req, params }) => {
  currentUser(req)
  return (offspring.get(requireAnimal(params.id).id) ?? [])
    .map((id) => byId.get(id))
    .map(
      (o): T.Offspring => ({
        id: o.id,
        inv: o.inv,
        name: o.name,
        sex: o.sex,
        birth_date: o.birth_date,
        status: o.status,
      }),
    )
    .sort((x, y) => cmp(y.birth_date, x.birth_date))
})
route('GET', '/animals/:id/changelog', ({ req, params }) =>
  changeLog(requireAnimal(params.id), currentUser(req)),
)
route('GET', '/animals/:id/certificate', ({ req, params }) => {
  const u = currentUser(req)
  const a = requireAnimal(params.id)
  const procs = ev(a.id, 'vet_procedure').map(procDto)
  const from = addDays(asOf(), -365)
  const lacs = lacByAnimal.get(a.id) ?? []
  const done = lacs.filter((l) => l.yield_305 != null && l.complete_305)
  const token = [...publicLinks.entries()].find(([, id]) => id === a.id)?.[0] ?? null
  const cert: T.Certificate = {
    generated_at: nowIso(),
    animal: detail(a, { ...u, role: 'manager' }),
    tests: procs.filter((p) => p.kind === 'test').reverse(),
    vaccinations: procs.filter((p) => p.kind === 'vaccination').reverse(),
    diseases_12m: ev(a.id, 'treatment')
      .filter((t) => t.date >= from)
      .map((e) => ({
        id: e.id,
        date: e.date,
        diagnosis: e.diagnosis,
        diagnosis_raw: e.diagnosis_raw,
        category: e.category,
        drug: e.drug,
        dose: e.dose,
        route: e.route,
        course_days: e.course_days,
        milk_withdrawal_days: e.milk_withdrawal_days,
        milk_ok_from: e.milk_ok_from,
        vet: e.vet,
        match: e.match ?? 'exact',
        source: src(e),
      }))
      .reverse(),
    calvings: ev(a.id, 'calving')
      .map((e) => ({
        id: e.id,
        date: e.date,
        lactation_no: e.lactation_no,
        ease: e.ease,
        twins: e.twins,
        retained_placenta: e.retained_placenta,
        calves: e.calves,
        source: src(e),
      }))
      .reverse(),
    productivity: {
      lactations: lacs.length,
      avg_305: done.length ? Math.round(done.reduce((s, l) => s + l.yield_305, 0) / done.length) : null,
      last_305: done.at(-1)?.yield_305 ?? null,
    },
    public_token: token,
  }
  return cert
})
route('POST', '/animals/:id/public-link', ({ req, params }) => {
  const u = currentUser(req)
  const a = requireAnimal(params.id)
  for (const [t, id] of publicLinks) if (id === a.id) return { token: t }
  const token = crypto.randomBytes(16).toString('base64url')
  publicLinks.set(token, a.id)
  logAudit(u, 'public_link', token.slice(0, 6), a.id, 'create', 'Выпущена ссылка проверки (QR)')
  return { token }
})
route('DELETE', '/animals/:id/public-link', ({ req, params }) => {
  const u = currentUser(req)
  for (const [t, id] of publicLinks) if (id === params.id) publicLinks.delete(t)
  logAudit(u, 'public_link', params.id, params.id, 'delete', 'Ссылка проверки отозвана')
  return { ok: true }
})
route('GET', '/public/verify/:token', ({ params }) => {
  const id = publicLinks.get(params.token)
  if (!id) throw new HttpError(404, 'not_found', 'Ссылка недействительна или отозвана')
  const a = byId.get(id)
  const dam = a.dam_id ? byId.get(a.dam_id) : null
  const sire = a.sire_bull_id ? bullById.get(a.sire_bull_id) : null
  const from = addDays(asOf(), -365)
  const res: T.PublicVerify = {
    inzh: a.inzh,
    inv: a.inv,
    sex: a.sex,
    breed: a.breed,
    birth_date: a.birth_date,
    status: a.status,
    dam: dam ? [dam.inzh ?? `инв. № ${dam.inv}`, dam.name].filter(Boolean).join(' · ') : null,
    sire: sire ? `${sire.name} (${sire.code})` : null,
    procedures_12m: ev(a.id, 'vet_procedure')
      .filter((p) => p.date >= from)
      .map((p) => ({
        date: p.date,
        procedure: p.procedure,
        result: p.result,
        batch_no: p.batch_no != null ? String(p.batch_no) : null,
      }))
      .reverse(),
    generated_at: nowIso(),
  }
  return res
})

const EVENT_PATHS: Record<T.NewEventType, string> = {
  insemination: 'inseminations',
  'pregnancy-check': 'pregnancy-checks',
  calving: 'calvings',
  treatment: 'treatments',
  'vet-procedure': 'vet-procedures',
  movement: 'movements',
  disposal: 'disposal',
}
for (const [type, p] of Object.entries(EVENT_PATHS) as [T.NewEventType, string][]) {
  route('POST', `/animals/:id/${p}`, ({ req, params, body }) =>
    createEvent(currentUser(req), params.id, type, body),
  )
}
route('DELETE', '/events/:id', ({ req, params }) => {
  const u = currentUser(req)
  const snap = undo.get(params.id)
  if (!snap) throw new HttpError(404, 'not_found', 'Отменить можно только только что внесённую запись')
  const id = snap.animal.id
  for (const [type, list] of Object.entries(db.events)) {
    const i = list.findIndex((e) => e.id === params.id && e.source == null)
    if (i >= 0) {
      list.splice(i, 1)
      const m = evByAnimal.get(id)?.get(type)
      if (m)
        m.splice(
          m.findIndex((e) => e.id === params.id),
          1,
        )
    }
  }
  if (snap.type === 'pregnancy-check') {
    const ins = ev(id, 'insemination').find((e) => e.id === params.id)
    if (ins) Object.assign(ins, { check_date: null, check_result: null })
  }
  if (snap.calfId) {
    db.animals.splice(
      db.animals.findIndex((x) => x.id === snap.calfId),
      1,
    )
    byId.delete(snap.calfId)
    offspring.set(
      id,
      (offspring.get(id) ?? []).filter((x) => x !== snap.calfId),
    )
  }
  Object.assign(byId.get(id), snap.animal)
  db.states[id] = snap.state
  db.gaps[id] = snap.gaps
  undo.delete(params.id)
  logAudit(u, 'event', params.id, id, 'delete', 'Запись отменена')
  return { ok: true, animal_id: id }
})
route('POST', '/vet-procedures/bulk', ({ req, body }) => {
  const u = currentUser(req)
  need(u, 'vet:write', 'ветврачу')
  const ids: string[] = body.group
    ? db.animals
        .filter((a) => a.status === 'in_herd' && db.states[a.id]?.group === body.group)
        .map((a) => a.id)
    : (body.animal_ids ?? [])
  if (!ids.length)
    throw new HttpError(422, 'validation', 'Проверьте поля', { group: 'В группе нет животных' })
  for (const id of ids) createEvent(u, id, 'vet-procedure', body)
  return { count: ids.length, message: `${body.procedure}: записано на ${ids.length} гол.` }
})

route('GET', '/herd/summary', ({ req }) => (currentUser(req), herdSummary()))
route('GET', '/herd/gaps', ({ req, query }) => {
  currentUser(req)
  const live = db.animals.filter((a) => a.status === 'in_herd')
  const counts = new Map<T.GapCode, number>()
  for (const a of live)
    for (const c of new Set((db.gaps[a.id] ?? []).map((g) => g.code))) counts.set(c, (counts.get(c) ?? 0) + 1)
  const code = query.get('code') as T.GapCode | null
  const items = live
    .filter((a) => (db.gaps[a.id] ?? []).length && (!code || db.gaps[a.id].some((g) => g.code === code)))
    .map((a): T.GapAnimal => ({ ...listItem(a), gaps: db.gaps[a.id] }))
    .sort((x, y) => y.gaps.length - x.gaps.length || (x.inv ?? 0) - (y.inv ?? 0))
  return {
    total: live.filter((a) => (db.gaps[a.id] ?? []).length).length,
    codes: (Object.keys(GAP_TITLE) as T.GapCode[])
      .map((c) => ({ code: c, title: GAP_TITLE[c], count: counts.get(c) ?? 0 }))
      .filter((c) => c.count > 0)
      .sort((a, b) => b.count - a.count),
    page: paged(items, query),
  }
})
// ------------------------------------------------------------------ analytics

/** Wilson 95% interval — honest uncertainty for small samples. */
function wilson(k: number, n: number): [number, number] {
  if (!n) return [0, 0]
  const z = 1.96
  const p = k / n
  const d = 1 + (z * z) / n
  const c = (p + (z * z) / (2 * n)) / d
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d
  return [Math.max(0, c - h), Math.min(1, c + h)]
}

let attemptNo: Map<string, number> | null = null
function attempts() {
  if (attemptNo) return attemptNo
  attemptNo = new Map()
  for (const [aid, m] of evByAnimal) {
    const calv = (m.get('calving') ?? []).map((c) => c.date)
    let n = 0
    let lastCalv = ''
    for (const e of m.get('insemination') ?? []) {
      const c = calv.filter((d) => d <= e.date).at(-1) ?? ''
      if (c !== lastCalv) {
        n = 0
        lastCalv = c
      }
      n += 1
      attemptNo.set(e.id, n)
    }
    void aid
  }
  return attemptNo
}

route('GET', '/analytics/reproduction', ({ req, query }) => {
  need(currentUser(req), 'repro:read', 'зоотехнику, ветврачу и руководителю')
  const period = query.get('period') === 'all' ? 'all' : '12m'
  const from = period === 'all' ? '0000' : addDays(asOf(), -365)
  const att = attempts()
  // archived (disposed) animals stay out of analytics, as in the Go API
  const rows = db.events.insemination.filter(
    (e) => e.check_result && e.date >= from && byId.get(e.animal_id)?.status === 'in_herd',
  )
  const herdK = rows.filter((e) => e.check_result === 'pregnant').length
  const herd = rows.length ? herdK / rows.length : 0
  const group = (
    keyOf: (e: Raw) => string | null,
    label: (k: string) => string,
    extra?: (k: string) => string | null,
  ): T.ReproStat[] => {
    const m = new Map<string, { n: number; k: number }>()
    for (const e of rows) {
      const key = keyOf(e)
      if (!key) continue
      const x = m.get(key) ?? { n: 0, k: 0 }
      x.n++
      if (e.check_result === 'pregnant') x.k++
      m.set(key, x)
    }
    return [...m.entries()]
      .map(([key, x]) => {
        const [lo, hi] = wilson(x.k, x.n)
        return {
          key,
          label: label(key),
          sub: extra?.(key) ?? null,
          n: x.n,
          pregnant: x.k,
          rate: x.k / x.n,
          ci_low: lo,
          ci_high: hi,
          small: x.n < 30,
        }
      })
      .sort((a, b) => b.rate - a.rate)
  }
  const res: T.ReproAnalytics = {
    as_of: asOf(),
    period,
    total: rows.length,
    pregnant: herdK,
    herd_rate: herd,
    by_bull: group(
      (e) => e.bull_id,
      (k) => bullById.get(k)?.name ?? k,
      (k) => {
        const b = bullById.get(k)
        return b ? `${b.code} · ${b.breed}${b.country ? ` · ${b.country}` : ''}` : null
      },
    ),
    by_technician: group(
      (e) => e.technician,
      (k) => k,
    ),
    by_detection: group(
      (e) => e.heat_detection,
      (k) => (k === 'synchronization' ? 'Синхронизация' : 'Наблюдение (по охоте)'),
    ),
    by_attempt: group(
      (e) => {
        const n = att.get(e.id) ?? 1
        return n >= 4 ? '4' : String(n)
      },
      (k) => (k === '4' ? '4-я и далее' : `${k}-я попытка`),
    ).sort((a, b) => a.key.localeCompare(b.key)),
    by_sexed: group(
      (e) => (e.sexed ? 'sexed' : 'conv'),
      (k) => (k === 'sexed' ? 'Сексированное семя' : 'Обычное семя'),
    ),
  }
  return res
})

// Predictions are served by the ML service (docs/ML.md): set ML_SERVICE_URL and
// ML_SERVICE_TOKEN before `npm run dev:mock`. Without it the mock honestly reports
// that no model is connected — it never computes or invents scores.
const ML_URL = (process.env.ML_SERVICE_URL ?? '').replace(/\/+$/, '')
const ML_TOKEN = process.env.ML_SERVICE_TOKEN ?? ''
const ML_UNAVAILABLE = () =>
  new HttpError(502, 'prediction_unavailable', 'Сервис прогнозов недоступен. Повторите позже')

async function ml(pathname: string, body?: unknown): Promise<{ status: number; json: Raw }> {
  if (!ML_URL) return { status: 503, json: { code: 'model_not_ready' } }
  try {
    const res = await fetch(ML_URL + pathname, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${ML_TOKEN}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })
    return { status: res.status, json: await res.json().catch(() => null) }
  } catch {
    throw ML_UNAVAILABLE()
  }
}

/** Same snapshot the Go API sends: the animal and its stored events up to the as-of date. */
function conceptionRequest(a: Raw, plan: Record<string, unknown>) {
  const events = ['insemination', 'calving', 'milk_test', 'treatment'].flatMap((type) =>
    ev(a.id, type)
      .filter((e) => e.date && e.date <= asOf())
      .map((e) => ({
        id: String(e.id),
        animal_id: a.id,
        type,
        event_date: e.date,
        payload: e,
        review_required: e.match === 'inferred',
      })),
  )
  return {
    contract_version: 1,
    as_of: asOf(),
    animal: {
      id: a.id,
      birth_date: a.birth_date ?? null,
      arrival_date: a.arrival_date ?? null,
      breed: a.breed ?? null,
    },
    plan,
    events,
  }
}

const toPrediction = (p: Raw): T.Prediction => ({
  score: p.score,
  herd_avg: p.herd_avg,
  factors: (p.factors ?? []).map((f: Raw) => ({ text: f.text, delta_pp: f.delta_pp })),
  model: p.model,
  model_version: p.model_version,
  computed_at: p.computed_at,
})

route('GET', '/animals/:id/predictions', async ({ req, params }) => {
  need(currentUser(req), 'repro:read', 'зоотехнику, ветврачу и руководителю')
  const a = requireAnimal(params.id)
  const notReady: T.Predictions = { models_ready: false, conception: null, cull_risk_90d: null }
  if (a.sex !== 'female' || a.status !== 'in_herd' || db.states[a.id]?.phys === 'pregnant') {
    const reg = await ml('/v1/models')
    const ready =
      reg.status === 200 &&
      (reg.json?.models ?? []).some((m: Raw) => m.model === 'conception' && m.ready_for_live_predictions)
    const cull = herdCache.rows.get(a.id)?.cull_risk_90d
    return { ...notReady, models_ready: ready || !!cull, cull_risk_90d: cull ? toPrediction(cull) : null }
  }
  const r = await ml('/v1/predict/conception', conceptionRequest(a, { date: asOf() }))
  const cull = herdCache.rows.get(a.id)?.cull_risk_90d
  if (r.status === 200)
    return {
      models_ready: true,
      conception: toPrediction(r.json),
      cull_risk_90d: cull ? toPrediction(cull) : null,
    }
  if (r.status === 503 && r.json?.code === 'model_not_ready') return notReady
  if (r.status === 422) return { ...notReady, models_ready: true }
  throw ML_UNAVAILABLE()
})
route('POST', '/predict/insemination', async ({ req, body }) => {
  need(currentUser(req), 'repro:read', 'зоотехнику, ветврачу и руководителю')
  if (!body?.animal_id || !body?.bull_id || !body?.date)
    throw new HttpError(422, 'validation', 'Выберите животное, быка и дату')
  const animal = requireAnimal(body.animal_id)
  if (animal.sex !== 'female' || animal.status !== 'in_herd')
    throw new HttpError(422, 'invalid_state', 'Прогноз доступен для самки в стаде')
  validateDate(body.date, animal)
  const bull = bullById.get(body.bull_id)
  if (!bull) throw new HttpError(404, 'not_found', 'Бык не найден')
  if (
    body.heat_detection != null &&
    body.heat_detection !== 'observation' &&
    body.heat_detection !== 'synchronization'
  )
    throw new HttpError(422, 'validation', 'Проверьте способ выявления охоты')
  const plan = {
    date: body.date,
    bull_code: bull.code || undefined,
    bull_name: bull.name || undefined,
    sexed: typeof body.sexed === 'boolean' ? body.sexed : undefined,
    technician: typeof body.technician === 'string' && body.technician ? body.technician : undefined,
    heat_detection: body.heat_detection ?? undefined,
  }
  const r = await ml('/v1/predict/conception', conceptionRequest(animal, plan))
  if (r.status === 200) return toPrediction(r.json)
  if (r.status === 503 && r.json?.code === 'model_not_ready')
    throw new HttpError(503, 'model_not_ready', 'Модель ещё не обучена')
  if (r.status === 422)
    throw new HttpError(422, 'validation', 'Для этой даты или истории животного прогноз недоступен', {
      date: 'Модель проверена для осеменений с 01.01.2026',
    })
  throw ML_UNAVAILABLE()
})

route('GET', '/ml/models', async ({ req }) => {
  currentUser(req)
  const r = await ml('/v1/models')
  if (!ML_URL) return { models: [] }
  if (r.status !== 200 || !Array.isArray(r.json?.models)) throw ML_UNAVAILABLE()
  return r.json
})

// Herd recompute like the Go worker: batches of 100 to /v1/predict/batch, kept in memory.
const herdCache: {
  status: 'idle' | 'running' | 'done' | 'failed'
  threshold: number | null
  rows: Map<string, Raw>
} = {
  status: 'idle',
  threshold: null,
  rows: new Map(),
}

const MOCK_EVENT_TYPES = ['insemination', 'calving', 'milk_test', 'treatment', 'movement']

async function recomputeHerd() {
  if (!ML_URL || herdCache.status === 'running') return
  herdCache.status = 'running'
  try {
    const herd = db.animals.filter((a) => a.sex === 'female' && a.status === 'in_herd')
    for (let i = 0; i < herd.length; i += 100) {
      const chunk = herd.slice(i, i + 100)
      const body = {
        contract_version: 1,
        as_of: asOf(),
        animals: chunk.map((a) => ({
          id: a.id,
          birth_date: a.birth_date ?? null,
          arrival_date: a.arrival_date ?? null,
          breed: a.breed ?? null,
          conception: db.states[a.id]?.phys !== 'pregnant',
          cull_risk: true,
        })),
        events: chunk.flatMap((a) =>
          MOCK_EVENT_TYPES.flatMap((type) =>
            ev(a.id, type)
              .filter((e) => e.date && e.date <= asOf())
              .map((e) => ({
                id: String(e.id),
                animal_id: a.id,
                type,
                event_date: e.date,
                payload: e,
                review_required: e.match === 'inferred',
              })),
          ),
        ),
      }
      const r = await ml('/v1/predict/batch', body)
      if (r.status !== 200) throw new Error(`batch ${r.status}`)
      herdCache.threshold = r.json.cull_threshold
      for (const [id, v] of Object.entries(r.json.results as Record<string, Raw>)) herdCache.rows.set(id, v)
    }
    herdCache.status = 'done'
  } catch {
    herdCache.status = 'failed'
  }
}

route('GET', '/herd/predictions', ({ req, query }) => {
  need(currentUser(req), 'disposal:read', 'зоотехнику, ветврачу и руководителю')
  const limit = Math.min(200, Math.max(1, Number(query.get('limit')) || 10))
  const offset = Math.max(0, Number(query.get('offset')) || 0)
  const notReady: T.HerdPredictions = {
    models_ready: false,
    as_of: asOf(),
    threshold: null,
    total: 0,
    limit,
    offset,
    items: [],
  }
  if (!ML_URL) return notReady
  if (herdCache.status === 'idle' || herdCache.status === 'failed') void recomputeHerd()
  if (herdCache.status !== 'done')
    throw new HttpError(
      503,
      'predictions_pending',
      'Прогнозы по стаду пересчитываются. Повторите через минуту',
    )
  if (herdCache.threshold == null) return notReady
  const thr = herdCache.threshold
  const risky = [...herdCache.rows.entries()]
    .filter(
      ([id, v]) => v.cull_risk_90d && v.cull_risk_90d.score >= thr && byId.get(id)?.status === 'in_herd',
    )
    .sort((a, b) => b[1].cull_risk_90d.score - a[1].cull_risk_90d.score || a[0].localeCompare(b[0]))
  const result: T.HerdPredictions = {
    models_ready: true,
    as_of: asOf(),
    threshold: thr,
    total: risky.length,
    limit,
    offset,
    items: risky.slice(offset, offset + limit).map(([id, v]) => {
      const a = byId.get(id)
      return {
        animal_id: id,
        inv: a.inv ?? null,
        name: a.name ?? null,
        group: db.states[id]?.group ?? null,
        prediction: toPrediction(v.cull_risk_90d),
      }
    }),
  }
  return result
})

/** Camera scan → animal: verify-QR link from the printout, INZH (any spelling) or inventory number. */
route('GET', '/scan/resolve', ({ req, query }) => {
  currentUser(req)
  const code = (query.get('code') ?? '').trim()
  if (!code) throw new HttpError(422, 'validation', 'Пустой код')
  const token = /\/verify\/([A-Za-z0-9_-]+)/.exec(code)?.[1]
  if (token) {
    const id = publicLinks.get(token)
    if (!id) throw new HttpError(404, 'not_found', 'QR от отозванной или чужой выписки')
    return { animal_id: id, matched: 'qr' }
  }
  const compact = code.replace(/\s+/g, '').toUpperCase()
  const inzh = compact.startsWith('T') ? 'KZ' + compact : compact
  const digits = compact.replace(/\D/g, '')
  const byInzh = db.animals.filter(
    (a) => a.inzh && (a.inzh === inzh || (digits.length === 9 && a.inzh.endsWith(digits))),
  )
  if (byInzh.length === 1) return { animal_id: byInzh[0].id, matched: 'inzh' }
  if (/^\d{1,6}$/.test(compact)) {
    const ids = (invIndex.get(Number(compact)) ?? [])
      .map((id) => byId.get(id))
      .filter((a) => a.status === 'in_herd')
    if (ids.length === 1) return { animal_id: ids[0].id, matched: 'inv' }
  }
  throw new HttpError(404, 'not_found', `Код «${code.slice(0, 40)}» не найден среди животных`)
})

// ------------------------------------------------------------------ registry & groups (as api/.../registry.go)

const GROUP_KINDS = ['calves', 'heifers', 'maternity', 'lactating', 'dry', 'hospital', 'quarantine']

route('GET', '/groups', ({ req }) => {
  currentUser(req)
  return db.groups.map((g: Raw) => ({
    id: g.id,
    name: g.name,
    kind: g.kind,
    sort: g.sort,
    animals: db.animals.filter((a) => a.status === 'in_herd' && db.states[a.id]?.group === g.name).length,
  }))
})
function groupFields(name: unknown, kind: unknown, exceptId?: string) {
  const n = String(name ?? '').trim()
  const f: Record<string, string> = {}
  if (!n || n.length > 60) f.name = 'Название от 1 до 60 символов'
  else if (db.groups.some((g: Raw) => g.name.toLowerCase() === n.toLowerCase() && g.id !== exceptId))
    f.name = 'Группа с таким названием уже есть'
  if (!GROUP_KINDS.includes(String(kind))) f.kind = 'Выберите тип группы'
  if (Object.keys(f).length) throw new HttpError(422, 'validation', 'Проверьте поля', f)
  return n
}
route('POST', '/groups', ({ req, body }) => {
  const u = currentUser(req)
  need(u, 'groups:write', 'зоотехнику и руководителю')
  const name = groupFields(body.name, body.kind)
  const g: { id: string; name: string; kind: string; sort: number } = {
    id: `grp-${Date.now()}`,
    name,
    kind: body.kind,
    sort: Math.max(0, ...db.groups.map((x: Raw) => x.sort ?? 0)) + 1,
  }
  db.groups.push(g)
  groupKind.set(g.name, g.kind)
  groupSort.set(g.name, g.sort)
  logAudit(u, 'group', g.id ?? '', null, 'create', `Создана группа «${name}»`)
  return { ...g, animals: 0 }
})
route('PATCH', '/groups/:id', ({ req, params, body }) => {
  const u = currentUser(req)
  need(u, 'groups:write', 'зоотехнику и руководителю')
  const g = db.groups.find((x: Raw) => x.id === params.id)
  if (!g) throw new HttpError(404, 'not_found', 'Группа не найдена')
  const before = g.name
  const name = groupFields(body.name ?? g.name, body.kind ?? g.kind, g.id)
  g.kind = body.kind ?? g.kind
  if (name !== before) {
    for (const id of Object.keys(db.states)) if (db.states[id]?.group === before) db.states[id].group = name
    for (const a of db.animals) if (a.current_group === before) a.current_group = name
    groupKind.delete(before)
    groupSort.set(name, g.sort)
    groupSort.delete(before)
    g.name = name
  }
  groupKind.set(g.name, g.kind)
  logAudit(
    u,
    'group',
    g.id ?? '',
    null,
    'update',
    name !== before ? `Группа «${before}» переименована в «${name}»` : `Изменена группа «${name}»`,
  )
  return { id: g.id, name: g.name, kind: g.kind, sort: g.sort }
})
route('DELETE', '/groups/:id', ({ req, params }) => {
  const u = currentUser(req)
  need(u, 'groups:write', 'зоотехнику и руководителю')
  const g = db.groups.find((x: Raw) => x.id === params.id)
  if (!g) throw new HttpError(404, 'not_found', 'Группа не найдена')
  const n = db.animals.filter((a) => a.status === 'in_herd' && db.states[a.id]?.group === g.name).length
  if (n)
    throw new HttpError(409, 'group_not_empty', `В группе ${n} гол. — сначала переведите их в другую группу`)
  db.groups = db.groups.filter((x: Raw) => x.id !== g.id)
  logAudit(u, 'group', g.id ?? '', null, 'delete', `Удалена группа «${g.name}»`)
  return { ok: true }
})

/** PATCH /animals/:id — corrects the passport card, as api/.../registry.go updateAnimal. */
route('PATCH', '/animals/:id', ({ req, params, body }) => {
  const u = currentUser(req)
  need(u, 'registry:write', 'зоотехнику и руководителю')
  const a = requireAnimal(params.id)
  const f: Record<string, string> = {}
  const changed: string[] = []
  const next: Raw = {}
  const set = (key: string, label: string, value: unknown) => {
    if (String(a[key] ?? '') === String(value ?? '')) return
    next[key] = value
    changed.push(label)
  }
  if (body.name !== undefined) set('name', 'кличка', String(body.name).trim() || null)
  if (body.sex !== undefined) {
    if (body.sex !== 'female' && body.sex !== 'male') f.sex = 'Укажите пол'
    set('sex', 'пол', body.sex)
  }
  if (body.birth_date !== undefined) {
    if (body.birth_date && body.birth_date > asOf()) f.birth_date = 'Проверьте дату рождения'
    set('birth_date', 'дата рождения', body.birth_date || null)
  }
  if (body.breed !== undefined) set('breed', 'порода', String(body.breed).trim() || null)
  if (body.origin_country !== undefined)
    set('origin_country', 'страна происхождения', String(body.origin_country).trim() || null)
  if (body.inv !== undefined) {
    const inv = Number(String(body.inv).trim())
    if (!Number.isInteger(inv) || inv <= 0 || inv > 999999) f.inv = 'Инв. № — число до 6 цифр'
    else if (inv !== a.inv) {
      if ((invIndex.get(inv) ?? []).some((id) => id !== a.id && byId.get(id)?.status === 'in_herd'))
        f.inv = `${inv} уже записан за другим животным`
      set('inv', 'инв. №', inv)
    }
  }
  if (body.inzh !== undefined && String(body.inzh).trim()) {
    const raw = String(body.inzh).replace(/\s+/g, '').toUpperCase()
    const inzh = raw.startsWith('T') ? 'KZ' + raw : raw
    if (!/^KZT\d{9}$/.test(inzh)) f.inzh = 'ИНЖ — KZT и 9 цифр'
    else if (db.animals.some((x) => x.id !== a.id && x.inzh === inzh))
      f.inzh = `${inzh} уже записан за другим животным`
    else set('inzh', 'ИНЖ', inzh)
  }
  if (body.dam_inv !== undefined) {
    const v = String(body.dam_inv).trim()
    const cur = a.dam_id ? (byId.get(a.dam_id)?.inv ?? null) : null
    if (v !== String(cur ?? '')) {
      if (!v) set('dam_id', 'мать', null)
      else {
        const dam = (invIndex.get(Number(v)) ?? [])
          .map((id) => byId.get(id))
          .find((x) => x?.sex === 'female' && x.id !== a.id)
        if (!dam) f.dam_inv = `Корова с инв. № ${v} не найдена`
        else set('dam_id', 'мать', dam.id)
      }
    }
  }
  if (body.sire_bull_id !== undefined) {
    if (body.sire_bull_id && !bullById.get(body.sire_bull_id)) f.sire_bull_id = 'Бык не найден'
    set('sire_bull_id', 'отец', body.sire_bull_id || null)
  }
  if (Object.keys(f).length) throw new HttpError(422, 'validation', 'Проверьте поля', f)
  if (!changed.length) return { id: a.id, message: 'Изменений нет' }
  if ('inv' in next) {
    if (a.inv != null)
      invIndex.set(
        a.inv,
        (invIndex.get(a.inv) ?? []).filter((id) => id !== a.id),
      )
    invIndex.set(next.inv, [...(invIndex.get(next.inv) ?? []), a.id])
  }
  if ('dam_id' in next) {
    if (a.dam_id)
      offspring.set(
        a.dam_id,
        (offspring.get(a.dam_id) ?? []).filter((id) => id !== a.id),
      )
    if (next.dam_id) offspring.set(next.dam_id, [...(offspring.get(next.dam_id) ?? []), a.id])
  }
  Object.assign(a, next)
  if ('inzh' in next) db.gaps[a.id] = (db.gaps[a.id] ?? []).filter((g) => g.code !== 'no_inzh')
  const message = `Изменены данные: ${changed.join(', ')}`
  logAudit(u, 'animal', a.id, a.id, 'update', message)
  return { id: a.id, message }
})

route('POST', '/animals', ({ req, body }) => {
  const u = currentUser(req)
  need(u, 'registry:write', 'зоотехнику и руководителю')
  const f: Record<string, string> = {}
  if (body.sex !== 'female' && body.sex !== 'male') f.sex = 'Укажите пол'
  const origin = body.origin || 'own'
  if (origin === 'own' && !body.birth_date) f.birth_date = 'Укажите дату рождения'
  if (origin !== 'own' && !body.arrival_date) f.arrival_date = 'Укажите дату поступления'
  for (const k of ['birth_date', 'arrival_date'])
    if (body[k] && body[k] > asOf()) f[k] = 'Дата не может быть позже даты учёта'
  const inv = Number(String(body.inv ?? '').trim())
  if (!Number.isInteger(inv) || inv <= 0 || inv > 999999) f.inv = 'Инв. № — число до 6 цифр'
  else if ((invIndex.get(inv) ?? []).some((id) => byId.get(id)?.status === 'in_herd'))
    f.inv = `Инв. № ${inv} уже занят`
  let inzh: string | null = null
  if (String(body.inzh ?? '').trim()) {
    const raw = String(body.inzh).replace(/\s+/g, '').toUpperCase()
    inzh = raw.startsWith('T') ? 'KZ' + raw : raw
    if (!/^KZT\d{9}$/.test(inzh)) f.inzh = 'ИНЖ — KZT и 9 цифр'
    else if (db.animals.some((a) => a.inzh === inzh)) f.inzh = `ИНЖ ${inzh} уже есть у другого животного`
  }
  const group = db.groups.find((g: Raw) => g.name === body.group)
  if (!group) f.group = 'Выберите группу'
  let damId: string | null = null
  if (String(body.dam_inv ?? '').trim()) {
    const dam = (invIndex.get(Number(body.dam_inv)) ?? [])
      .map((id) => byId.get(id))
      .find((a) => a?.sex === 'female')
    if (!dam) f.dam_inv = `Корова с инв. № ${body.dam_inv} не найдена`
    else damId = dam.id
  }
  if (body.sire_bull_id && !bullById.get(body.sire_bull_id)) f.sire_bull_id = 'Бык не найден'
  if (Object.keys(f).length) throw new HttpError(422, 'validation', 'Проверьте поля', f)
  if (!group) throw new HttpError(422, 'validation', 'Проверьте поля', { group: 'Выберите группу' })
  const id = `m${seq++}`
  const kind = group.kind
  const phys =
    kind === 'calves'
      ? body.sex === 'male'
        ? 'bull_calf'
        : 'calf'
      : body.sex === 'female' && ['lactating', 'maternity', 'hospital'].includes(kind)
        ? 'open'
        : body.sex === 'female' && kind === 'dry'
          ? 'dry'
          : 'young'
  const a = {
    id,
    inv,
    inzh,
    name: String(body.name ?? '').trim() || null,
    sex: body.sex,
    breed: String(body.breed ?? '').trim() || null,
    birth_date: body.birth_date || null,
    origin,
    origin_country: String(body.origin_country ?? '').trim() || null,
    foreign_id: null,
    arrival_date: body.arrival_date || null,
    dam_id: damId,
    dam_raw: body.dam_inv || null,
    sire_bull_id: body.sire_bull_id || null,
    status: 'in_herd',
    current_group: group.name,
    created_from: 'manual',
    source: null,
  }
  db.animals.push(a)
  byId.set(id, a)
  invIndex.set(inv, [...(invIndex.get(inv) ?? []), id])
  if (damId) offspring.set(damId, [...(offspring.get(damId) ?? []), id])
  db.states[id] = { group: group.name, phys, lactation_no: 0, alarms: [] }
  db.gaps[id] = inzh ? [] : [{ code: 'no_inzh', text: 'Нет ИНЖ — присвойте бирку' }]
  logAudit(u, 'animal', id, id, 'create', `Добавлено животное инв. № ${inv} в группу «${group.name}»`)
  return { id, animal_id: id, message: `Инв. № ${inv} добавлен в группу «${group.name}»` }
})

route('GET', '/today', ({ req }) => todayFor(currentUser(req)))
route('GET', '/dictionaries', ({ req }) => (currentUser(req), dictionaries()))

route(
  'GET',
  '/imports',
  ({ req }) => (need(currentUser(req), 'imports:read', 'зоотехнику, ветврачу и руководителю'), [batch()]),
)
route('GET', '/imports/:id', ({ req, params }) => {
  need(currentUser(req), 'imports:read', 'зоотехнику, ветврачу и руководителю')
  if (params.id !== db.import.id) throw new HttpError(404, 'not_found', 'Импорт не найден')
  return batch()
})
route('POST', '/imports', ({ req, body }) => {
  need(currentUser(req), 'imports:write', 'зоотехнику и ветврачу')
  if (body?.sha256 === db.meta.file_sha256)
    return {
      duplicate: true,
      batch: batch(),
      message: 'Этот файл уже загружен — показан отчёт прошлого импорта, дублей нет',
    }
  throw new HttpError(
    501,
    'mock_unsupported',
    'Новый файл обрабатывает сервис импорта. В режиме макета доступен только повторный импорт текущего файла.',
  )
})
// ------------------------------------------------------------------ document intake
// The mock keeps batches in memory. Reading files into rows is done by the server (Go); here
// files are stored and rows are typed in by hand, then applied through createEvent.

type MockDocRow = T.DocRow & { file_name: string }
const docBatches = new Map<
  string,
  {
    b: Omit<T.DocBatch, 'files' | 'counts' | 'rows'>
    files: (T.DocFile & { data: Buffer })[]
    rows: MockDocRow[]
  }
>()
const DOC_EVENT: Record<T.DocRowType, T.NewEventType> = {
  insemination: 'insemination',
  pregnancy_check: 'pregnancy-check',
  calving: 'calving',
  treatment: 'treatment',
  vet_procedure: 'vet-procedure',
  movement: 'movement',
  disposal: 'disposal',
}

function docDTO(id: string, withRows = true): T.DocBatch {
  const d = docBatches.get(id)
  if (!d) throw new HttpError(404, 'not_found', 'Пакет документов не найден')
  const count = (rows: MockDocRow[]) => ({
    total: rows.length,
    ready: rows.filter((r) => r.status === 'ready').length,
    check: rows.filter((r) => r.status === 'check').length,
    skipped: rows.filter((r) => r.status === 'skipped').length,
    applied: rows.filter((r) => r.status === 'applied').length,
  })
  return {
    ...d.b,
    files: d.files.map(({ data: _data, ...f }) => ({
      ...f,
      ...count(d.rows.filter((r) => r.file_id === f.id)),
    })),
    counts: count(d.rows),
    ...(withRows ? { rows: d.rows.map(({ file_name: _n, ...r }) => r) } : {}),
  }
}

function resolveDocRow(r: MockDocRow) {
  const skipped = r.status === 'skipped'
  r.animal = null
  let problem = ''
  const set = (p: string) => (problem ||= p)
  const n = Number(r.animal_ref.replace(/\D/g, ''))
  const ids = /^\d{1,6}$/.test(r.animal_ref.trim())
    ? (invIndex.get(n) ?? []).filter((id) => byId.get(id)?.status === 'in_herd')
    : []
  if (!r.animal_ref.trim()) set('Укажите номер животного')
  else if (ids.length === 1) {
    const a = byId.get(ids[0])!
    r.animal = { id: a.id, inv: a.inv, inzh: a.inzh, name: a.name, status: a.status }
  } else if (ids.length > 1) set(`Номер ${r.animal_ref} у нескольких животных — укажите ИНЖ`)
  else set(`Животного № ${r.animal_ref} нет в стаде`)
  if (!r.type) set('Укажите, что это за запись')
  if (!r.date) set('Укажите дату')
  r.status = skipped ? 'skipped' : problem ? 'check' : 'ready'
  r.problem = problem || null
}

function docEventBody(r: MockDocRow): Raw {
  const body: Raw = { ...r.fields, date: r.date }
  if (r.type === 'insemination' && r.fields.bull) {
    const b = dictionaries().bulls.find((x) => x.name === r.fields.bull || x.code === r.fields.bull)
    if (b) body.bull_id = b.id
  }
  delete body.bull
  delete body.confirm_duplicate
  return body
}

route('GET', '/doc-batches', ({ req }) => {
  need(currentUser(req), 'imports:read', 'зоотехнику, ветврачу и руководителю')
  return [...docBatches.keys()].reverse().map((id) => docDTO(id, false))
})
route('POST', '/doc-batches', ({ req, body }) => {
  const u = currentUser(req)
  need(u, 'imports:write', 'зоотехнику и ветврачу')
  const id = crypto.randomUUID()
  const now = nowIso()
  const title = String(body?.title ?? '').trim() || `Документы от ${fmtDate(now.slice(0, 10))}`
  docBatches.set(id, {
    b: { id, title, created_at: now, updated_at: now, user: u.full_name },
    files: [],
    rows: [],
  })
  return docDTO(id)
})
route('GET', '/doc-batches/:id', ({ req, params }) => {
  need(currentUser(req), 'imports:read', 'зоотехнику, ветврачу и руководителю')
  return docDTO(params.id)
})
route('DELETE', '/doc-batches/:id', ({ req, params }) => {
  need(currentUser(req), 'imports:write', 'зоотехнику и ветврачу')
  const d = docBatches.get(params.id)
  if (!d) throw new HttpError(404, 'not_found', 'Пакет документов не найден')
  const applied = d.rows.filter((r) => r.status === 'applied').length
  if (applied)
    throw new HttpError(
      409,
      'has_applied_rows',
      `Из пакета уже внесено записей: ${applied}. Пакет остаётся как источник этих записей`,
    )
  docBatches.delete(params.id)
  return { message: 'Пакет удалён' }
})
route('POST', '/doc-batches/:id/files', ({ req, params, body }) => {
  const u = currentUser(req)
  need(u, 'imports:write', 'зоотехнику и ветврачу')
  const d = docBatches.get(params.id)
  if (!d) throw new HttpError(404, 'not_found', 'Пакет документов не найден')
  const added: string[] = []
  const rejected: { name: string; message: string }[] = []
  for (const f of (body.files ?? []) as { name: string; type: string; data: Buffer }[]) {
    const ext = f.name.toLowerCase().split('.').pop() ?? ''
    const kind: T.DocFileKind | null = ['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp'].includes(ext)
      ? 'image'
      : ['xlsx', 'xlsm', 'csv', 'tsv'].includes(ext)
        ? 'table'
        : ['docx', 'txt'].includes(ext)
          ? 'text'
          : null
    if (!kind) {
      rejected.push({
        name: f.name,
        message:
          'Формат не поддерживается. Подходят: .xlsx, .xlsm, .csv, .docx, .txt, .jpg, .png, .heic, .webp',
      })
      continue
    }
    const sha = crypto.createHash('sha256').update(f.data).digest('hex')
    if (d.files.some((x) => (x as Raw).sha === sha)) {
      rejected.push({ name: f.name, message: 'Этот файл уже есть в пакете' })
      continue
    }
    d.files.push({
      id: crypto.randomUUID(),
      name: f.name,
      kind,
      mime: f.type,
      size: f.data.length,
      uploaded_at: nowIso(),
      note:
        kind === 'image'
          ? 'Фото: внесите записи вручную, глядя на снимок'
          : 'В режиме макета файлы не разбираются — это делает сервер. Можно внести строки вручную',
      rows: 0,
      ready: 0,
      check: 0,
      skipped: 0,
      applied: 0,
      data: Buffer.from(f.data),
      ...({ sha } as object),
    })
    added.push(f.name)
  }
  d.b.updated_at = nowIso()
  return {
    batch: docDTO(params.id),
    added,
    rejected,
    rows_added: 0,
    message: added.length
      ? `Добавлено файлов: ${added.length}, найдено записей: 0`
      : 'Ни один файл не добавлен',
  }
})
route('DELETE', '/doc-batches/:id/files/:fileId', ({ req, params }) => {
  need(currentUser(req), 'imports:write', 'зоотехнику и ветврачу')
  const d = docBatches.get(params.id)
  const f = d?.files.find((x) => x.id === params.fileId)
  if (!d || !f) throw new HttpError(404, 'not_found', 'Файл не найден')
  const applied = d.rows.filter((r) => r.file_id === f.id && r.status === 'applied').length
  if (applied)
    throw new HttpError(
      409,
      'has_applied_rows',
      `Из файла уже внесено записей: ${applied}. Файл остаётся источником этих записей — можно пропустить остальные строки`,
    )
  d.files = d.files.filter((x) => x.id !== f.id)
  d.rows = d.rows.filter((r) => r.file_id !== f.id)
  return { batch: docDTO(params.id), message: `Файл «${f.name}» удалён` }
})
route('GET', '/doc-batches/:id/files/:fileId/content', ({ req, params }) => {
  need(currentUser(req), 'imports:read', 'зоотехнику, ветврачу и руководителю')
  const f = docBatches.get(params.id)?.files.find((x) => x.id === params.fileId)
  if (!f) throw new HttpError(404, 'not_found', 'Файл не найден')
  return { __binary: f.data, type: f.mime }
})
route('POST', '/doc-batches/:id/rows', ({ req, params, body }) => {
  need(currentUser(req), 'imports:write', 'зоотехнику и ветврачу')
  const d = docBatches.get(params.id)
  const f = d?.files.find((x) => x.id === body.file_id)
  if (!d || !f) throw new HttpError(404, 'not_found', 'Файл не найден')
  const manual = d.rows.filter((r) => r.file_id === f.id).length + 1
  const r: MockDocRow = {
    id: crypto.randomUUID(),
    file_id: f.id,
    file_name: f.name,
    seq: manual,
    ref: `вручную, запись ${manual}`,
    quote: '',
    type: body.type || null,
    animal_ref: String(body.animal_ref ?? ''),
    animal: null,
    date: body.date || null,
    fields: body.fields ?? {},
    status: 'check',
    problem: null,
    event_id: null,
    applied_at: null,
  }
  resolveDocRow(r)
  d.rows.push(r)
  return { row: r }
})
route('PATCH', '/doc-batches/:id/rows/:rowId', ({ req, params, body }) => {
  need(currentUser(req), 'imports:write', 'зоотехнику и ветврачу')
  const r = docBatches.get(params.id)?.rows.find((x) => x.id === params.rowId)
  if (!r) throw new HttpError(404, 'not_found', 'Запись не найдена')
  if (r.status === 'applied')
    throw new HttpError(
      409,
      'already_applied',
      'Запись уже внесена в паспорт. Исправить её можно в паспорте животного',
    )
  if (body.type !== undefined) r.type = body.type || null
  if (body.animal_ref !== undefined) r.animal_ref = String(body.animal_ref)
  if (body.date !== undefined) r.date = body.date || null
  if (body.fields !== undefined) r.fields = body.fields
  if (body.skipped !== undefined) r.status = body.skipped ? 'skipped' : 'check'
  resolveDocRow(r)
  return { row: r }
})
route('DELETE', '/doc-batches/:id/rows/:rowId', ({ req, params }) => {
  need(currentUser(req), 'imports:write', 'зоотехнику и ветврачу')
  const d = docBatches.get(params.id)
  if (!d) throw new HttpError(404, 'not_found', 'Пакет документов не найден')
  d.rows = d.rows.filter((r) => r.id !== params.rowId || r.status === 'applied')
  return { message: 'Строка удалена' }
})
route('POST', '/doc-batches/:id/apply', ({ req, params }) => {
  const u = currentUser(req)
  need(u, 'imports:write', 'зоотехнику и ветврачу')
  const d = docBatches.get(params.id)
  if (!d) throw new HttpError(404, 'not_found', 'Пакет документов не найден')
  const ready = d.rows
    .filter((r) => r.status === 'ready')
    .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))
  if (!ready.length)
    throw new HttpError(422, 'nothing_to_apply', 'Нет готовых записей: сначала проверьте строки')
  let applied = 0
  let check = 0
  let forbidden = 0
  for (const r of ready) {
    try {
      const out = createEvent(u, r.animal!.id, DOC_EVENT[r.type!], docEventBody(r))
      r.status = 'applied'
      r.event_id = out.id
      r.applied_at = nowIso()
      r.problem = null
      applied++
    } catch (e) {
      if (!(e instanceof HttpError)) throw e
      r.problem = e.details ? Object.values(e.details)[0] : e.message
      if (e.status === 403) forbidden++
      else {
        r.status = 'check'
        check++
      }
    }
  }
  let message = `Внесено записей: ${applied}`
  if (check) message += `. Требуют проверки: ${check}`
  if (forbidden) message += `. Внесёт другой специалист: ${forbidden}`
  return { applied, check, forbidden, failed: 0, message, batch: docDTO(params.id) }
})

route('GET', '/import-issues/counts', ({ req }) => {
  need(currentUser(req), 'imports:read', 'зоотехнику, ветврачу и руководителю')
  const open = db.issues.filter((i) => i.status === 'open')
  const by = (k: string) => [
    ...open.reduce((m, i) => m.set(i[k], (m.get(i[k]) ?? 0) + 1), new Map<string, number>()),
  ]
  const counts: T.IssueCounts = {
    total_open: open.length,
    by_sheet: by('sheet')
      .map(([sheet, count]) => ({ sheet, count }))
      .sort((a, b) => b.count - a.count),
    by_code: by('code')
      .map(([code, count]) => ({ code, title: ISSUE_TITLE[code] ?? code, count }))
      .sort((a, b) => b.count - a.count),
  }
  return counts
})
route('GET', '/import-issues', ({ req, query }) => {
  need(currentUser(req), 'imports:read', 'зоотехнику, ветврачу и руководителю')
  const status = query.get('status') ?? 'open'
  const sheet = query.get('sheet')
  const code = query.get('code')
  const items = db.issues
    .filter(
      (i) =>
        (status === 'all' || i.status === status) &&
        (!sheet || i.sheet === sheet) &&
        (!code || i.code === code),
    )
    .sort(
      (a, b) => (ISSUE_ORDER.indexOf(a.code) >>> 0) - (ISSUE_ORDER.indexOf(b.code) >>> 0) || a.row - b.row,
    )
  return paged(items.map(issueDto), query)
})
route('POST', '/import-issues/:id/resolve', ({ req, params, body }) => {
  const u = currentUser(req)
  need(u, 'imports:write', 'зоотехнику и ветврачу')
  const i = db.issues.find((x) => x.id === params.id)
  if (!i) throw new HttpError(404, 'not_found', 'Запись не найдена')
  const vetSheet = i.sheet === 'Ветжурнал' || i.sheet === 'Ветмероприятия'
  if (!vetSheet && u.role === 'vet')
    throw new HttpError(403, 'forbidden', 'Ветврач разбирает только ветеринарные записи')
  if (i.status !== 'open') throw new HttpError(409, 'already_resolved', 'Запись уже разобрана')
  if (body.action === 'link') {
    const a = requireAnimal(body.animal_id)
    i.status = 'resolved'
    i.resolution = `Привязано к инв. № ${a.inv ?? '—'}${a.name ? ` (${a.name})` : ''}`
    if (i.sheet === 'Ветжурнал') {
      const ex = db.events.treatment.find((t) => t.source?.row === i.row)
      if (ex) {
        ex.animal_id = a.id
        ex.match = 'manual'
      }
    }
    if (i.animal_id)
      db.gaps[i.animal_id] = (db.gaps[i.animal_id] ?? []).filter((g) => g.code !== 'unresolved_records')
  } else if (body.action === 'set_inzh') {
    const raw = String(body.value ?? '')
      .replace(/\s+/g, '')
      .toUpperCase()
    const v = raw.startsWith('T') ? 'KZ' + raw : raw
    if (!/^KZT\d{9}$/.test(v))
      throw new HttpError(422, 'validation', 'Проверьте поля', {
        value: 'ИНЖ — KZT и 9 цифр, например KZT146509510',
      })
    if (db.animals.some((x) => x.inzh === v))
      throw new HttpError(422, 'validation', 'Проверьте поля', {
        value: `ИНЖ ${v} уже есть у другого животного`,
      })
    const a = requireAnimal(i.animal_id)
    a.inzh = v
    db.gaps[a.id] = (db.gaps[a.id] ?? []).filter(
      (g) => g.code !== 'no_inzh' && g.code !== 'unresolved_records',
    )
    i.status = 'resolved'
    i.resolution = `Присвоен ИНЖ ${v}`
  } else if (body.action === 'accept') {
    i.status = 'resolved'
    i.resolution = 'Принято как есть'
    if (i.animal_id)
      db.gaps[i.animal_id] = (db.gaps[i.animal_id] ?? []).filter((g) => g.code !== 'unresolved_records')
  } else if (body.action === 'ignore') {
    i.status = 'ignored'
    i.resolution = 'Пропущено'
  } else if (body.action === 'create') {
    // same rules as the Go API (issues_create.go): only «animal not found» records,
    // the number must be free, the sex comes from the sheet or from the reviewer
    if (!['animal_not_found', 'name_only', 'name_only_inferred'].includes(i.code))
      throw new HttpError(422, 'validation', 'Для этой записи создание животного не предусмотрено')
    const r = (i.raw ?? {}) as Record<string, unknown>
    const inv = Number(r['Инв. №'] ?? r['Инв. № коровы'] ?? r['Animal ID'])
    if (!Number.isInteger(inv) || inv <= 0)
      throw new HttpError(
        422,
        'validation',
        'В записи нет инв. № — создать карточку не из чего. Выберите животное из стада или пропустите запись',
      )
    const cowSheet = ['Контрольные дойки', 'Осеменения', 'Отёлы', 'Ветжурнал'].includes(i.sheet)
    const sex = cowSheet ? 'female' : body.sex === 'female' || body.sex === 'male' ? body.sex : null
    if (!sex) throw new HttpError(422, 'validation', 'Укажите пол животного: по записи его не определить')
    if ((invIndex.get(inv) ?? []).some((id) => byId.get(id)?.status === 'in_herd'))
      throw new HttpError(
        422,
        'validation',
        `Инв. № ${inv} уже записан за другим животным — выберите его в списке кандидатов`,
      )
    const id = `m${seq++}`
    const a = {
      id,
      inv,
      inzh: null,
      name: null,
      sex,
      breed: null,
      birth_date: null,
      origin: 'own',
      origin_country: null,
      foreign_id: null,
      arrival_date: null,
      dam_id: null,
      dam_raw: null,
      sire_bull_id: null,
      status: 'in_herd',
      current_group: null,
      created_from: 'manual',
      source: null,
    }
    db.animals.push(a)
    byId.set(id, a)
    invIndex.set(inv, [...(invIndex.get(inv) ?? []), id])
    db.states[id] = { group: null, phys: cowSheet ? 'open' : 'young', lactation_no: 0, alarms: [] }
    db.gaps[id] = []
    i.animal_id = id
    i.status = 'resolved'
    i.resolution = `Создано животное инв. № ${inv}`
  } else throw new HttpError(422, 'validation', 'Неизвестное действие')
  logAudit(
    u,
    'import_issue',
    i.id,
    body.animal_id ?? i.animal_id ?? null,
    'resolve',
    `${i.sheet}, стр. ${i.row}: ${i.resolution}`,
  )
  return issueDto(i)
})

route('GET', '/users', ({ req }) => (need(currentUser(req), 'users:write', 'руководителю'), users.map(strip)))
route('PATCH', '/users/:id', ({ req, params, body }) => {
  const u = currentUser(req)
  need(u, 'users:write', 'руководителю')
  const t = users.find((x) => x.id === params.id)
  if (!t) throw new HttpError(404, 'not_found', 'Пользователь не найден')
  if (t.id === u.id && body.active === false)
    throw new HttpError(422, 'validation', 'Нельзя отключить свою учётную запись')
  if (typeof body.active === 'boolean') t.active = body.active
  if (body.role && body.role in PERMISSIONS) t.role = body.role
  logAudit(
    u,
    'user',
    t.id,
    null,
    'update',
    `${t.full_name}: ${t.active ? 'активен' : 'отключён'}, ${ROLE_TITLE[t.role]}`,
  )
  return strip(t)
})
route(
  'GET',
  '/audit',
  ({ req, query }) => (need(currentUser(req), 'audit:read', 'руководителю'), paged(audit, query)),
)
/**
 * GET /public/models — public model cards for the landing page; same shape as the Go API
 * (api/internal/http/handler/public_models.go). Source: the ML service when connected,
 * otherwise a registry saved to mock/.data/models.json (git-ignored), otherwise none.
 */
function summarizeModels(reg: Raw): Raw[] {
  const period = (d?: string[]) => (d && d.length >= 2 ? { from: d[0], to: d[d.length - 1] } : null)
  const metric = (m: Raw | undefined) =>
    m && m.n
      ? { n: m.n, positive_rate: m.positive_rate ?? null, roc_auc: m.roc_auc ?? null, brier: m.brier ?? null }
      : null
  const rolling = (v: unknown) => {
    const m = /(\d{4})H([12])_(\d{4})H([12])/.exec(String(v ?? ''))
    if (!m) return null
    return {
      from: `${m[1]}-${m[2] === '2' ? '07-01' : '01-01'}`,
      to: `${m[3]}-${m[4] === '2' ? '12-31' : '06-30'}`,
    }
  }
  return ((reg?.models ?? []) as Raw[]).flatMap((m) => {
    const holdout = metric(m.test?.model)
    const dev = metric(m.development?.model)
    const check = holdout
      ? { kind: 'holdout', period: period(m.test_period?.snapshots), metrics: holdout }
      : dev
        ? { kind: 'rolling', period: rolling(m.validation), metrics: dev }
        : null
    if (!check) return []
    return [
      {
        model: m.model,
        model_version: m.model_version,
        trained_at: m.trained_at,
        algorithm: m.algorithm,
        target: m.target,
        explanation: m.explanation_method,
        ready: !!m.ready_for_live_predictions,
        train: {
          n: m.training?.n ?? 0,
          animals: m.training?.animals ?? 0,
          period: period(m.training?.dates ?? m.training?.snapshots),
        },
        check,
        baseline: metric(holdout ? m.test?.herd_rate : m.development?.herd_rate),
        factors: ((m.global_importance ?? []) as Raw[]).slice(0, 5).map((f) => f.label),
      },
    ]
  })
}
route('GET', '/public/models', async () => {
  if (ML_URL) {
    const r = await ml('/v1/models').catch(() => null)
    if (r?.status === 200) return { models: summarizeModels(r.json) }
    return { models: [], unavailable: true }
  }
  const saved = path.resolve(__dirname, '.data/models.json')
  if (fs.existsSync(saved)) return { models: summarizeModels(JSON.parse(fs.readFileSync(saved, 'utf8'))) }
  return { models: [] }
})

/** Public aggregates for the landing page (no per-animal data). */
route('GET', '/public/overview', () => {
  const sheets = db.import.sheets as T.ImportSheetReport[]
  const sum = (k: 'rows' | 'accepted' | 'fixed' | 'review') => sheets.reduce((s, x) => s + x[k], 0)
  const live = db.animals.filter((a) => a.status === 'in_herd')
  const dates = db.events.milk_test.map((t) => t.date).sort()
  return {
    animals: db.animals.length,
    in_herd: live.length,
    lactating: live.filter((a) => db.states[a.id]?.dim != null).length,
    sheets: sheets.length,
    rows: sum('rows'),
    fixed: sum('fixed'),
    review: sum('review'),
    accepted: sum('accepted'),
    events: Object.values(db.events).reduce((s, l) => s + l.length, 0),
    milk_tests: db.events.milk_test.length,
    vet_procedures: db.events.vet_procedure.length,
    treatments: db.events.treatment.length,
    period_from: dates[0],
    period_to: db.meta.as_of_date,
    from_calving_log: db.import.new_calves_from_calving_log,
    milk_withhold_now: live.filter((a) => db.states[a.id]?.milk_withhold).length,
    pregnant_by_group: ['Нетели', 'Дойное 2', 'Дойное 1', 'Раздой'].map((g) => {
      const inG = live.filter((a) => db.states[a.id]?.group === g)
      return {
        group: g,
        total: inG.length,
        pregnant: inG.filter((a) => db.states[a.id]?.phys === 'pregnant').length,
      }
    }),
    milk_withhold_drugs: [
      ...new Set(
        db.events.treatment
          .filter((t) => t.milk_withdrawal_days > 0)
          .map((t) => `${t.drug} — ${t.milk_withdrawal_days} дн.`),
      ),
    ],
  }
})
route('GET', '/health', () => ({ ok: true, mode: 'mock', as_of: asOf() }))

// ------------------------------------------------------------------ plugin

async function readBody(req: IncomingMessage): Promise<Raw> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  const buf = Buffer.concat(chunks)
  if (!buf.length) return {}
  const ct = req.headers['content-type'] ?? ''
  if (ct.startsWith('application/json')) return JSON.parse(buf.toString('utf8'))
  if (ct.startsWith('multipart/form-data'))
    return {
      sha256: crypto.createHash('sha256').update(extractFile(buf, ct)).digest('hex'),
      files: multipartFiles(buf, ct),
    }
  return {}
}

/** Every file part of a multipart body: name, type and bytes. */
function multipartFiles(
  buf: Buffer,
  ct: string,
): { field: string; name: string; type: string; data: Buffer }[] {
  const boundary = Buffer.from('--' + /boundary=(.+)$/.exec(ct)![1])
  const out: { field: string; name: string; type: string; data: Buffer }[] = []
  let at = buf.indexOf(boundary)
  while (at >= 0) {
    const headEnd = buf.indexOf('\r\n\r\n', at)
    const next = buf.indexOf(boundary, headEnd)
    if (headEnd < 0 || next < 0) break
    const head = buf.subarray(at, headEnd).toString('utf8')
    const filename = /filename="([^"]*)"/.exec(head)?.[1]
    if (filename)
      out.push({
        field: /name="([^"]*)"/.exec(head)?.[1] ?? '',
        name: filename,
        type: /Content-Type:\s*([^\r\n]+)/i.exec(head)?.[1] ?? 'application/octet-stream',
        data: buf.subarray(headEnd + 4, next - 2),
      })
    at = next
  }
  return out
}

function extractFile(buf: Buffer, ct: string): Buffer {
  const boundary = Buffer.from('--' + /boundary=(.+)$/.exec(ct)![1])
  const start = buf.indexOf('\r\n\r\n', buf.indexOf(boundary)) + 4
  const end = buf.indexOf(boundary, start) - 2
  return buf.subarray(start, end)
}

function send(res: ServerResponse, status: number, body: unknown, cookie?: string) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  if (cookie) res.setHeader('Set-Cookie', cookie)
  res.end(JSON.stringify(body))
}

export function mockApi(): Plugin {
  return {
    name: 'boviid-mock-api',
    configureServer(server) {
      server.middlewares.use('/api/v1', async (req, res) => {
        const url = new URL(req.url ?? '/', 'http://x')
        const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname))
        try {
          load()
          if (herdCache.status === 'idle') void recomputeHerd()
          if (!r) throw new HttpError(404, 'not_found', 'Нет такого адреса API')
          const m = r.re.exec(url.pathname)!
          const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]))
          const body = req.method === 'GET' ? {} : await readBody(req)
          await new Promise((ok) => setTimeout(ok, 120 + Math.random() * 180)) // realistic latency
          const out = (await r.fn({ req, params, query: url.searchParams, body })) as Raw
          if (out && typeof out === 'object' && '__binary' in out) {
            res.statusCode = 200
            res.setHeader('Content-Type', String(out.type))
            res.end(out.__binary as Buffer)
          } else if (out && typeof out === 'object' && '__cookie' in out)
            send(res, 200, out.body, out.__cookie)
          else send(res, 200, out)
        } catch (e) {
          if (e instanceof HttpError)
            send(res, e.status, { code: e.code, message: e.message, details: e.details })
          else {
            server.config.logger.error(String((e as Error).stack ?? e))
            send(res, 500, { code: 'internal', message: 'Внутренняя ошибка сервера' })
          }
        }
      })
    },
  }
}
