import Papa, { type ParseResult } from 'papaparse'

type XlsxModule = typeof import('xlsx')

export type ParsedRow = Record<string, string>

export type ParsedSpreadsheet = {
  headers: string[]
  rows: ParsedRow[]
}

const MAX_FILE_BYTES = 10 * 1024 * 1024
const MAX_SHEET_ROWS = 10_000
const MAX_SHEET_COLS = 100

function pad2(n: number) {
  return String(n).padStart(2, '0')
}

/** Convert Excel serial date via SSF to avoid timezone day-shifts. */
export function excelSerialToIsoDate(
  serial: number,
  date1904 = false,
  xlsx?: XlsxModule,
): string | null {
  if (!Number.isFinite(serial) || !xlsx) return null
  const parsed = xlsx.SSF.parse_date_code(serial, { date1904 })
  if (!parsed || !parsed.y || !parsed.m || !parsed.d) return null
  return `${parsed.y}-${pad2(parsed.m)}-${pad2(parsed.d)}`
}

function cellToString(
  xlsx: XlsxModule,
  cell: import('xlsx').CellObject | undefined,
  date1904: boolean,
): string {
  if (!cell) return ''
  if (cell.t === 'e') return ''

  if (cell.t === 'd' && cell.v instanceof Date) {
    const y = cell.v.getFullYear()
    const m = cell.v.getMonth() + 1
    const d = cell.v.getDate()
    return `${y}-${pad2(m)}-${pad2(d)}`
  }

  if (cell.t === 'n' && typeof cell.v === 'number') {
    const format = cell.z ? String(cell.z) : ''
    if (format && xlsx.SSF.is_date(format)) {
      if (cell.v >= 1) {
        return excelSerialToIsoDate(cell.v, date1904, xlsx) ?? String(cell.v)
      }
      if (cell.w != null && String(cell.w).trim() !== '') {
        return String(cell.w).trim()
      }
    }
    return String(cell.v)
  }

  if (cell.w != null && String(cell.w).trim() !== '') return String(cell.w).trim()
  if (cell.v == null) return ''
  return String(cell.v).trim()
}

function rowHasContent(row: (string | undefined)[]): boolean {
  return row.some((c) => String(c ?? '').trim() !== '')
}

function isPureNumber(value: string): boolean {
  return /^-?\d+(?:[.,]\d+)?$/.test(value.trim())
}

function scoreHeaderRow(cells: string[]): number {
  const nonEmpty = cells.filter((c) => c.trim() !== '')
  if (nonEmpty.length === 0) return -1
  // Prefer multi-column label rows over a single title cell.
  if (nonEmpty.length === 1) return 1
  let score = nonEmpty.length * 10
  for (const c of nonEmpty) {
    if (isPureNumber(c)) score -= 4
    else if (/\p{L}/u.test(c)) score += 2
    if (c.length <= 40) score += 1
  }
  return score
}

function findHeaderRowIndex(matrix: string[][]): number {
  const limit = Math.min(matrix.length, 30)
  let bestIdx = 0
  let bestScore = -1
  for (let i = 0; i < limit; i++) {
    const score = scoreHeaderRow(matrix[i] ?? [])
    if (score > bestScore) {
      bestScore = score
      bestIdx = i
    }
  }
  return bestIdx
}

function firstNonEmptySheet(xlsx: XlsxModule, workbook: import('xlsx').WorkBook): import('xlsx').WorkSheet {
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name]
    if (!sheet) continue
    const ref = sheet['!ref']
    if (!ref) continue
    const range = xlsx.utils.decode_range(ref)
    const lastRow = Math.min(range.e.r, range.s.r + MAX_SHEET_ROWS - 1)
    const lastCol = Math.min(range.e.c, range.s.c + MAX_SHEET_COLS - 1)
    for (let r = range.s.r; r <= lastRow; r++) {
      for (let c = range.s.c; c <= lastCol; c++) {
        const addr = xlsx.utils.encode_cell({ r, c })
        const cell = sheet[addr] as import('xlsx').CellObject | undefined
        if (cell && cell.t !== 'e' && cell.v != null && String(cell.v).trim() !== '') {
          return sheet
        }
      }
    }
  }
  throw new Error('No non-empty sheet found in workbook')
}

