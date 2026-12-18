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

  created_at: string
  updated_at: string
}

