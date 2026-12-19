import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client';

const FALLBACK_TERMS = [
  ['Operating Hours', 'Our service operates Monday through Saturday from 11:30 AM to 7:00 PM IST. We are closed on Sundays and configured National Holidays unless opened by Admin.'],
  ['After-Hours Requests', 'New buy, sell, and transfer requests cannot be placed outside operating hours, though existing tickets, statements, and support remain accessible.'],
  ['Token Settlements', 'Use the Admin-issued 7-field token, upload your paid receipt image, wait for Admin confirmation, and submit matching QR + checksum-valid TRON address (USDT) or destination token (AED / Domestic).'],
  ['Pending Payments & Refunds', 'If an order remains pending after payment due to service issues, refunds are processed within a maximum of 24 hours regardless of Sundays or holidays.'],
  ['Referral-Only Access', 'This platform operates strictly on a referral basis. Selling products to the desk requires upline referral confirmation unless direct sell is open.'],
  ['Privacy & Disputes', 'Personal details and transaction histories are strictly confidential. In the event of any dispute, the trading desk decision shall be final.'],
];

const FALLBACK_SAFETY = [
  'Keep your Client ID and Quick PIN completely private.',
  'Use a dedicated device for wallet operations rather than general browsing.',
  'Beware of unrealistic off-market rates that seem too good to be true.',
  'Keep wallet software updated and avoid in-person table-to-table deals with strangers.',
  'Verify the TRON address and QR image carefully before submitting delivery details.',
];

export default function GuidePage() {
  const [terms, setTerms] = useState(FALLBACK_TERMS);
  const [safety, setSafety] = useState(FALLBACK_SAFETY);

  useEffect(() => {
    apiRequest('/api/policies')
      .then((res) => {
        if (Array.isArray(res.terms) && res.terms.length) setTerms(res.terms);
        if (Array.isArray(res.safety) && res.safety.length) setSafety(res.safety);
      })
      .catch(() => {});
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <div className="eyebrow">Governance & Risk</div>
          <h1 className="page-title">Desk Policies & Wallet Safety</h1>
          <p className="page-subtitle">Operating standards and security checklist for all SSTT clients.</p>
        </div>
      </div>

      <div className="grid-two">
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Terms & Operating Rules</h2>
          {terms.map(([title, body]) => (
            <div key={title} style={{ padding: 12, borderRadius: 12, background: '#f8f6f1' }}>
              <strong style={{ fontSize: 13.5 }}>{title}</strong>
              <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>{body}</p>
            </div>
          ))}
        </section>

        <section className="card-obsidian" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 18, color: '#f3dc98' }}>Wallet Safety Measures</h2>
          <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13.5, color: '#e2e8f0', lineHeight: 1.55 }}>
            {safety.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