function sheetToMatrix(
  xlsx: XlsxModule,
  sheet: import('xlsx').WorkSheet,
  date1904: boolean,
): string[][] {
  const ref = sheet['!ref']
  if (!ref) return []
  const range = xlsx.utils.decode_range(ref)
  const lastRow = Math.min(range.e.r, range.s.r + MAX_SHEET_ROWS - 1)
  const lastCol = Math.min(range.e.c, range.s.c + MAX_SHEET_COLS - 1)
  const matrix: string[][] = []

  for (let r = range.s.r; r <= lastRow; r++) {
    const row: string[] = []
    for (let c = range.s.c; c <= lastCol; c++) {
      const addr = xlsx.utils.encode_cell({ r, c })
      row.push(cellToString(xlsx, sheet[addr] as import('xlsx').CellObject | undefined, date1904))
    }
    matrix.push(row)
  }
  return matrix
}

function trimTrailingEmptyColumns(matrix: string[][]): string[][] {
  let last = -1
  for (const row of matrix) {
    for (let i = row.length - 1; i >= 0; i--) {
      if (String(row[i] ?? '').trim() !== '') {
        if (i > last) last = i
        break
      }
    }
  }
  if (last < 0) return matrix.map(() => [])
  return matrix.map((row) => row.slice(0, last + 1))
}

function uniqueHeaders(raw: string[]): string[] {
  const seen = new Map<string, number>()
  return raw.map((h, i) => {
    const base = h.trim() || `Column ${i + 1}`
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    return count === 0 ? base : `${base} (${count + 1})`
  })
}

function rowsFromMatrix(headers: string[], lines: string[][]): ParsedRow[] {
  const rows: ParsedRow[] = []
  for (const line of lines) {
    if (!rowHasContent(line)) continue
    const row: ParsedRow = {}
    headers.forEach((h, i) => {
      row[h] = String(line[i] ?? '').trim()
    })
    if (Object.values(row).some((v) => v !== '')) rows.push(row)
  }
  return rows
}

export async function parseExcelArrayBuffer(buffer: ArrayBuffer): Promise<ParsedSpreadsheet> {
  const XLSX = await import('xlsx')
  const workbook = XLSX.read(buffer, {
    type: 'array',
    cellDates: false,
    cellNF: true,
    raw: true,
  })
  const date1904 = Boolean(workbook.Workbook?.WBProps?.date1904)
  const sheet = firstNonEmptySheet(XLSX, workbook)
  const matrix = trimTrailingEmptyColumns(sheetToMatrix(XLSX, sheet, date1904))
  if (matrix.length === 0) {
    throw new Error('Excel sheet is empty')
  }

  const headerIdx = findHeaderRowIndex(matrix)
  const headers = uniqueHeaders(matrix[headerIdx] ?? [])
  const rows = rowsFromMatrix(headers, matrix.slice(headerIdx + 1))

  return { headers, rows }
}

export function parseCsvText(text: string): Promise<ParsedSpreadsheet> {
  const source = text.replace(/^\uFEFF/, '')
  return new Promise((resolve, reject) => {
    Papa.parse<string[]>(source, {
      header: false,
      skipEmptyLines: 'greedy',
      preview: MAX_SHEET_ROWS,
      complete: (result: ParseResult<string[]>) => {
        if (result.errors?.length) {
          const first = result.errors[0]
          reject(new Error(first?.message || 'CSV parse failed'))
          return
        }
        const table = result.data ?? []
        if (table.length === 0) {
          resolve({ headers: [], rows: [] })
          return
        }
        const headers = uniqueHeaders(
          (table[0] ?? []).map((cell) => String(cell ?? '').trim()),
        )
        const rows = rowsFromMatrix(
          headers,
          table.slice(1).map((line) => (line ?? []).map((cell) => String(cell ?? ''))),
        )
        resolve({ headers, rows })
      },
      error: (err: Error) => reject(err),
    })
  })
}

export async function parseImportFile(file: File): Promise<ParsedSpreadsheet> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('File is larger than 10 MB')
  }

  const name = file.name.toLowerCase()
  if (name.endsWith('.csv')) {
    const text = await file.text()
    return parseCsvText(text)
  }
  if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
    const buffer = await file.arrayBuffer()
    return await parseExcelArrayBuffer(buffer)
  }
  throw new Error('Unsupported file type. Use .csv, .xlsx, or .xls.')
}
