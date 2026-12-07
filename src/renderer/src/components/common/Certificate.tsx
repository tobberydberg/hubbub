import { ShieldAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CertificateInfo } from '@shared/ipc'
import { dateLocale } from '@renderer/lib/locale'

/** Chromium errors that trusting the certificate can resolve. */
export function isCertificateError(message: string | undefined | null): boolean {
  return !!message && /ERR_CERT_|ERR_SSL_PINNED|certificate/i.test(message)
}

/** "sha256/<base64>" → "AB:CD:…", the form browsers and openssl show. */
export function fingerprintHex(fingerprint: string): string {
  const b64 = fingerprint.replace(/^sha256\//, '')
  try {
    return Array.from(atob(b64), (c) => c.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase()).join(':')
  } catch {
    return fingerprint
  }
}

const REASONS = {
  'net::ERR_CERT_AUTHORITY_INVALID': 'authorityInvalid',
  'net::ERR_CERT_COMMON_NAME_INVALID': 'nameInvalid',
  'net::ERR_CERT_DATE_INVALID': 'dateInvalid'
} as const

function commonName(dn: string): string {
  return /CN=([^,]+)/.exec(dn)?.[1] ?? dn
}

export function CertificateDetails({ cert }: { cert: CertificateInfo }) {
  const { t } = useTranslation()
  const reason = REASONS[cert.error as keyof typeof REASONS]
  const date = (ts: number): string =>
    new Date(ts * 1000).toLocaleDateString(dateLocale(), { dateStyle: 'medium' })
  return (
    <div className="cert-details">
      <div className="cert-warning">
        <ShieldAlert size={20} />
        <div>
          <b>{t('certificate.notTrusted', { host: cert.host })}</b>
          <p>
            {reason ? t(`certificate.reasons.${reason}`) : t('certificate.refused', { error: cert.error })}
          </p>
          <p>{t('certificate.advice', { host: cert.host })}</p>
        </div>
      </div>
      <dl>
        <dt>{t('certificate.issuedTo')}</dt>
        <dd>{commonName(cert.subject)}</dd>
        <dt>{t('certificate.issuedBy')}</dt>
        <dd>{commonName(cert.issuer)}</dd>
        <dt>{t('certificate.valid')}</dt>
        <dd>
          {date(cert.validFrom)} – {date(cert.validUntil)}
        </dd>
        <dt>{t('certificate.fingerprint')}</dt>
        <dd className="mono">{fingerprintHex(cert.fingerprint)}</dd>
      </dl>
    </div>
  )
}
