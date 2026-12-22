import { useState, type FormEvent } from 'react'
import { patch } from './api'
import { useLocale } from './i18n'
import type { Customer } from './types'

type Props = {
  customer: Customer
  onSaved: (updated: Customer) => void
  onCancel: () => void
}

export default function EmailPermissionForm({ customer, onSaved, onCancel }: Props) {
  const { t } = useLocale()
  const [allowed, setAllowed] = useState(customer.emailMarketingConsent)
  const [source, setSource] = useState(customer.emailConsentSource || '')
  const [verified, setVerified] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const blocked = !customer.email || customer.optedOut || customer.doNotEmail
  const canSubmit = !saving && (!allowed || (!blocked && verified))

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!canSubmit) return
    setSaving(true)
    setError('')
    try {
      const updated = await patch<Customer>('/customers/' + customer.id + '/email-permission', {
        allowed,
        consentSource: allowed ? (source.trim() || null) : null,
        consentConfirmed: allowed ? verified : false
      })
      onSaved(updated)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Could not update permission.'))
    } finally {
      setSaving(false)
    }
  }

  return <form className="email-permission-form" onSubmit={e => void save(e)}>
    <div className="permission-customer">
      <strong>{customer.name}</strong>
      <span>{customer.email || t('No email address')}</span>
    </div>
    <div className="permission-state">
      <span>{t('Current email permission')}</span>
      <strong className={customer.emailMarketingConsent && !blocked ? 'positive' : 'warning'}>
        {customer.emailMarketingConsent && !blocked ? t('Allowed') : t('Not allowed')}
      </strong>
    </div>
    <label className="check-line permission-switch">
      <input type="checkbox" checked={allowed} disabled={!allowed && blocked}
        onChange={e => { setAllowed(e.target.checked); setVerified(false); setError('') }} />
      {t('Allow marketing emails for this customer')}
    </label>
    {blocked && <p className="inline-warning">{!customer.email ? t('Add an email address before enabling permission.')
      : customer.optedOut ? t('This customer has opted out of marketing. Do not enable permission.')
      : t('This customer is marked Do Not Email. Permission cannot be enabled.')}</p>}
    {allowed && <>
      <label className="permission-source">{t('Consent evidence / source (optional)')}
        <input maxLength={140} value={source} disabled={blocked}
          onChange={e => setSource(e.target.value)}
          placeholder={t('e.g. Explicit opt-in recorded at showroom on 22 Dec')} />
      </label>
      <label className="check-line permission-verification">
        <input type="checkbox" required checked={verified} disabled={blocked}
          onChange={e => setVerified(e.target.checked)} />
        {t('I have verified the customer explicitly agreed to marketing emails.')}
      </label>
    </>}
    <p className="permission-help">{t('The source field is optional, but you must verify the customer actually agreed. Customers retain the right to opt out; opted-out or do-not-email contacts stay excluded from bulk email. A purchase or visit alone is not consent.')}</p>
    {error && <div className="alert error" role="alert">{error}</div>}
    <div className="modal-actions">
      <button type="button" className="outline-btn" onClick={onCancel}>{t('Cancel')}</button>
      <button className="primary-btn" disabled={!canSubmit}>
        {saving ? t('Saving…') : allowed ? t('Save email permission') : t('Remove email permission')}
      </button>
    </div>
  </form>
}
