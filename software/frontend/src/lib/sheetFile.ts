import { htmlRows, xlsxWorkbook } from './xlsx'

// One way to open any spreadsheet or PDF table someone uploads:
//  - .xlsx / .xlsm (Excel, Tally Prime, Swiggy, Zomato, Mobikwik)
//  - .xls that is really a web page (banks, Petpooja), .htm / .html
//  - .csv
//  - PDF: the text pieces are put back into rows and columns by where they sit on the page
// The very old binary .xls (Excel 97–2003) can't be opened in the browser: the person is asked to Save As .xlsx.

export type Sheet = { name: string; rows: string[][] }

export const SHEET_EXT = /\.(xlsx|xlsm|xls|csv|htm|html)$/i
export const isPdfFile = (f: { name?: string; type?: string }) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name ?? '')
export const isSheetFile = (f: { name?: string }) => SHEET_EXT.test(f.name ?? '')
/** For <input accept>: PDF and every spreadsheet kind we read. */
export const PDF_OR_SHEET = '.pdf,application/pdf,.xlsx,.xlsm,.xls,.csv,.htm,.html'

export const OLD_XLS = 'This is an old-format Excel file (.xls, Excel 97–2003), which the browser cannot open. Open it in Excel, choose File → Save As → “Excel Workbook (.xlsx)”, and upload that file.'

/** CSV text into rows (quotes and commas inside quotes kept). */
export function csvRows(text: string): string[][] {
  const out: string[][] = []
  let row: string[] = [], cell = '', q = false
  const t = text.replace(/^﻿/, '')
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (q) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') q = false; else cell += ch
    } else if (ch === '"') q = true
    else if (ch === ',') { row.push(cell.trim()); cell = '' }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cell.trim()); out.push(row); row = []; cell = '' }
    else cell += ch
  }
  if (cell || row.length) { row.push(cell.trim()); out.push(row) }
  return out.filter((r) => r.some((c) => c))
}

/** Every sheet of a spreadsheet file (one "sheet" for CSV and HTML). Throws with a plain message when it can't be opened. */
export async function readSheets(file: Blob & { name?: string }): Promise<Sheet[]> {
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer())
  if (head[0] === 0x50 && head[1] === 0x4b) return xlsxWorkbook(file) // a zip: .xlsx
  if (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0) throw new Error(OLD_XLS)
  const text = await file.text()
  if (/<(table|tr)\b/i.test(text.slice(0, 200000))) return [{ name: 'Sheet1', rows: htmlRows(text).filter((r) => r.some((c) => c)) }]
  if (/\.csv$/i.test(file.name ?? '') || text.includes(',')) return [{ name: 'Sheet1', rows: csvRows(text) }]
  throw new Error('This file could not be opened as Excel or CSV.')
}

/* ---------- Spreadsheet rows → printed lines (for readers written for PDF text) ---------- */

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const r2 = (n: number) => Math.round(n * 100) / 100
/** 18486 → "18,486.00" (Indian grouping), as Tally prints amounts. */
export function tallyAmount(n: number): string {
  const [i, d] = Math.abs(r2(n)).toFixed(2).split('.')
  const last3 = i.slice(-3), rest = i.slice(0, -3)
  return (n < 0 ? '-' : '') + (rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '') + last3 + '.' + d
}
/** Excel day number → "24-Aug-26", as Tally prints dates. */
export function tallyDateOf(serial: number): string {
  const d = new Date(Math.round((serial - 25569) * 86400000))
  return `${d.getUTCDate()}-${MON[d.getUTCMonth()]}-${String(d.getUTCFullYear()).slice(2)}`
}

/**
 * Rows of a Tally (or any) Excel export written out the way the same report prints in its PDF, so the PDF reader can read it:
 * cells joined left to right; numbers in Debit / Credit / Amount / Balance columns written as amounts ("900" → "900.00");
 * Excel dates in a Date column written as "24-Aug-26". Other numbers (voucher no., quantities) are left as they are.
 */
