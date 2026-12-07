import type { DatabaseLike, OfficialTableMap, OfficialTableName } from '../../src/server/db.js'

const PRIMARY_KEY: Record<OfficialTableName, string> = {
  webqq_official_conversations: 'key',
  webqq_official_messages: 'id',
  webqq_official_notifications: 'id',
  webqq_official_aliases: 'key',
}

function matchesQuery(row: Record<string, unknown>, query: Record<string, unknown>): boolean {
  for (const [k, cond] of Object.entries(query)) {
    const val = row[k]
    if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
      const expr = cond as Record<string, unknown>
      if ('$lt' in expr && !(Number(val) < Number(expr.$lt))) return false
      if ('$lte' in expr && !(Number(val) <= Number(expr.$lte))) return false
      if ('$gt' in expr && !(Number(val) > Number(expr.$gt))) return false
      if ('$gte' in expr && !(Number(val) >= Number(expr.$gte))) return false
      if ('$ne' in expr && val === expr.$ne) return false
      if ('$eq' in expr && val !== expr.$eq) return false
      if ('$in' in expr && Array.isArray(expr.$in) && !expr.$in.includes(val)) return false
      if ('$nin' in expr && Array.isArray(expr.$nin) && expr.$nin.includes(val)) return false
    } else if (val !== cond) {
      return false
    }
  }
  return true
}

export class MemoryDatabase implements DatabaseLike {
  readonly tables: Record<OfficialTableName, Map<string, Record<string, unknown>>> = {
    webqq_official_conversations: new Map(),
    webqq_official_messages: new Map(),
    webqq_official_notifications: new Map(),
    webqq_official_aliases: new Map(),
  }

  async get<K extends OfficialTableName>(
    table: K,
    query: Record<string, unknown>,
    cursor?: { limit?: number; offset?: number; sort?: Partial<Record<string, 'asc' | 'desc'>> },
  ): Promise<OfficialTableMap[K][]> {
    let list = [...this.tables[table].values()].filter(row => matchesQuery(row, query))
    if (cursor?.sort) {
      const sortEntries = Object.entries(cursor.sort)
      list.sort((a, b) => {
        for (const [field, dir] of sortEntries) {
          const av = a[field] as number | string
          const bv = b[field] as number | string
          if (av === bv) continue
          const cmp = av < bv ? -1 : 1
          return dir === 'desc' ? -cmp : cmp
        }
        return 0
      })
    }
    const start = cursor?.offset ?? 0
    if (start > 0) list = list.slice(start)
    if (typeof cursor?.limit === 'number') list = list.slice(0, cursor.limit)
    return list.map(r => structuredClone(r) as unknown as OfficialTableMap[K])
  }

  async create<K extends OfficialTableName>(table: K, data: OfficialTableMap[K]): Promise<OfficialTableMap[K]> {
    const pk = PRIMARY_KEY[table]
    const key = String((data as unknown as Record<string, unknown>)[pk])
    this.tables[table].set(key, structuredClone(data) as unknown as Record<string, unknown>)
    return structuredClone(data)
  }

  async upsert<K extends OfficialTableName>(table: K, rows: OfficialTableMap[K][]): Promise<void> {
    const pk = PRIMARY_KEY[table]
    for (const row of rows) {
      const key = String((row as unknown as Record<string, unknown>)[pk])
      const prev = this.tables[table].get(key)
      this.tables[table].set(key, { ...(prev ?? {}), ...(structuredClone(row) as unknown as Record<string, unknown>) })
    }
  }

  async set<K extends OfficialTableName>(
    table: K,
    query: Record<string, unknown>,
    update: Partial<OfficialTableMap[K]>,
  ): Promise<void> {
    for (const [k, row] of this.tables[table]) {
      if (matchesQuery(row, query)) {
        this.tables[table].set(k, { ...row, ...(update as Record<string, unknown>) })
      }
    }
  }

  async remove<K extends OfficialTableName>(table: K, query: Record<string, unknown>): Promise<void> {
    for (const [k, row] of [...this.tables[table].entries()]) {
      if (matchesQuery(row, query)) this.tables[table].delete(k)
    }
  }
}
