import { formatTokenLines, shareViaWhatsApp } from '../utils/format';
import { useAuth } from '../context/AuthContext';

export default function TokenCard({ title, token }) {
  const { notify } = useAuth();
  if (!token) return null;

  const copyToken = async () => {
    try {
      await navigator.clipboard.writeText(formatTokenLines(token));
      notify(`${title} copied to clipboard.`, 'success');
    } catch {
      notify('Copy failed. Please copy manually.', 'error');
    }
  };

  const rows = [
    ['1. Denomination', token.denomination],
    ['2. Serial Number', token.serial],
    ['3. Holder Name', token.holder || token.name],
    ['4. Mobile', token.mobile],
    ['5. City', token.city],
    ['6. Amount', token.amount],
    ['7. Remarks', token.remarks || '—'],
  ];

  return (
    <div
      style={{
        background: '#0f172a',
        color: '#f8fafc',
        borderRadius: 14,
        padding: 16,
        border: '1px solid rgba(226, 190, 100, 0.35)',
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <strong style={{ color: '#f3dc98', fontSize: 13.5 }}>{title}</strong>
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" className="btn btn-gold btn-sm" onClick={copyToken}>
            Copy 7 Fields
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            style={{ background: '#047857', color: '#fff', borderColor: '#059669' }}
            onClick={() => shareViaWhatsApp(formatTokenLines(token), title)}
          >
            WhatsApp
          </button>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 8 }}>
        {rows.map(([label, val]) => (
          <div key={label} style={{ background: 'rgba(255,255,255,0.05)', padding: '7px 10px', borderRadius: 8 }}>
            <div style={{ fontSize: 10.5, color: '#94a3b8', fontWeight: 700 }}>{label}</div>
            <div className="font-mono" style={{ fontSize: 12.5, fontWeight: 600, marginTop: 2, wordBreak: 'break-word' }}>
              {val || '—'}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
