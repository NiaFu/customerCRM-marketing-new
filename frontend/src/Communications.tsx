import { useMemo, useState } from 'react'
import { post } from './api'
import { useLocale } from './i18n'
import SmsConnectionPanel from './SmsConnectionPanel'
import { SEGMENTS, matchesSegment, orderLabel, type Customer, type Segment } from './types'

type Channel = 'sms' | 'email'
type Props = {
  customers: Customer[]
  smsMode: string
  channel: Channel
  onChannel: (channel: Channel) => void
  onNotice: (message: string) => void
  onEditEmailPermission: (customer: Customer) => void
}

const eligibleFor = (customer: Customer, channel: Channel) =>
  !customer.optedOut && (channel === 'sms'
    ? customer.marketingConsent
    : Boolean(customer.email) && customer.emailMarketingConsent && !customer.doNotEmail)

export default function Communications({ customers, smsMode, channel, onChannel, onNotice, onEditEmailPermission }: Props) {
  const { t, language } = useLocale()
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
    if (!chosen.length) return onNotice(t("Select consenting customers to receive this message."))
    if (channel === 'sms' && !smsText.trim()) return onNotice(t("Write your SMS first."))
    if (channel === 'email' && (!emailSubject.trim() || !emailText.trim())) {
      return onNotice(t("Add an email subject and message first."))
    }
    const label = channel === 'sms'
      ? (smsMode === 'preview' ? t("Save SMS previews (nothing will be sent)") : t("Submit live SMS messages"))
      : t("Open a BCC draft in your email app (you must review and send it yourself)")
    if (!window.confirm(language === 'zh' ? label + '，共 ' + chosen.length + ' 位收件人？继续之前请检查措辞和退订说明。' : label + ' for ' + chosen.length + ' recipients? Review your wording and unsubscribe details before proceeding.')) return
    if (channel === 'email') {
      const bcc = chosen.map(c => c.email!).join(',')
      const body = emailText.trim()
      const href = 'mailto:?bcc=' + encodeURIComponent(bcc)
        + '&subject=' + encodeURIComponent(emailSubject.trim())
        + '&body=' + encodeURIComponent(body)
      window.location.href = href
      onNotice(t("BCC draft requested. Nothing was sent by the CRM; review and send from your mail app."))
      return
    }
    setBusy(true)
    try {
      const result = await post<{ count: number; mode: string; messages: { status: string }[] }>('/sms/bulk', {
        customerIds: chosen.map(c => c.id), body: smsText.trim(), batchId, confirmed: true
      })
      const statuses = result.messages.map(m => m.status)
      onNotice(language === 'zh'
        ? result.count + ' 条短信结果：' + [...new Set(statuses)].join('、') + (result.mode === 'preview' ? '。没有发送短信。' : '。排队中不代表送达。')
        : result.count + ' SMS result(s): ' + [...new Set(statuses)].join(', ') + (result.mode === 'preview' ? '. No messages sent.' : '. Provider queueing is not delivery.'))
      if (statuses.every(s => ['PREVIEW','QUEUED'].includes(s))) {
        setSmsText(''); setSelected([]); setBatchId(crypto.randomUUID())
      }
    } catch(e) {
      onNotice(e instanceof Error ? e.message : t("Bulk SMS operation failed"))
    } finally { setBusy(false) }
  }

  return <div>
    <div className="page-header">
      <div><div className="eyebrow">{t("CUSTOMER COMMUNICATIONS")}</div><h1>{t("SMS & Email")}</h1>
        <p>{t("Choose a customer group, check consent, review recipients and prepare messages.")}</p></div>
    </div>
    <div className="panel message-workspace">
      <div className="segment-toolbar">
        <button className={'outline-btn ' + (channel === 'sms' ? 'tab-active' : '')}
          onClick={() => switchChannel('sms')}>{t("Bulk SMS")}</button>
        <button className={'outline-btn ' + (channel === 'email' ? 'tab-active' : '')}
          onClick={() => switchChannel('email')}>{t("Bulk email (BCC draft)")}</button>
        <label className="segment-pick">{t("Customer segment")}
          <select value={segment} onChange={e => changeSegment(e.target.value as Segment)}>
            {SEGMENTS.map(s => <option value={s.id} key={s.id}>{t(s.label)}</option>)}
          </select>
        </label>
      </div>
      {channel === 'sms' && <SmsConnectionPanel />}
      <div className="message-metrics">
        <span>{t("Matched:")} <strong>{matched.length}</strong></span>
        <span>{t("Eligible:")} <strong>{eligible.length}</strong></span>
        <span>{t("Selected:")} <strong>{chosen.length}/{maxRecipients}</strong></span>
      </div>
      <p className="muted">{channel === 'sms'
        ? t('Only customers with recorded SMS marketing consent and no opt-out are eligible. Preview mode never sends or charges.')
        : t('Only contacts with separately recorded email marketing consent, a valid email and no do-not-email flag are eligible. Email opens your desktop mail app as a BCC draft; the CRM does not send it.')}</p>
      <div className="recipient-actions">
        <button className="outline-btn small-btn" onClick={() => setSelected(eligible.slice(0,maxRecipients).map(c => c.id))}>
          {t("Select eligible shown (up to")} {maxRecipients})
        </button>
        <button className="outline-btn small-btn" onClick={() => setSelected([])}>{t("Clear selection")}</button>
      </div>
      <div className="recipient-list">
        {matched.map(c => {
          const reason = c.optedOut ? t('Opted out')
            : channel === 'email' ? (!c.email ? t('No email address') :
                c.doNotEmail ? t('Do not email') :
                !c.emailMarketingConsent ? t('Email consent not recorded') : '')
            : !c.marketingConsent ? t('SMS consent not recorded') : ''
          return <div key={c.id} className={'recipient-row ' + (!eligibleFor(c,channel) ? 'recipient-disabled' : '')}>
          <input type="checkbox" aria-label={t('Select recipient:') + ' ' + c.name}
            disabled={!eligibleFor(c,channel) || busy ||
            (!selected.includes(c.id) && chosen.length >= maxRecipients)}
            checked={selected.includes(c.id) && eligibleFor(c,channel)}
            onChange={e => toggle(c.id,e.target.checked)}/>
          <span><strong>{c.name}</strong><small>{orderLabel(c, language)}</small></span>
          <span className="recipient-contact">{channel === 'sms' ? c.phone : c.email || t('No email')}</span>
          {!eligibleFor(c,channel) && <span className="recipient-reason">{reason || t('Not eligible')}</span>}
          {channel === 'email' && <button type="button" className="outline-btn small-btn email-permission-action"
            onClick={() => onEditEmailPermission(c)} disabled={busy}>
            {t('Manage permission')}
          </button>}
        </div>})}
        {matched.length === 0 && <p className="empty">{t("No customers in this segment.")}</p>}
      </div>
      <div className="compose-area">
        {channel === 'sms' ? <label>{t("SMS content")}
          <textarea rows={4} maxLength={800} value={smsText} onChange={e => {setSmsText(e.target.value);setBatchId(crypto.randomUUID())}}
            placeholder={t("Write your message. Include sender identification and a working unsubscribe method for marketing.")}/>
          <small>{smsText.length}/800 · {language === 'zh' ? '模式：' : 'Mode:'} {smsMode}</small>
        </label> : <>
          <label>{t("Email subject")}<input maxLength={160} value={emailSubject} onChange={e => setEmailSubject(e.target.value)} placeholder={t("Your email subject")}/></label>
          <label>{t("Email body")}<textarea rows={5} value={emailText} onChange={e => setEmailText(e.target.value)} placeholder={t("Write your message and unsubscribe instructions.")}/></label>
        </>}
        <button className="primary-btn" disabled={busy || chosen.length === 0}
          onClick={() => void submit()}>
          {busy ? t("Processing…") : channel === 'sms' ? (smsMode === 'preview' ? t("Save bulk SMS previews") : t("Confirm bulk SMS")) : t("Open bulk email BCC draft")}
        </button>
        <p className="muted">{t("Marketing messages require verified consent, sender details and a functioning opt-out mechanism. Live bulk SMS is separately disabled on the server until approved.")}</p>
      </div>
    </div>
  </div>
}
