import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { api, clearLogin, del, patch, post, put, setLogin } from './api'
import Communications from './Communications'
import EmailPermissionForm from './EmailPermissionForm'
import SmsConnectionPanel from './SmsConnectionPanel'
import { LanguageSwitch, useLocale, type Language } from './i18n'
import {
  STAGES, SEGMENTS, emptyCustomer, matchesSegment, orderLabel,
  type Activity, type Customer, type CustomerDraft, type Deal, type Session, type Sms, type Tag, type Segment,
  type ErpSyncStatus, type ErpSyncResult
} from './types'

type Page = 'dashboard' | 'customers' | 'pipeline' | 'tags' | 'communications'
const nav: { id: Page; label: string; symbol: string }[] = [
  { id: 'dashboard', label: 'Overview', symbol: '◫' },
  { id: 'customers', label: 'Customers', symbol: '♧' },
  { id: 'pipeline', label: 'Sales pipeline', symbol: '▥' },
  { id: 'tags', label: 'Customer tags', symbol: '◇' },
  { id: 'communications', label: 'SMS & email', symbol: '✉' },
]

const currency = (value: number) =>
  new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: 0 }).format(value)
const date = (value: string | null, language: Language = 'en') =>
  value ? new Date(value).toLocaleDateString(language === 'zh' ? 'zh-CN' : 'en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
const getError = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong'
function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const { t } = useLocale()
  return <div className="modal-shade" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) close() }}>
    <section className="modal" role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-head"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label={t("Close")}>×</button></div>
      {children}
    </section>
  </div>
}

function CustomerFields({ draft, onChange }: {
  draft: CustomerDraft; onChange: (draft: CustomerDraft) => void
}) {
  const { t } = useLocale()
  const field = (key: keyof CustomerDraft, value: string | boolean) => onChange({ ...draft, [key]: value })
  return <div className="form-grid">
    <label>{t("Full name *")}<input required maxLength={160} value={draft.name} onChange={e => field('name', e.target.value)} placeholder={t("e.g. Alex Morgan")} /></label>
    <label>{t("Phone *")}<input required type="tel" value={draft.phone} onChange={e => field('phone', e.target.value)} placeholder="04xx xxx xxx or +61..." /></label>
    <label>{t("Email")}<input type="email" value={draft.email} onChange={e => field('email', e.target.value)} placeholder="name@example.com" /></label>
    <label>{t("Customer source")}<input value={draft.source} onChange={e => field('source', e.target.value)} placeholder={t("Showroom / website / referral")} /></label>
    <label>{t("Showroom")}<input value={draft.location} onChange={e => field('location', e.target.value)} placeholder={t("Chatswood / Alexandria")} /></label>
    <label className="full">{t("Notes")}<textarea rows={3} maxLength={3000} value={draft.notes} onChange={e => field('notes', e.target.value)} placeholder={t("What matters to the customer?")} /></label>
    <div className="full consent-panel">
      <label className="check-line"><input type="checkbox" checked={draft.marketingConsent} disabled={draft.optedOut} onChange={e => field('marketingConsent', e.target.checked)} /> {t("Marketing SMS consent explicitly confirmed")}</label>
      {draft.marketingConsent && <label>{t("Consent source *")}<input required maxLength={140} value={draft.consentSource} onChange={e => field('consentSource', e.target.value)} placeholder={t("e.g. showroom opt-in form, 24 Nov 2026")} /></label>}
      <label className="check-line"><input type="checkbox" checked={draft.optedOut} onChange={e => onChange({ ...draft, optedOut: e.target.checked, marketingConsent: e.target.checked ? false : draft.marketingConsent, emailMarketingConsent: e.target.checked ? false : draft.emailMarketingConsent })} /> {t("Customer opted out of marketing")}</label>
      <label className="check-line"><input type="checkbox" checked={draft.emailMarketingConsent} disabled={draft.optedOut} onChange={e => field('emailMarketingConsent', e.target.checked)} /> {t("Email marketing consent explicitly confirmed")}</label>
      {draft.emailMarketingConsent && <label>{t("Email consent source (optional)")}<input maxLength={140} value={draft.emailConsentSource} onChange={e => field('emailConsentSource', e.target.value)} placeholder={t("e.g. signed email opt-in form")} /></label>}
      <small>{t("Only mark consent if there is genuine evidence. Do not infer consent from a purchase or visit.")}</small>
    </div>
  </div>
}