export function sheetLines(rows: string[][]): string[] {
  const isNum = (s: string) => /^-?\d+(\.\d+)?(E[-+]?\d+)?$/i.test(s.trim())
  let amountCols = new Set<number>(), dateCols = new Set<number>()
  const out: string[] = []
  for (const row of rows) {
    const cells = row.map((c) => (c ?? '').replace(/\s+/g, ' ').trim())
    // A header row decides which columns hold amounts and dates for the rows under it.
    const heads = cells.map((c) => c.toLowerCase())
    if (heads.filter((h) => /^(debit|credit|amount|balance|dr|cr|closing|opening|inwards?|outwards?|value|total)\b/.test(h)).length >= 1 && heads.some((h) => /particulars|date|description|ledger|item|name/.test(h))) {
      amountCols = new Set(heads.map((h, i) => (/^(debit|credit|amount|balance|closing|opening|value|total)\b|^(dr|cr)$/.test(h) ? i : -1)).filter((i) => i >= 0))
      dateCols = new Set(heads.map((h, i) => (/^date\b/.test(h) ? i : -1)).filter((i) => i >= 0))
    }
    const filled = cells.map((c, i) => [c, i] as const).filter(([c]) => c)
    // A whole number is an amount when it sits in an amount column, just before "Dr" / "Cr", or ends the row
    // (Excel keeps 900.00 as 900); otherwise it is a voucher no. or quantity and stays as it is.
    const parts = filled.map(([c, i], k) => {
      if (dateCols.has(i) && isNum(c) && +c > 20000 && +c < 80000) return tallyDateOf(+c)
      if (k === 0 && isNum(c) && +c > 20000 && +c < 80000 && /^\d+$/.test(c)) return tallyDateOf(+c) // a date at the start of a row
      const next = filled[k + 1]?.[0] ?? '', prev = filled[k - 1]?.[0] ?? ''
      if (isNum(c) && /^\d+$/.test(c) && +c > 20000 && +c < 80000 && /\bdate\b|\bdt\b|dated/i.test(prev)) return tallyDateOf(+c) // "Date | 46625"
      if (isNum(c) && (amountCols.has(i) || /\./.test(c) || /^(dr|cr)$/i.test(next) || k === filled.length - 1)) return tallyAmount(+c)
      return c
    })
    if (parts.length) out.push(parts.join(' '))
  }
  return out
}

/** Every line of every sheet, as printed text. */
export async function sheetFileLines(file: Blob & { name?: string }): Promise<string[]> {
  return (await readSheets(file)).flatMap((s) => sheetLines(s.rows))
}

/* ---------- PDF → table rows ---------- */

type Piece = { x: number; x2: number; y: number; h: number; s: string }

/**
 * A PDF report printed as a table (Mobikwik, a bank, a bill) back into rows of cells.
 * Pieces on one line close together form one cell; each cell is then put under the header column it sits under.
 * headerTest picks the header row (e.g. a row with "Amount" and "Date"); without one, cells stay in order.
 */
