import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { PERSON_KINDS, SELF_ID, TRUST_STORAGE_KEY, TRUST_STORAGE_VERSION } from '../constants/trust'
import {
  createClaim,
  createEdge,
  createPerson,
  validateAxes,
  validateReferral,
  withDirectEvidence,
} from '../services/trust'
import {
  TrustGraphError,
  type Claim,
  type DomainId,
  type DomainRecordInput,
  type Edge,
  type Person,
  type PersonKind,
  type Referral,
  type TrustGraphData,
} from '../types/trust'

interface TrustGraphState {
  people: Record<string, Person>
  edges: Record<string, Edge>
  claims: Record<string, Claim>

  addPerson: (input: { id: string; name: string; kind?: PersonKind }) => Person
  removePerson: (id: string) => void
  setDomainRecord: (personId: string, domainId: DomainId, input: DomainRecordInput) => void
  recordDirectEvidence: (personId: string, domainId: DomainId) => void
  setReferral: (personId: string, referral: Referral | null) => void
  addEdge: (input: Parameters<typeof createEdge>[0]) => Edge
  removeEdge: (id: string) => void
  addClaim: (input: Parameters<typeof createClaim>[0]) => Claim
  removeClaim: (id: string) => void
  reset: () => void
}

const emptyData = (): Pick<TrustGraphState, 'people' | 'edges' | 'claims'> => ({ people: {}, edges: {}, claims: {} })

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

function sanitizePerson(key: string, raw: unknown): Person | null {
  if (!isObj(raw) || typeof raw.name !== 'string') return null
  const kind = raw.kind ?? 'person'
  if (typeof kind !== 'string' || !(PERSON_KINDS as readonly string[]).includes(kind)) return null
  let referral: Referral | null = null
  if (isObj(raw.referral)) {
    try {
      referral = validateReferral(key, raw.referral as unknown as Referral)
    } catch {
      referral = null
    }
  }
  const domains: Person['domains'] = {}
  if (isObj(raw.domains)) {
    for (const [d, r] of Object.entries(raw.domains)) {
      if (!isObj(r)) continue
      try {
        domains[d] = validateAxes(r as DomainRecordInput)
      } catch {
        /* drop invalid record */
      }
    }
  }
  return { id: key, name: raw.name, kind: kind as PersonKind, referral, domains }
}

/** Defensive rehydrate: never throws; drops invalid entries, coerces missing `domains` to {}. */
export function sanitizeGraph(persisted: unknown): Pick<TrustGraphState, 'people' | 'edges' | 'claims'> {
  const out = emptyData()
  const src = isObj(persisted) ? persisted : {}
  if (isObj(src.people)) {
    for (const [k, v] of Object.entries(src.people)) {
      const p = k === SELF_ID ? null : sanitizePerson(k, v)
      if (p) out.people[k] = p
    }
  }
  const known = (id: string) => id === SELF_ID || out.people[id] !== undefined
  if (isObj(src.edges)) {
    for (const [k, v] of Object.entries(src.edges)) {
      if (!isObj(v)) continue
      try {
        const e = createEdge({ ...(v as unknown as Parameters<typeof createEdge>[0]), id: k }, null)
        if (known(e.from) && known(e.to)) out.edges[k] = e
      } catch {
        /* drop invalid edge */
      }
    }
  }
  if (isObj(src.claims)) {
    for (const [k, v] of Object.entries(src.claims)) {
      if (!isObj(v)) continue
      try {
        out.claims[k] = createClaim({ ...(v as unknown as Parameters<typeof createClaim>[0]), id: k }, null)
      } catch {
        /* drop invalid claim */
      }
    }
  }
  return out
}

function requirePerson(people: Record<string, Person>, id: string): Person {
  const p = people[id]
  if (!p) throw new TrustGraphError('unknown-person', `unknown person: ${id}`)
  return p
}

