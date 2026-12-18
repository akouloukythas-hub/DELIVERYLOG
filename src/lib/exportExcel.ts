import type { CellFormat, CellTone, SheetModel, StyledCell, WorkbookModel } from './exportReport'

const NUMBER_FORMATS: Partial<Record<CellFormat, string>> = {
  currency: '#,##0.00 "€"',
  decimal: '#,##0.0#',
  integer: '#,##0',
  percent: '+0.0%;-0.0%;0.0%',
}

const FONT_NAME = 'Calibri'
const COLOR_TEXT = 'FF0F1115'
const COLOR_SECONDARY = 'FF525866'
const COLOR_MUTED = 'FF868C98'
const COLOR_HEADER_FILL = 'FFF1F3F5'
const COLOR_TOTALS_FILL = 'FFF6F7F9'
const COLOR_BORDER_LIGHT = 'FFE4E7EC'
const COLOR_BORDER_STRONG = 'FF98A2B3'
const COLOR_POSITIVE = 'FF047857'
const COLOR_NEGATIVE = 'FFBE123C'

function toneColor(tone: CellTone | undefined): string {
  switch (tone) {
    case 'positive':
      return COLOR_POSITIVE
    case 'negative':
      return COLOR_NEGATIVE
    case 'muted':
      return COLOR_MUTED
    default:
      return COLOR_TEXT
  }
}

function estimateCellWidth(cell: StyledCell | undefined): number {
  if (!cell) return 0
  if (typeof cell.value === 'number') {
    if (cell.format === 'currency') return cell.value.toFixed(2).length + 4
    if (cell.format === 'percent') return 9
    return String(cell.value).length + 3
  }
  return cell.value.length + 2
}

function isNumericFormat(format: CellFormat): boolean {
  return format !== 'text'
}

type ExcelJsNamespace = typeof import('exceljs') & {
  default?: typeof import('exceljs')
}

export async function buildExcelBuffer(model: WorkbookModel): Promise<ArrayBuffer> {
  const loaded = (await import('exceljs')) as ExcelJsNamespace
  const WorkbookCtor = loaded.Workbook ?? loaded.default?.Workbook
  if (!WorkbookCtor) {
    throw new Error('ExcelJS Workbook constructor unavailable')
  }
  const workbook = new WorkbookCtor()
  workbook.creator = 'DeliveryLog'
  workbook.created = new Date()

  for (const sheetModel of model.sheets) {
    writeSheet(workbook, sheetModel)
  }

  return workbook.xlsx.writeBuffer()
}

function writeSheet(
  workbook: import('exceljs').Workbook,
  sheetModel: SheetModel,
) {
  const ws = workbook.addWorksheet(sheetModel.name, {
    views: [{ state: 'frozen', ySplit: sheetModel.headerRowIndex }],
  })

  const headerRow = sheetModel.rows[sheetModel.headerRowIndex - 1] ?? []
  const columnCount = Math.max(
    headerRow.length,
    ...sheetModel.rows.map((row) => row.length),
    1,
  )
  const titleRowCount = sheetModel.titleRowCount ?? 0

  sheetModel.rows.forEach((cells, rowIdx) => {
    const excelRowNum = rowIdx + 1
    const row = ws.getRow(excelRowNum)
    const isTitle = excelRowNum === 1 && titleRowCount > 0
    const isSubtitle = excelRowNum > 1 && excelRowNum <= titleRowCount
    const isHeader = excelRowNum === sheetModel.headerRowIndex
    const isTotals = sheetModel.totalsRowIndex != null && excelRowNum === sheetModel.totalsRowIndex

    cells.forEach((cellData, colIdx) => {
      const cell = row.getCell(colIdx + 1)
      cell.value = cellData.value

      const numFmt = NUMBER_FORMATS[cellData.format]
      if (typeof cellData.value === 'number' && numFmt) {
        cell.numFmt = numFmt
      }

      if (isTitle) {
        cell.font = { name: FONT_NAME, size: 14, bold: true, color: { argb: COLOR_TEXT } }
        cell.alignment = { vertical: 'middle', horizontal: 'left' }
      } else if (isSubtitle) {
        cell.font = { name: FONT_NAME, size: 10, color: { argb: COLOR_SECONDARY } }
        cell.alignment = { vertical: 'middle', horizontal: 'left' }
      } else if (isHeader) {
        cell.font = { name: FONT_NAME, size: 11, bold: true, color: { argb: COLOR_TEXT } }
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: COLOR_HEADER_FILL },
        }
        cell.border = {
          top: { style: 'thin', color: { argb: COLOR_BORDER_LIGHT } },
          bottom: { style: 'thin', color: { argb: COLOR_BORDER_STRONG } },
        }
        cell.alignment = {
          vertical: 'middle',
          horizontal: colIdx === 0 ? 'left' : 'center',
          wrapText: true,
        }
      } else if (isTotals) {
        cell.font = { name: FONT_NAME, size: 11, bold: true, color: { argb: COLOR_TEXT } }
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: COLOR_TOTALS_FILL },
        }
        cell.border = {
          top: { style: 'thin', color: { argb: COLOR_BORDER_STRONG } },
          bottom: { style: 'double', color: { argb: COLOR_BORDER_STRONG } },
        }
        cell.alignment = {
          vertical: 'middle',
          horizontal: colIdx === 0 ? 'left' : 'right',
        }
      } else if (cells.length > 0) {
        cell.font = {
          name: FONT_NAME,
          size: 11,
          bold: cellData.tone === 'positive' || cellData.tone === 'negative',
          color: { argb: toneColor(cellData.tone) },
        }
        cell.border = {
          bottom: { style: 'hair', color: { argb: COLOR_BORDER_LIGHT } },
        }
        cell.alignment = {
          vertical: 'middle',
          horizontal:
            typeof cellData.value === 'number' || isNumericFormat(cellData.format)
              ? 'right'
              : cellData.tone === 'muted'
                ? 'center'
                : 'left',
        }
      }
    })

    if (isTitle) {
      row.height = 24
      if (columnCount > 1) ws.mergeCells(excelRowNum, 1, excelRowNum, columnCount)
    } else if (isSubtitle) {
      row.height = 18
      if (columnCount > 1) ws.mergeCells(excelRowNum, 1, excelRowNum, columnCount)
    } else if (isHeader) {
      row.height = 24
    } else if (isTotals) {
      row.height = 22
    } else if (cells.length > 0) {
      row.height = 19
    }
  })

  // Auto-fit column widths (ignoring merged title/subtitle rows)
  for (let colIdx = 0; colIdx < columnCount; colIdx++) {
    let maxWidth = 10
    sheetModel.rows.forEach((cells, rowIdx) => {
      const excelRowNum = rowIdx + 1
      if (excelRowNum <= titleRowCount) return
      const width = estimateCellWidth(cells[colIdx])
      if (width > maxWidth) maxWidth = width
    })
    ws.getColumn(colIdx + 1).width = Math.min(Math.max(maxWidth + 3, 12), 44)
  }
}

export async function downloadExcelWorkbook(model: WorkbookModel): Promise<void> {
  const buffer = await buildExcelBuffer(model)
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = model.filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