export async function pdfTable(file: Blob, headerTest?: (cells: string[]) => boolean): Promise<string[][]> {
  const pdfjs = await import('pdfjs-dist')
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise
  type Line = { page: number; y: number; h: number; cells: Piece[] }
  const lines: Line[] = []
  for (let p = 1; p <= doc.numPages; p++) {
    const content = await (await doc.getPage(p)).getTextContent()
    const items: Piece[] = content.items
      .filter((it): it is typeof it & { str: string; transform: number[]; width: number; height: number } => 'str' in it && !!it.str.trim())
      .map((it) => { const h = Math.abs(it.height || it.transform[3]) || 8; return { x: it.transform[4], x2: it.transform[4] + (it.width || it.str.length * h * 0.5), y: it.transform[5], h, s: it.str.trim() } })
      .sort((a, b) => b.y - a.y)
    const rows: { y: number; h: number; parts: Piece[] }[] = []
    for (const it of items) {
      const row = rows.find((r) => Math.abs(r.y - it.y) <= Math.max(2, Math.min(r.h, it.h) * 0.6))
      if (row) row.parts.push(it); else rows.push({ y: it.y, h: it.h, parts: [it] })
    }
    for (const r of rows.sort((a, b) => b.y - a.y)) {
      // Pieces less than about one space apart are one cell.
      const cells: Piece[] = []
      for (const q of r.parts.sort((a, b) => a.x - b.x)) {
        const last = cells[cells.length - 1]
        if (last && q.x - last.x2 < Math.max(3, q.h * 0.6)) { last.s += (q.x - last.x2 > q.h * 0.15 ? ' ' : '') + q.s; last.x2 = Math.max(last.x2, q.x2) }
        else cells.push({ ...q })
      }
      lines.push({ page: p, y: r.y, h: r.h, cells })
    }
  }
  const overlap = (a: Piece, b: Piece) => Math.min(a.x2, b.x2) - Math.max(a.x, b.x)
  // Headings that wrap onto 2–3 lines ("Delivered" over "Orders"): cells above one another become one column.
  const stack = (group: Line[]): Piece[] => {
    const cols: Piece[] = []
    for (const l of group) for (const c of l.cells) {
      const col = cols.find((x) => overlap(x, c) > 0)
      if (col) { col.s += ' ' + c.s; col.x = Math.min(col.x, c.x); col.x2 = Math.max(col.x2, c.x2) } else cols.push({ ...c })
    }
    return cols.sort((a, b) => a.x - b.x)
  }
  const tight = (a: Line, b: Line) => a.page === b.page && Math.abs(a.y - b.y) <= Math.max(a.h, b.h) * 1.3 // lines of one wrapped cell
  if (!headerTest) {
    // Label | value lines (a report's summary): a label or value wrapping onto lines of its own joins its row, column by column.
    const pair = lines.map((l) => l.cells.length >= 2)
    const own = lines.map((l, n) => {
      if (pair[n]) return n
      const cand = [n - 1, n + 1, n - 2, n + 2].filter((m) => m >= 0 && m < lines.length && pair[m] && tight(l, lines[m])
        && l.cells.every((c) => lines[m].cells.some((x) => overlap(x, c) > 0)))
      return cand[0] ?? n
    })
    const groups = new Map<number, Line[]>()
    lines.forEach((l, n) => groups.set(own[n], [...(groups.get(own[n]) ?? []), l]))
    return [...groups].sort((x, y) => x[0] - y[0]).map(([, g]) => stack(g).map((c) => c.s))
  }
  let hi = -1, hn = 0
  for (let i = 0; i < lines.length && hi < 0; i++) {
    for (let k = 1; k <= 3 && i + k <= lines.length; k++) {
      const g = lines.slice(i, i + k)
      if (g.some((l, n) => n && !tight(g[n - 1], l))) break
      if (headerTest(stack(g).map((c) => c.s))) { hi = i; hn = k; break }
    }
  }
  if (hi < 0) return lines.map((l) => l.cells.map((c) => c.s))
  const isNumCell = (t: string) => /^[-(]?[₹]?\s?[\d,]+(\.\d+)?\)?$/.test(t.trim())
  // A heading's last wrapped word on the next line ("Orders" under "Cancelled/ Rejected"): part of the heading.
  while (hi + hn < lines.length && tight(lines[hi + hn - 1], lines[hi + hn]) && !lines[hi + hn].cells.some((c) => isNumCell(c.s))) hn++
  const head = stack(lines.slice(hi, hi + hn))
  // Column of a cell: the header whose span it overlaps most, else the nearest header by centre.
  const colOf = (c: Piece) => {
    let best = -1, over = 0
    head.forEach((h, i) => { const o = overlap(c, h); if (o > over) { over = o; best = i } })
    if (best >= 0) return best
    const mid = (c.x + c.x2) / 2
    return head.reduce((b, h, i) => (Math.abs((h.x + h.x2) / 2 - mid) < Math.abs((head[b].x + head[b].x2) / 2 - mid) ? i : b), 0)
  }
  const body = lines.slice(hi + hn).filter((l, n, all) => {
    // The heading printed again at the top of the next page.
    const g = all.slice(n, n + 3)
    return ![1, 2, 3].some((k) => g.length >= k && headerTest(stack(g.slice(0, k)).map((c) => c.s)))
  })
  // Rows: a line with a figure is a row; a text-only line right above or below one (a cell's text wrapping) joins the nearest.
  const anchor = body.map((l) => l.cells.some((c) => isNumCell(c.s)))
  const owner = body.map((l, n) => {
    if (anchor[n]) return n
    const cand = [n - 1, n + 1].filter((m) => m >= 0 && m < body.length && anchor[m] && tight(l, body[m]))
    return cand.sort((a, b) => Math.abs(body[a].y - l.y) - Math.abs(body[b].y - l.y))[0] ?? n
  })
  const out: string[][] = [head.map((h) => h.s)]
  const rowsOut = new Map<number, Piece[]>()
  body.forEach((l, n) => { const o = owner[n]; rowsOut.set(o, [...(rowsOut.get(o) ?? []), ...l.cells.map((c) => ({ ...c, y: l.y }))]) })
  for (const [, cells] of [...rowsOut].sort((a, b) => a[0] - b[0])) {
    const row = head.map(() => '')
    for (const c of cells.sort((a, b) => b.y - a.y || a.x - b.x)) { const i = colOf(c); row[i] = row[i] ? row[i] + ' ' + c.s : c.s }
    out.push(row)
  }
  return out
}