export const useTrustGraphStore = create<TrustGraphState>()(
  persist(
    (set, get) => ({
      ...emptyData(),

      addPerson: (input) => {
        if (input.id === SELF_ID) throw new TrustGraphError('duplicate-id', `${SELF_ID} is implicit`)
        if (get().people[input.id]) throw new TrustGraphError('duplicate-id', `person exists: ${input.id}`)
        const person = createPerson(input)
        set((s) => ({ people: { ...s.people, [person.id]: person } }))
        return person
      },

      removePerson: (id) => {
        if (id === SELF_ID) throw new TrustGraphError('cannot-remove-self', 'cannot remove self')
        set((s) => {
          const people: Record<string, Person> = {}
          for (const [pid, p] of Object.entries(s.people)) {
            if (pid === id) continue
            people[pid] = p.referral?.via === id ? { ...p, referral: null } : p
          }
          const edges: Record<string, Edge> = {}
          for (const [eid, e] of Object.entries(s.edges)) if (e.from !== id && e.to !== id) edges[eid] = e
          return { people, edges }
        })
      },

      setDomainRecord: (personId, domainId, input) => {
        const person = requirePerson(get().people, personId)
        const prev = person.domains[domainId]
        const defined = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) as DomainRecordInput
        const merged = validateAxes({ ...(prev ?? {}), ...defined })
        set((s) => ({
          people: { ...s.people, [personId]: { ...person, domains: { ...person.domains, [domainId]: merged } } },
        }))
      },

      recordDirectEvidence: (personId, domainId) => {
        const person = requirePerson(get().people, personId)
        const rec = person.domains[domainId] ?? validateAxes({})
        set((s) => ({
          people: {
            ...s.people,
            [personId]: { ...person, domains: { ...person.domains, [domainId]: withDirectEvidence(rec) } },
          },
        }))
      },

      setReferral: (personId, referral) => {
        const person = requirePerson(get().people, personId)
        let next: Referral | null = null
        if (referral) {
          next = validateReferral(personId, referral)
          if (next.via !== SELF_ID) requirePerson(get().people, next.via)
        }
        set((s) => ({ people: { ...s.people, [personId]: { ...person, referral: next } } }))
      },

      addEdge: (input) => {
        if (get().edges[input.id]) throw new TrustGraphError('duplicate-id', `edge exists: ${input.id}`)
        const edge = createEdge(input)
        const known = (id: string) => id === SELF_ID || get().people[id] !== undefined
        if (!known(edge.from)) throw new TrustGraphError('unknown-person', `unknown person: ${edge.from}`)
        if (!known(edge.to)) throw new TrustGraphError('unknown-person', `unknown person: ${edge.to}`)
        set((s) => ({ edges: { ...s.edges, [edge.id]: edge } }))
        return edge
      },

      removeEdge: (id) =>
        set((s) => {
          const edges = { ...s.edges }
          delete edges[id]
          return { edges }
        }),

      addClaim: (input) => {
        if (get().claims[input.id]) throw new TrustGraphError('duplicate-id', `claim exists: ${input.id}`)
        const claim = createClaim(input)
        if (claim.sourceId !== SELF_ID && !get().people[claim.sourceId]) {
          throw new TrustGraphError('unknown-person', `unknown person: ${claim.sourceId}`)
        }
        set((s) => ({ claims: { ...s.claims, [claim.id]: claim } }))
        return claim
      },

      removeClaim: (id) =>
        set((s) => {
          const claims = { ...s.claims }
          delete claims[id]
          return { claims }
        }),

      reset: () => set(emptyData()),
    }),
    {
      name: TRUST_STORAGE_KEY,
      version: TRUST_STORAGE_VERSION,
      partialize: (s) => ({ people: s.people, edges: s.edges, claims: s.claims }),
      migrate: (persisted) => sanitizeGraph(persisted),
      // migrate only runs on a version mismatch; merge runs on every rehydrate
      merge: (persisted, current) => ({ ...current, ...sanitizeGraph(persisted) }),
    },
  ),
)

/** Plain-data snapshot for the pure engine. */
export const selectGraph = (s: Pick<TrustGraphState, 'people' | 'edges'>): TrustGraphData => ({
  people: s.people,
  edges: s.edges,
})
