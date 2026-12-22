import { useEffect, useState } from 'react'
import { api, post } from './api'
import { useLocale } from './i18n'

type Connection = {
  provider: string
  mode: 'preview' | 'clicksend'
  configured: boolean
  testOnly: boolean
  testPhoneConfigured: boolean
  lastTestSuccessAt: string | null
}

export default function SmsConnectionPanel() {
  const { t } = useLocale()
  const [connection, setConnection] = useState<Connection | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    void api<Connection>('/sms/connection').then(status => {
      if (active) setConnection(status)
    }).catch(e => { if (active) setError(e instanceof Error ? e.message : t('Connection status unavailable')) })
    return () => { active = false }
  }, [])

  async function testConnection() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await post<{ result: string; delivered: boolean; charged: boolean }>('/sms/test-connection', {})
      if (result.result !== 'PASS' || result.delivered || result.charged) {
        throw new Error(t('Unexpected ClickSend test response'))
      }
      setNotice(t('ClickSend API test passed. A synthetic number was used; no SMS was delivered or charged.'))
      setConnection(await api<Connection>('/sms/connection'))
    } catch(e) {
      setError(e instanceof Error ? e.message : t('Connection test failed'))
    } finally {
      setBusy(false)
    }
  }

  return <section className="sms-connection-panel">
    <div className="sms-connection-heading">
      <div>
        <strong>{t('ClickSend SMS connection')}</strong>
        <p>{!connection ? t('Checking configuration…') : connection.configured
          ? connection.lastTestSuccessAt ? t('API credentials verified by a test request') : t('Credentials configured; not yet verified')
          : t('Credentials not configured')}</p>
        {connection && <small>
          {t('Mode:')} {connection.mode === 'preview' ? t('Preview only') : t('ClickSend live mode')}
          {' · '}{connection.testOnly ? t('Test recipients only') : t('Live recipient restrictions disabled')}
        </small>}
      </div>
      <button type="button" className="outline-btn small-btn" disabled={!connection?.configured || busy}
        onClick={() => void testConnection()}>
        {busy ? t('Testing…') : t('Test ClickSend API')}
      </button>
    </div>
    {connection && !connection.configured && <p className="sms-connection-hint">
      {t('Add CLICKSEND_USERNAME and CLICKSEND_API_KEY to the local .env file, then restart the CRM backend. Never paste API keys into the chat or GitHub.')}
    </p>}
    {connection?.configured && connection.mode === 'preview' && <p className="sms-connection-hint">
      {t('Connection testing is available in preview mode. To actually send a test SMS, enable clicksend mode and restrict the destination to your own SMS_TEST_PHONE.')}
    </p>}
    {connection?.configured && connection.mode === 'clicksend' && connection.testOnly && !connection.testPhoneConfigured && <p className="sms-connection-hint">
      {t('Live test sending is restricted to ClickSend non-delivering test numbers. To test receipt on your own phone, configure SMS_TEST_PHONE locally.')}
    </p>}
    {notice && <p className="sms-connection-success" role="status">{notice}</p>}
    {error && <p className="sms-connection-error" role="alert">{error}</p>}
  </section>
}
