export type WorkspaceRow = {
  id: string
  type: 'personal' | 'org'
  clerk_org_id: string | null
}

export type WorkEntryRow = {
  id: string
  workspace_id: string
  user_id: string
  date: string
  platform: string | null

  daily_wage: number
  tips: number
  hours: number
  km: number
  liters_per_100km: number
  orders: number

  fuel_liters: number
  fuel_price_per_liter: number
  service_cost: number
  fixed_cost: number

  preset_id: string | null
  start_time: string | null
  end_time: string | null

  created_at: string
  updated_at: string
}

export type ShiftPreset = {
  id: string
  user_id: string
  name: string
  start_time: string
  end_time: string
  duration_hours: number
  color: string | null
  sort_order: number
  created_at: string
}

export type FuelReceiptPaymentMethod = 'card' | 'cash'

export type FuelReceiptRow = {
  id: string
  workspace_id: string
  user_id: string
  work_entry_id: string | null
  receipt_date: string
  receipt_time: string | null
  station_name: string | null
  station_brand: string | null
  station_vat: string | null
  fuel_type: string | null
  liters: number
  price_per_liter: number
  total_amount: number
  payment_method: FuelReceiptPaymentMethod | null
  dedup_hash: string | null
  created_at: string
  updated_at: string
}

export type PendingFuelReceipt = {
  clientId: string
  receipt_date: string
  receipt_time: string | null
  station_name: string | null
  station_brand: string | null
  station_vat: string | null
  fuel_type: string | null
  liters: number
  price_per_liter: number
  total_amount: number
  payment_method: FuelReceiptPaymentMethod | null
  dedup_hash: string | null
}

