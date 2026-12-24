// Stands in for PRISIM's hotel list (the PLATFORM database) in tests that run the real API code:
// one hotel, BTI, active on the test's own DB and FILES. Anything else it is asked fails loudly.
const bti = {
  id: 'bti', name: "Brahmins' Thatte Idli", status: 'active', db_binding: 'DB', files_binding: 'FILES', data: '{}',
  created_at: '2026-10-29T00:00:00.000Z', updated_at: '2026-10-29T00:00:00.000Z', updated_by: 'test',
}
export const PLATFORM = {
  prepare(sql: string) {
    let a: unknown[] = []
    const stmt = {
      bind(...args: unknown[]) { a = args; return stmt },
      async first() {
        if (sql.startsWith('SELECT * FROM hotels WHERE id = ?')) return a[0] === 'bti' ? bti : null
        throw new Error('Unexpected platform SQL: ' + sql)
      },
      async all() {
        if (sql.startsWith('SELECT * FROM hotels')) return { results: [bti] }
        throw new Error('Unexpected platform SQL: ' + sql)
      },
      async run() { throw new Error('Unexpected platform SQL: ' + sql) },
    }
    return stmt
  },
}
