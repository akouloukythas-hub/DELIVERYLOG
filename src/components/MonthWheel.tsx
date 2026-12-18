import { useMemo } from 'react'
import { addMonths, format, startOfMonth, subMonths } from 'date-fns'
import { el } from 'date-fns/locale'
import { CylinderWheel } from './CylinderWheel'

export function MonthWheel({
  value,
  onChange,
  onPick,
}: {
  value: string
  onChange: (month: string) => void
  onPick?: (month: string) => void
}) {
  const items = useMemo(() => {
    const start = startOfMonth(subMonths(new Date(), 48))
    return Array.from({ length: 61 }, (_, index) => {
      const month = addMonths(start, index)
      return {
        value: format(month, 'yyyy-MM'),
        label: format(month, 'LLLL yyyy', { locale: el }),
      }
    })
  }, [])

  return (
    <CylinderWheel
      items={items}
      value={value}
      onChange={onChange}
      onPick={onPick}
      ariaLabel="Μήνας"
      itemClassName="capitalize"
    />
  )
}
