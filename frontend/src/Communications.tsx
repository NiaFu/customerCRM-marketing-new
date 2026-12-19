import { useMemo, useState } from 'react'
import { post } from './api'
import { SEGMENTS, matchesSegment, orderLabel, type Customer, type Segment } from './types'

type Channel = 'sms' | 'email'
type Props = {
  customers: Customer[]
  smsMode: string
  channel: Channel
  onChannel: (channel: Channel) => void
  onNotice: (message: string) => void
}

const eligibleFor = (customer: Customer, channel: Channel) =>
  !customer.optedOut && (channel === 'sms'
    ? customer.marketingConsent
    : Boolean(customer.email) && customer.emailMarketingConsent && !customer.doNotEmail)

export default function Communications({ customers, smsMode, channel, onChannel, onNotice }: Props) {
  const [segment, setSegment] = useState<Segment>('all')
  const [selected, setSelected] = useState<number[]>([])
  const [smsText, setSmsText] = useState('')
  const [emailSubject, setEmailSubject] = useState('')
  const [emailText, setEmailText] = useState('')
  const [batchId, setBatchId] = useState(crypto.randomUUID())
  const [busy, setBusy] = useState(false)

  const matched = useMemo(() => customers.filter(c => matchesSegment(c, segment)), [customers, segment])
  const eligible = matched.filter(c => eligibleFor(c, channel))
  const chosen = matched.filter(c => selected.includes(c.id) && eligibleFor(c, channel))
  const maxRecipients = channel === 'sms' ? 25 : 20

  function switchChannel(next: Channel) {
    onChannel(next); setSelected([]); onNotice('')
  }
  function changeSegment(next: Segment) {
    setSegment(next); setSelected([]); onNotice('')
  }
  function toggle(id: number, checked: boolean) {
    setSelected(old => checked ? [...old,id].slice(0,maxRecipients) : old.filter(x => x !== id))
  }

  async function submit() {
    if (!chosen.length) return onNotice('Select consenting customers to receive this message.')
    if (channel === 'sms' && !smsText.trim()) return onNotice('Write your SMS first.')
    if (channel === 'email' && (!emailSubject.trim() || !emailText.trim())) {
      return onNotice('Add an email subject and message first.')
    }
    const label = channel === 'sms'
      ? (smsMode === 'preview' ? 'Save SMS previews (nothing will be sent)' : 'Submit live SMS messages')
      : 'Open a BCC draft in your email app (you must review and send it yourself)'
    if (!window.confirm(label + ' for ' + chosen.length + ' recipients? Review your wording and unsubscribe details before proceeding.')) return
    if (channel === 'email') {
      const bcc = chosen.map(c => c.email!).join(',')
      const body = emailText.trim()
      const href = 'mailto:?bcc=' + encodeURIComponent(bcc)
        + '&subject=' + encodeURIComponent(emailSubject.trim())
        + '&body=' + encodeURIComponent(body)
      window.location.href = href
      onNotice('BCC draft requested. Nothing was sent by the CRM; review and send from your mail app.')
      return
    }
    setBusy(true)
    try {
      const result = await post<{ count: number; mode: string; messages: { status: string }[] }>('/sms/bulk', {
        customerIds: chosen.map(c => c.id), body: smsText.trim(), batchId, confirmed: true
      })
      const statuses = result.messages.map(m => m.status)
      onNotice(result.count + ' SMS result(s): ' + [...new Set(statuses)].join(', ') +
        (result.mode === 'preview' ? '. No messages sent.' : '. Provider queueing is not delivery.'))
      if (statuses.every(s => ['PREVIEW','QUEUED'].includes(s))) {
        setSmsText(''); setSelected([]); setBatchId(crypto.randomUUID())
      }
    } catch(e) {
      onNotice(e instanceof Error ? e.message : 'Bulk SMS operation failed')
    } finally { setBusy(false) }
  }

  return <div>
    <div className="page-header">
      <div><div className="eyebrow">CUSTOMER COMMUNICATIONS</div><h1>SMS & Email</h1>
        <p>Choose a customer group, check consent, review recipients and prepare messages.</p></div>
    </div>
    <div className="panel message-workspace">
      <div className="segment-toolbar">
        <button className={'outline-btn ' + (channel === 'sms' ? 'tab-active' : '')}
          onClick={() => switchChannel('sms')}>Bulk SMS</button>
        <button className={'outline-btn ' + (channel === 'email' ? 'tab-active' : '')}
          onClick={() => switchChannel('email')}>Bulk email (BCC draft)</button>
        <label className="segment-pick">Customer segment
          <select value={segment} onChange={e => changeSegment(e.target.value as Segment)}>
            {SEGMENTS.map(s => <option value={s.id} key={s.id}>{s.label}</option>)}
          </select>
        </label>
      </div>
      <div className="message-metrics">
        <span>Matched: <strong>{matched.length}</strong></span>
        <span>Eligible: <strong>{eligible.length}</strong></span>
        <span>Selected: <strong>{chosen.length}/{maxRecipients}</strong></span>
      </div>
      <p className="muted">{channel === 'sms'
        ? 'Only customers with recorded SMS marketing consent and no opt-out are eligible. Preview mode never sends or charges.'
        : 'Only contacts with separately recorded email marketing consent, a valid email and no do-not-email flag are eligible. Email opens your desktop mail app as a BCC draft; the CRM does not send it.'}</p>
      <div className="recipient-actions">
        <button className="outline-btn small-btn" onClick={() => setSelected(eligible.slice(0,maxRecipients).map(c => c.id))}>
          Select eligible shown (up to {maxRecipients})
        </button>
        <button className="outline-btn small-btn" onClick={() => setSelected([])}>Clear selection</button>
      </div>
      <div className="recipient-list">
        {matched.map(c => <label key={c.id} className={'recipient-row ' + (!eligibleFor(c,channel) ? 'recipient-disabled' : '')}>
          <input type="checkbox" disabled={!eligibleFor(c,channel) || busy ||
            (!selected.includes(c.id) && chosen.length >= maxRecipients)}
            checked={selected.includes(c.id) && eligibleFor(c,channel)}
            onChange={e => toggle(c.id,e.target.checked)}/>
          <span><strong>{c.name}</strong><small>{orderLabel(c)}</small></span>
          <span className="recipient-contact">{channel === 'sms' ? c.phone : c.email || 'No email'}</span>
          {!eligibleFor(c,channel) && <span className="recipient-reason">Not eligible</span>}
        </label>)}
        {matched.length === 0 && <p className="empty">No customers in this segment.</p>}
      </div>
      <div className="compose-area">
        {channel === 'sms' ? <label>SMS content
          <textarea rows={4} maxLength={800} value={smsText} onChange={e => {setSmsText(e.target.value);setBatchId(crypto.randomUUID())}}
            placeholder="Write your message. Include sender identification and a working unsubscribe method for marketing."/>
          <small>{smsText.length}/800 · Mode: {smsMode}</small>
        </label> : <>
          <label>Email subject<input maxLength={160} value={emailSubject} onChange={e => setEmailSubject(e.target.value)} placeholder="Your email subject"/></label>
          <label>Email body<textarea rows={5} value={emailText} onChange={e => setEmailText(e.target.value)} placeholder="Write your message and unsubscribe instructions."/></label>
        </>}
        <button className="primary-btn" disabled={busy || chosen.length === 0}
          onClick={() => void submit()}>
          {busy ? 'Processing…' : channel === 'sms' ? (smsMode === 'preview' ? 'Save bulk SMS previews' : 'Confirm bulk SMS') : 'Open bulk email BCC draft'}
        </button>
        <p className="muted">Marketing messages require verified consent, sender details and a functioning opt-out mechanism. Live bulk SMS is separately disabled on the server until approved.</p>
      </div>
    </div>
  </div>
}