export default function App() {
  const { t, language } = useLocale()
  const formatDate = (value: string | null) => date(value, language)
  const localError = (error: unknown) => t(getError(error))
  const syncNotice = (prefix: string, result: ErpSyncResult) => language === 'zh'
    ? `${prefix}：新增 ${result.imported}，更新 ${result.updated}，跳过 ${result.skipped}。`
    : `${prefix}: ${result.imported} new, ${result.updated} updated, ${result.skipped} skipped.`

  const [session, setSession] = useState<Session | null>(null)
  const [username, setUsername] = useState('admin')
  const [password, setPassword] = useState('')
  const [page, setPage] = useState<Page>('dashboard')
  const [customers, setCustomers] = useState<Customer[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [deals, setDeals] = useState<Deal[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [activities, setActivities] = useState<Activity[]>([])
  const [messages, setMessages] = useState<Sms[]>([])
  const [search, setSearch] = useState('')
  const [tagFilter, setTagFilter] = useState('all')
  const [segmentFilter, setSegmentFilter] = useState<Segment>('all')
  const [erpStatus, setErpStatus] = useState<ErpSyncStatus | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [commChannel, setCommChannel] = useState<'sms' | 'email'>('sms')
  const [editor, setEditor] = useState<{ id: number | null; draft: CustomerDraft } | null>(null)
  const [permissionCustomerId, setPermissionCustomerId] = useState<number | null>(null)
  const [newDealOpen, setNewDealOpen] = useState(false)
  const [dealDraft, setDealDraft] = useState({ customerId: '', product: '', amount: '', followUpAt: '', notes: '' })
  const [newTag, setNewTag] = useState('')
  const [newTagColor, setNewTagColor] = useState('#2563eb')
  const [note, setNote] = useState('')
  const [smsBody, setSmsBody] = useState('')
  const [smsPurpose, setSmsPurpose] = useState<'MARKETING' | 'SERVICE'>('MARKETING')
  const [smsRequestId, setSmsRequestId] = useState(crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')

  const selected = customers.find(c => c.id === selectedId) || null
  const permissionCustomer = customers.find(c => c.id === permissionCustomerId) || null
  const filtered = useMemo(() => customers.filter(c =>
    (tagFilter === 'all' || c.tags.some(t => String(t.id) === tagFilter)) &&
    matchesSegment(c, segmentFilter) &&
    (!search.trim() || [c.name, c.phone, c.email, c.source, c.location]
      .some(v => (v || '').toLowerCase().includes(search.toLowerCase().trim())))
  ), [customers, search, tagFilter, segmentFilter])

  const wonTotal = deals.filter(d => d.stage === 'WON').reduce((sum, d) => sum + (d.amount || 0), 0)
  const openDeals = deals.filter(d => !['WON', 'LOST'].includes(d.stage))

  async function reload() {
    const [c, t, d] = await Promise.all([
      api<Customer[]>('/customers'), api<Tag[]>('/tags'), api<Deal[]>('/deals')
    ])
    setCustomers(c); setTags(t); setDeals(d)
  }

  async function loadCustomerInfo(id: number) {
    const [a, m] = await Promise.all([
      api<Activity[]>('/customers/' + id + '/activities'),
      api<Sms[]>('/customers/' + id + '/sms')
    ])
    setActivities(a); setMessages(m)
  }

  useEffect(() => {
    if (!session) return
    void reload().catch(e => setFeedback(localError(e)))
  }, [session])

  useEffect(() => {
    if (!session) return
    let cancelled = false
    void (async () => {
      try {
        const status = await api<ErpSyncStatus>('/erp/status')
        if (cancelled) return
        setErpStatus(status)
        if (!status.configured) return
        setSyncing(true)
        try {
          const result = await post<ErpSyncResult>('/erp/sync', {})
          if (cancelled) return
          await reload()
          setErpStatus(await api<ErpSyncStatus>('/erp/status'))
          setFeedback(syncNotice(t('ERP auto-sync complete:').replace(/[:：]$/, ''), result))
        } catch (error) {
          if (!cancelled) setFeedback(t('ERP auto-sync:') + ' ' + localError(error))
        } finally {
          if (!cancelled) setSyncing(false)
        }
      } catch(error) { if (!cancelled) setFeedback(t('ERP sync status:') + ' ' + localError(error)) }
    })()
    return () => { cancelled = true }
  }, [session])

  useEffect(() => {
    if (selectedId === null || !session) return
    void loadCustomerInfo(selectedId).catch(e => setFeedback(localError(e)))
  }, [selectedId, session])

  async function run(action: () => Promise<void>) {
    setFeedback(''); setBusy(true)
    try { await action() } catch (error) { setFeedback(localError(error)) }
    finally { setBusy(false) }
  }

  function notify(text: string) { setFeedback(text) }

  async function syncNow() {
    if (!erpStatus?.configured) {
      notify(t("ERP sync is not configured. An approved API endpoint, owner ID and access token are required."))
      return
    }
    setSyncing(true)
    try {
      const result = await post<ErpSyncResult>('/erp/sync', {})
      await reload()
      setErpStatus(await api<ErpSyncStatus>('/erp/status'))
      notify(syncNotice(t('ERP sync complete:').replace(/[:：]$/, ''), result))
    } catch(e) { notify(localError(e)) }
    finally { setSyncing(false) }
  }

  function emailPermissionSaved(updated: Customer) {
    setCustomers(old => old.map(c => c.id === updated.id ? updated : c))
    setPermissionCustomerId(null)
    notify(t('Email permission updated.'))
    if (selectedId === updated.id) void loadCustomerInfo(updated.id)
  }

  function openBulk(channel: 'sms' | 'email') {
    setCommChannel(channel)
    setPage('communications')
  }

  function singleEmail(customer: Customer) {
    if (!customer.email || customer.doNotEmail) {
      notify(t("Email unavailable: no address or do-not-email restriction."))
      return
    }
    if (!window.confirm(language === 'zh' ? '为 ' + customer.name + ' 打开邮件草稿？CRM 不会自动发送。' : 'Open an email draft for ' + customer.name + '? No email is sent by the CRM.')) return
    window.location.href = 'mailto:' + encodeURIComponent(customer.email)
  }

  async function signIn(e: FormEvent) {
    e.preventDefault()
    await run(async () => {
      setLogin(username.trim(), password)
      try {
        const result = await api<Session>('/me')
        setSession(result); setPassword('')
      } catch (e) { clearLogin(); throw e }
    })
  }

  function signOut() {
    clearLogin(); setSession(null); setSelectedId(null); setCustomers([]); setDeals([]); setTags([])
    setFeedback(''); setPassword(''); setPage('dashboard'); setErpStatus(null); setSyncing(false); setPermissionCustomerId(null)
  }

  function openCustomerEditor(customer?: Customer) {
    const draft = customer
      ? {
          name: customer.name, phone: customer.phone, email: customer.email || '',
          source: customer.source || '', location: customer.location || '',
          notes: customer.notes || '', marketingConsent: customer.marketingConsent,
          consentSource: customer.consentSource || '', optedOut: customer.optedOut,
          emailMarketingConsent: customer.emailMarketingConsent, emailConsentSource: customer.emailConsentSource || ''
        }
      : { ...emptyCustomer }
    setEditor({ id: customer?.id || null, draft })
  }

  async function saveCustomer(e: FormEvent) {
    e.preventDefault()
    if (!editor) return
    await run(async () => {
      const customer = editor.id
        ? await put<Customer>('/customers/' + editor.id, editor.draft)
        : await post<Customer>('/customers', editor.draft)
      setEditor(null); await reload(); setSelectedId(customer.id); setPage('customers')
      notify(editor.id ? t("Customer updated") : t("Customer created"))
    })
  }

  async function createTag(e: FormEvent) {
    e.preventDefault()
    await run(async () => {
      await post<Tag>('/tags', { name: newTag.trim(), color: newTagColor })
      setNewTag(''); await reload(); notify(t("Tag created"))
    })
  }

  async function removeTag(id: number) {
    if (!window.confirm(t("Delete this tag from all customers?"))) return
    await run(async () => { await del('/tags/' + id); await reload(); notify(t("Tag deleted")) })
  }

  async function tagCustomer(tagId: number, adding: boolean) {
    if (!selected) return
    await run(async () => {
      const path = '/customers/' + selected.id + '/tags/' + tagId
      if (adding) await post<Customer>(path, {})
      else await del(path)
      await reload()
    })
  }

  async function createDeal(e: FormEvent) {
    e.preventDefault()
    await run(async () => {
      await post<Deal>('/deals', {
        customerId: Number(dealDraft.customerId), product: dealDraft.product,
        stage: 'NEW', amount: dealDraft.amount ? Number(dealDraft.amount) : null,
        followUpAt: dealDraft.followUpAt || null, notes: dealDraft.notes
      })
      setNewDealOpen(false)
      setDealDraft({ customerId: '', product: '', amount: '', followUpAt: '', notes: '' })
      await reload(); notify(t("Deal created"))
    })
  }

  async function moveDeal(id: number, stage: string) {
    await run(async () => { await patch<Deal>('/deals/' + id + '/stage', { stage }); await reload() })
  }

  async function addNote(e: FormEvent) {
    e.preventDefault()
    if (!selected || !note.trim()) return
    await run(async () => {
      await post<Activity>('/customers/' + selected.id + '/activities', { body: note.trim() })
      setNote(''); await loadCustomerInfo(selected.id); notify(t("Note saved"))
    })
  }

  async function sendSms(e: FormEvent) {
    e.preventDefault()
    if (!selected || !smsBody.trim()) return
    if (smsPurpose === 'MARKETING' && (!selected.marketingConsent || selected.optedOut)) {
      notify(t("Marketing message blocked: explicit consent is required and opt-outs must be honoured."))
      return
    }
    const verb = session?.smsMode === 'preview' ? t("Record a preview (NOT sent)") : t("Send a real SMS")
    if (!window.confirm(language === 'zh' ? verb + ' 给 ' + selected.name + '（' + selected.phone + '）？\n\n' + smsBody : verb + ' to ' + selected.name + ' (' + selected.phone + ')?\n\n' + smsBody)) return
    await run(async () => {
      const result = await post<Sms>('/sms/send', {
        customerId: selected.id, body: smsBody.trim(), purpose: smsPurpose,
        requestId: smsRequestId, confirmed: true
      })
      await loadCustomerInfo(selected.id)
      if (['PREVIEW', 'QUEUED'].includes(result.status)) {
        setSmsBody(''); setSmsRequestId(crypto.randomUUID())
      }
      notify(result.status === 'PREVIEW' ? t("Preview saved — no SMS was sent") :
        result.status === 'QUEUED' ? t("Accepted by ClickSend for queueing; not yet delivered") :
        t('Status:') + ' ' + result.status + '. ' + (result.errorMessage || t("Review the record before retrying.")))
    })
  }

  if (!session) return <main className="login-screen">
    <div className="login-art">
      <div className="brand-icon">S</div>
      <h1>{t("Build lasting")}<br /><em>{t("customer relationships.")}</em></h1>
      <p>{t("A focused workspace for customer records, sales opportunities, follow-ups and messaging.")}</p>
      <div className="login-pill">SYMPHORA · CRM</div>
    </div>
    <form className="login-card" onSubmit={signIn}>
      <div className="login-language"><LanguageSwitch /></div>
      <div className="login-logo">S</div>
      <h2>{t("Welcome back")}</h2>
      <p>{t("Sign in to your CRM workspace.")}</p>
      <label>{t("Username")}<input required autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} /></label>
      <label>{t("Password")}<input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
      {feedback && <div className="alert error">{feedback}</div>}
      <button className="primary-btn" disabled={busy}>{busy ? t("Signing in…") : t("Sign in to CRM →")}</button>
      <small>{t("Private workspace. Never store customer data in a public GitHub repository.")}</small>
    </form>
  </main>

  return <div className="app">
    <aside className="sidebar">
      <div className="brand"><span className="brand-icon small">S</span><span><strong>SYMPHORA</strong><small>{t("Customer CRM")}</small></span></div>
      <div className="sidebar-label">{t("WORKSPACE")}</div>
      <nav>
        {nav.map(item => <button key={item.id} onClick={() => setPage(item.id)}
          className={'nav-button ' + (page === item.id ? 'active' : '')}>
          <span className="nav-symbol">{item.symbol}</span>{t(item.label)}
        </button>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="side-mode"><span className={'mode-dot ' + (session.smsMode === 'preview' ? 'orange' : '')} />
          SMS: {session.smsMode === 'preview' ? t("Preview only") : t("Live provider")}</div>
        <button className="nav-button" onClick={signOut}><span className="nav-symbol">↪</span>{t("Sign out")}</button>
      </div>
    </aside>

    <div className="main-shell">
      <header className="topbar"><span>{t("Workspace")} <span className="crumb">/ {t(nav.find(n => n.id === page)?.label || '')}</span></span>
        <div className="topbar-user"><LanguageSwitch /><span className="user-avatar">{session.username.slice(0, 1).toUpperCase()}</span>{session.username}</div>
      </header>
      <main className="content">
        {feedback && <div className="alert" role="status"><span>{feedback}</span><button onClick={() => setFeedback('')} aria-label={t('Dismiss')}>×</button></div>}

        {page === 'dashboard' && <>
          <div className="sync-bar"><strong>{t("ERP sync")}</strong>
            <span>{erpStatus?.lastSuccessAt ? t('Last sync:') + ' ' + formatDate(erpStatus.lastSuccessAt) : erpStatus?.configured ? t("Not synced yet") : t("Not connected — requires approved API credentials")}</span>
            <button className="outline-btn small-btn" disabled={syncing || !erpStatus?.configured} onClick={() => void syncNow()}>
              {syncing ? t("Syncing…") : t("↻ Sync now")}</button></div>
          <div className="page-header">
            <div><div className="eyebrow">{t("YOUR WORKSPACE")}</div><h1>{t("Overview")}</h1>
              <p>{t("A clear picture of your customers and sales progress.")}</p></div>
            <div className="header-actions">
              <button className="outline-btn" disabled={syncing || !erpStatus?.configured} onClick={() => void syncNow()}>
                {syncing ? t("Syncing…") : t("↻ Sync my customers")}
              </button>
              <button className="primary-btn" onClick={() => openCustomerEditor()}>{t("+ Add customer")}</button>
            </div>
          </div>
          <div className="stat-grid">
            <div className="stat"><small>{t("Total customers")}</small><strong>{customers.length}</strong><span>{t("In customer database")}</span></div>
            <div className="stat"><small>{t("Open opportunities")}</small><strong>{openDeals.length}</strong><span>{t("Across your pipeline")}</span></div>
            <div className="stat"><small>{t("Deals won")}</small><strong>{deals.filter(d => d.stage === 'WON').length}</strong><span>{t("Marked as completed")}</span></div>
            <div className="stat"><small>{t("Won value")}</small><strong>{currency(wonTotal)}</strong><span>{t("Sum of won opportunities")}</span></div>
          </div>
          <div className="two-columns">
            <section className="panel">
              <div className="panel-heading"><h2>{t("Recent customers")}</h2><button className="text-button" onClick={() => setPage('customers')}>{t("View all →")}</button></div>
              {customers.length === 0 ? <div className="empty">{t("No customers yet. Add your first test contact.")}</div> :
                customers.slice(0, 6).map(c => <button className="list-person" key={c.id}
                  onClick={() => { setSelectedId(c.id); setPage('customers') }}>
                  <span className="avatar">{c.name.charAt(0).toUpperCase()}</span>
                  <span><strong>{c.name}</strong><small>{c.phone}</small></span><span className="row-arrow">→</span>
                </button>)}
            </section>
            <section className="panel">
              <div className="panel-heading"><h2>{t("Next follow-ups")}</h2><button className="text-button" onClick={() => setPage('pipeline')}>{t("Pipeline →")}</button></div>
              {openDeals.filter(d => d.followUpAt).length === 0 ? <div className="empty">{t("No follow-up dates have been added yet.")}</div> :
                [...openDeals].filter(d => d.followUpAt).sort((a, b) => (a.followUpAt || '').localeCompare(b.followUpAt || '')).slice(0, 6)
                  .map(d => <div key={d.id} className="followup-row"><span><strong>{d.customerName}</strong><small>{d.product}</small></span>
                    <span className="date-chip">{formatDate(d.followUpAt)}</span></div>)}
            </section>
          </div>
          <div className="hint">{t("Tip: Add a customer, assign a tag, create an opportunity, and try an SMS preview to complete the first workflow.")}</div>
        </>}

        {page === 'customers' && <>
          <div className="page-header"><div><div className="eyebrow">{t("YOUR CONTACTS")}</div><h1>{t("Customers")}</h1>
            <p>{t("Keep contact information, preferences and communication history together.")}</p></div>
            <div className="header-actions">
              <button className="outline-btn" disabled={syncing || !erpStatus?.configured} onClick={() => void syncNow()}>{syncing ? t("Syncing…") : t("↻ Sync")}</button>
              <button className="outline-btn" onClick={() => openBulk('sms')}>{t("Bulk SMS")}</button>
              <button className="outline-btn" onClick={() => openBulk('email')}>{t("Bulk email")}</button>
              <button className="primary-btn" onClick={() => openCustomerEditor()}>{t("+ Add customer")}</button>
            </div>
          </div>
          <div className="workspace-columns">
            <section className="panel customer-list">
              <div className="filter-row">
                <input aria-label={t("Search customers")} placeholder={t("Search name, phone, email…")} value={search} onChange={e => setSearch(e.target.value)} />
                <select aria-label={t("Filter by tag")} value={tagFilter} onChange={e => setTagFilter(e.target.value)}>
                  <option value="all">{t("All tags")}</option>{tags.map(t => <option value={t.id} key={t.id}>{t.name}</option>)}
                </select>
                <select aria-label={t("Filter by orders and spend")} value={segmentFilter} onChange={e => setSegmentFilter(e.target.value as Segment)}>
                  {SEGMENTS.map(g => <option key={g.id} value={g.id}>{t(g.label)}</option>)}
                </select>
              </div>
              <div className="list-caption">{language === 'zh' ? '已显示 ' + filtered.length + ' 位客户' : filtered.length + ' customer' + (filtered.length === 1 ? '' : 's') + ' shown'}</div>
              {filtered.length === 0 ? <div className="empty">{t("No matching customers.")}</div> :
                filtered.map(c => <button key={c.id} className={'customer-row ' + (selectedId === c.id ? 'selected' : '')}
                  onClick={() => setSelectedId(c.id)}>
                  <span className="avatar">{c.name.charAt(0).toUpperCase()}</span>
                  <span className="row-info"><strong>{c.name}</strong><small>{c.phone} · {c.location || t("No showroom")}</small>
                    <small>{orderLabel(c, language)}</small>
                    <span className="tiny-tags">{c.tags.slice(0, 2).map(t => <span key={t.id} className="tag-mini" style={{ borderColor: t.color }}>{t.name}</span>)}</span>
                  </span><span className="row-arrow">›</span>
                </button>)}
            </section>
            <section className="panel detail-panel">
              {!selected ? <div className="detail-empty"><div className="empty-illustration">♧</div><h2>{t("Select a customer")}</h2>
                <p>{t("See contact details, assign tags, track notes and send one-to-one SMS.")}</p></div> : <>
                <div className="detail-head">
                  <div className="avatar large">{selected.name.charAt(0).toUpperCase()}</div>
                  <div className="detail-title"><h2>{selected.name}</h2><span>{selected.location || t("No showroom")} {language === 'zh' ? ' · 添加于 ' : ' · Added '}{formatDate(selected.createdAt)}</span></div>
                  <button className="outline-btn small-btn" onClick={() => openCustomerEditor(selected)}>{t("Edit")}</button>
                  <button className="outline-btn small-btn" disabled={!selected.email || selected.doNotEmail}
                    onClick={() => singleEmail(selected)}>{t("Single email")}</button>
                  <button className="outline-btn small-btn"
                    onClick={() => document.getElementById('single-sms-body')?.focus()}>{t("Single SMS")}</button>
                </div>
                <div className="contact-grid">
                  <div><small>{t("PHONE")}</small><strong>{selected.phone}</strong></div>
                  <div><small>{t("EMAIL")}</small><strong>{selected.email || t("Not provided")}</strong></div>
                  <div><small>{t("SOURCE")}</small><strong>{selected.source || t("Not specified")}</strong></div>
                  <div><small>{t("ORDER STATUS")}</small><strong>{selected.orderCount > 0 ? t("Has orders") : t("No orders")}</strong></div>
                  <div><small>{t("LIFETIME SPEND (ERP)")}</small><strong>{currency(selected.totalSpendCents / 100)}</strong></div>
                  <div><small>{t("FOLLOW-UP (ERP)")}</small><strong>{formatDate(selected.nextFollowUpAt)}</strong></div>
                  <div><small>{t("MARKETING SMS")}</small><strong className={selected.marketingConsent && !selected.optedOut ? 'positive' : 'warning'}>
                    {selected.optedOut ? t("Opted out") : selected.marketingConsent ? t("Consented") : t("No consent")}</strong></div>
                </div>
                <div className="email-permission-panel">
                  <div className="permission-panel-text">
                    <strong>{t('EMAIL MARKETING PERMISSION')}</strong>
                    <span className={selected.emailMarketingConsent && !selected.optedOut && !selected.doNotEmail && selected.email ? 'positive' : 'warning'}>
                      {selected.emailMarketingConsent && !selected.optedOut && !selected.doNotEmail && selected.email ? t('Allowed') : t('Not allowed')}
                    </span>
                    {selected.emailConsentSource && <small>{t('Consent source:')} {selected.emailConsentSource}</small>}
                  </div>
                  <button className="outline-btn small-btn" type="button" onClick={() => setPermissionCustomerId(selected.id)}>
                    {t('Manage email permission')}
                  </button>
                </div>
                {selected.notes && <div className="plain-notes"><strong>{t("Customer notes")}</strong><p>{selected.notes}</p></div>}
                {selected.erpNotes && <div className="plain-notes"><strong>{t("ERP notes (read-only)")}</strong><p>{selected.erpNotes}</p></div>}
                <div className="section-heading"><h3>{t("Customer tags")}</h3><span>{selected.tags.length}</span></div>
                <div className="tag-wrap">
                  {tags.map(t => {
                    const added = selected.tags.some(x => x.id === t.id)
                    return <button key={t.id} disabled={busy} className={'tag-pill ' + (added ? 'chosen' : '')}
                      onClick={() => void tagCustomer(t.id, !added)} style={{ borderColor: t.color }}>
                      <span style={{ background: t.color }} className="tag-dot" />{t.name}{added ? ' ×' : ' +'}
                    </button>
                  })}
                  {tags.length === 0 && <small>{t("No tags created yet.")}</small>}
                </div>
                <div className="detail-divider" />
                <div className="section-heading"><h3>{t("Activity notes")}</h3></div>
                <form className="inline-form" onSubmit={addNote}>
                  <input value={note} maxLength={2000} onChange={e => setNote(e.target.value)}
                    placeholder={t("Add a follow-up note…")} aria-label={t("Activity note")} />
                  <button className="outline-btn" disabled={!note.trim() || busy}>{t("Add note")}</button>
                </form>
                <div className="history">{activities.length === 0 ? <p className="muted">{t("No notes yet.")}</p> :
                  activities.map(a => <div className="history-item" key={a.id}><div>{a.body}</div><small>{formatDate(a.createdAt)}</small></div>)}</div>
                <div className="detail-divider" />
                <SmsConnectionPanel />
                <div className="section-heading"><h3>{t("Manual SMS")}</h3><span className={'status ' + (session.smsMode === 'preview' ? 'preview' : 'queued')}>{session.smsMode === 'preview' ? t("Preview only") : t('Live SMS')}</span></div>
                <form onSubmit={sendSms} className="sms-form">
                  <label>{t("Message purpose")}<select value={smsPurpose} onChange={e => setSmsPurpose(e.target.value as 'MARKETING' | 'SERVICE')}>
                    <option value="MARKETING">{t("Marketing / sales follow-up")}</option><option value="SERVICE">{t("Genuine service / delivery notification")}</option>
                  </select></label>
                  {smsPurpose === 'MARKETING' && (!selected.marketingConsent || selected.optedOut) && <div className="inline-warning">{t("Marketing SMS blocked until genuine consent is recorded and any opt-out is resolved.")}</div>}
                  <textarea id="single-sms-body" value={smsBody} maxLength={800} onChange={e => { setSmsBody(e.target.value); setSmsRequestId(crypto.randomUUID()) }}
                    rows={4} placeholder={t("Hi, thanks for visiting our showroom…")} aria-label={t("SMS body")} />
                  <div className="sms-actions"><span>{smsBody.length}/800 {t('characters')}</span>
                    <button disabled={busy || !smsBody.trim() || (smsPurpose === 'MARKETING' && (!selected.marketingConsent || selected.optedOut))}
                      className="primary-btn small-btn">{session.smsMode === 'preview' ? t("Save SMS preview") : t("Confirm & send SMS")}</button></div>
                  <small>{session.smsMode === 'preview' ? t("No message will be sent or charged in preview mode.") :
                    t("ClickSend queue acceptance is not delivery confirmation. Double-check the recipient and consent.")}</small>
                </form>
                <div className="history">{messages.map(m => <div className="history-item" key={m.id}>
                  <div className="sms-history-header"><span className={'status ' + m.status.toLowerCase()}>{m.status}</span><small>{formatDate(m.createdAt)} · {m.purpose}</small></div>
                  <p>{m.body}</p>{m.errorMessage && <small className="warning">{m.errorMessage}</small>}
                </div>)}</div>
              </>}
            </section>
          </div>
        </>}

        {page === 'communications' && <Communications customers={customers} smsMode={session.smsMode}
          channel={commChannel} onChannel={setCommChannel} onNotice={notify}
          onEditEmailPermission={c => setPermissionCustomerId(c.id)} />}

        {page === 'pipeline' && <>
          <div className="page-header"><div><div className="eyebrow">{t("SALES WORKFLOW")}</div><h1>{t("Sales pipeline")}</h1>
            <p>{t("Track each opportunity through the sales process.")}</p></div>
            <button className="primary-btn" onClick={() => setNewDealOpen(true)}>{t("+ New opportunity")}</button>
          </div>
          <div className="pipeline-board">{STAGES.map(stage => {
            const stageDeals = deals.filter(d => d.stage === stage.id)
            return <div className="pipeline-column" key={stage.id}>
              <div className="pipeline-col-head"><h3>{t(stage.label)}</h3><span>{stageDeals.length}</span></div>
              <div className="pipeline-col-value">{currency(stageDeals.reduce((sum, d) => sum + (d.amount || 0), 0))}</div>
              {stageDeals.map(d => <article className="deal-card" key={d.id}>
                <div className="deal-customer">{d.customerName}</div><h4>{d.product}</h4>
                <div className="deal-amount">{d.amount === null ? t('No quote yet') : currency(d.amount)}</div>
                {d.followUpAt && <div className="deal-date">{t("Follow-up:")} {formatDate(d.followUpAt)}</div>}
                <label className="stage-control">{t("Move to")}<select disabled={busy} value={d.stage} onChange={e => void moveDeal(d.id, e.target.value)}>
                  {STAGES.map(s => <option key={s.id} value={s.id}>{t(s.label)}</option>)}
                </select></label>
              </article>)}
              {stageDeals.length === 0 && <div className="column-empty">{t("No opportunities")}</div>}
            </div>
          })}</div>
        </>}

        {page === 'tags' && <>
          <div className="page-header"><div><div className="eyebrow">{t("SEGMENTATION")}</div><h1>{t("Customer tags")}</h1>
            <p>{t("Create reusable labels to organize customers by product, interest or lifecycle stage.")}</p></div></div>
          <div className="two-columns tags-columns">
            <section className="panel">
              <div className="panel-heading"><h2>{t("Your tags")}</h2><span className="count-chip">{tags.length}</span></div>
              {tags.map(t => <div key={t.id} className="tag-line"><span className="tag-dot" style={{ background: t.color }} />
                <strong>{t.name}</strong><span className="tag-count">{customers.filter(c => c.tags.some(x => x.id === t.id)).length} {language === 'zh' ? '位客户' : 'customers'}</span>
                <button className="icon-button" disabled={busy} onClick={() => void removeTag(t.id)} aria-label={language === 'zh' ? '删除标签 ' + t.name : 'Delete tag ' + t.name}>×</button></div>)}
              {tags.length === 0 && <div className="empty">{t("Create your first tag.")}</div>}
            </section>
            <section className="panel">
              <div className="panel-heading"><h2>{t("Create new tag")}</h2></div>
              <form onSubmit={createTag} className="tag-form">
                <label>{t("Tag name")}<input required maxLength={80} value={newTag} onChange={e => setNewTag(e.target.value)} placeholder={t("e.g. Interested in ROBO")} /></label>
                <label>{t("Colour")}<input aria-label={t("Tag colour")} type="color" value={newTagColor} onChange={e => setNewTagColor(e.target.value)} /></label>
                <button className="primary-btn" disabled={busy || !newTag.trim()}>{t("Create tag")}</button>
              </form>
              <p className="muted">{t("Assign multiple tags to each customer from their detail page.")}</p>
            </section>
          </div>
        </>}
      </main>
    </div>

    {permissionCustomer && <Modal title={t('Manage email permission')} close={() => setPermissionCustomerId(null)}>
      <EmailPermissionForm key={permissionCustomer.id} customer={permissionCustomer}
        onSaved={emailPermissionSaved} onCancel={() => setPermissionCustomerId(null)} />
    </Modal>}

    {editor && <Modal title={editor.id ? t("Edit customer") : t("New customer")} close={() => setEditor(null)}>
      <form onSubmit={saveCustomer} className="modal-form"><CustomerFields draft={editor.draft} onChange={draft => setEditor({ ...editor, draft })} />
        <div className="modal-actions"><button type="button" className="outline-btn" onClick={() => setEditor(null)}>{t("Cancel")}</button>
          <button className="primary-btn" disabled={busy}>{busy ? t("Saving…") : editor.id ? t("Save changes") : t("Create customer")}</button></div>
      </form>
    </Modal>}

    {newDealOpen && <Modal title={t("New sales opportunity")} close={() => setNewDealOpen(false)}>
      <form onSubmit={createDeal} className="modal-form">
        <div className="form-grid">
          <label className="full">{t("Customer *")}<select required value={dealDraft.customerId} onChange={e => setDealDraft({ ...dealDraft, customerId: e.target.value })}>
            <option value="">{t("Select customer")}</option>{customers.map(c => <option key={c.id} value={c.id}>{c.name} ({c.phone})</option>)}
          </select></label>
          <label className="full">{t("Product / opportunity *")}<input required maxLength={160} value={dealDraft.product} onChange={e => setDealDraft({ ...dealDraft, product: e.target.value })} placeholder={t("e.g. OGAWA ROBO")} /></label>
          <label>{t("Quote amount (AUD)")}<input type="number" min="0" step="0.01" value={dealDraft.amount} onChange={e => setDealDraft({ ...dealDraft, amount: e.target.value })} placeholder="5000" /></label>
          <label>{t("Follow-up date")}<input type="date" value={dealDraft.followUpAt} onChange={e => setDealDraft({ ...dealDraft, followUpAt: e.target.value })} /></label>
          <label className="full">{t("Opportunity notes")}<textarea rows={3} value={dealDraft.notes} onChange={e => setDealDraft({ ...dealDraft, notes: e.target.value })} placeholder={t("Any details about the quote…")} /></label>
        </div>
        <div className="modal-actions"><button type="button" className="outline-btn" onClick={() => setNewDealOpen(false)}>{t("Cancel")}</button>
          <button disabled={busy || !dealDraft.customerId} className="primary-btn">{t("Create opportunity")}</button></div>
      </form>
    </Modal>}
  </div>
}
