export type Tag = { id: number; name: string; color: string }

export type Customer = {
  id: number
  name: string
  phone: string
  email: string | null
  source: string | null
  location: string | null
  notes: string | null
  marketingConsent: boolean
  consentSource: string | null
  consentAt: string | null
  optedOut: boolean
  createdAt: string
  tags: Tag[]
  erpCustomerId: string | null
  erpOwnerId: string | null
  orderCount: number
  totalSpendCents: number
  nextFollowUpAt: string | null
  budgetRange: string | null
  erpNotes: string | null
  doNotEmail: boolean
  emailMarketingConsent: boolean
  emailConsentSource: string | null
}

export type CustomerDraft = {
  name: string
  phone: string
  email: string
  source: string
  location: string
  notes: string
  marketingConsent: boolean
  consentSource: string
  optedOut: boolean
  emailMarketingConsent: boolean
  emailConsentSource: string
}

export type Deal = {
  id: number
  customerId: number
  customerName: string
  product: string
  stage: string
  amount: number | null
  followUpAt: string | null
  notes: string | null
  createdAt: string
}
export type Activity = { id: number; customerId: number; body: string; createdAt: string }
export type Sms = {
  id: number
  customerId: number
  body: string
  purpose: string
  status: string
  providerMessageId: string | null
  errorMessage: string | null
  createdAt: string
}
export type Session = { username: string; smsMode: string }
export type ErpSyncStatus = { enabled: boolean; configured: boolean; lastSuccessAt: string | null; running: boolean }
export type ErpSyncResult = { status: string; fetched: number; imported: number; updated: number; skipped: number }

export type Segment = 'all' | 'no_orders' | 'has_orders' | 'under_3000' | '3000_5999' | '6000_8999' | '9000_plus'
export const SEGMENTS: { id: Segment; label: string }[] = [
  { id: 'all', label: 'All customers' },
  { id: 'no_orders', label: 'No orders' },
  { id: 'has_orders', label: 'Has orders' },
  { id: 'under_3000', label: 'Ordered · under $3,000' },
  { id: '3000_5999', label: 'Ordered · $3,000–$5,999' },
  { id: '6000_8999', label: 'Ordered · $6,000–$8,999' },
  { id: '9000_plus', label: 'Ordered · $9,000+' }
]
export function matchesSegment(c: Customer, segment: Segment): boolean {
  if (segment === 'all') return true
  if (segment === 'no_orders') return c.orderCount === 0
  if (segment === 'has_orders') return c.orderCount > 0
  if (c.orderCount === 0) return false
  if (segment === 'under_3000') return c.totalSpendCents < 300000
  if (segment === '3000_5999') return c.totalSpendCents >= 300000 && c.totalSpendCents < 600000
  if (segment === '6000_8999') return c.totalSpendCents >= 600000 && c.totalSpendCents < 900000
  return c.totalSpendCents >= 900000
}
export function orderLabel(c: Customer): string {
  return c.orderCount > 0
    ? c.orderCount + ' order(s) · A

export const STAGES = [
  { id: 'NEW', label: 'New lead' },
  { id: 'VISITED', label: 'Visited' },
  { id: 'QUOTED', label: 'Quoted' },
  { id: 'FOLLOW_UP', label: 'Follow-up' },
  { id: 'WON', label: 'Won' },
  { id: 'LOST', label: 'Lost' }
] as const
export const emptyCustomer: CustomerDraft = {
  name: '', phone: '', email: '', source: '', location: '', notes: '',
  marketingConsent: false, consentSource: '', optedOut: false,
  emailMarketingConsent: false, emailConsentSource: ''
}
 + (c.totalSpendCents / 100).toLocaleString('en-AU', { maximumFractionDigits: 2 })
    : 'No orders'
}

export const STAGES = [
  { id: 'NEW', label: 'New lead' },
  { id: 'VISITED', label: 'Visited' },
  { id: 'QUOTED', label: 'Quoted' },
  { id: 'FOLLOW_UP', label: 'Follow-up' },
  { id: 'WON', label: 'Won' },
  { id: 'LOST', label: 'Lost' }
] as const
export const emptyCustomer: CustomerDraft = {
  name: '', phone: '', email: '', source: '', location: '', notes: '',
  marketingConsent: false, consentSource: '', optedOut: false
}
