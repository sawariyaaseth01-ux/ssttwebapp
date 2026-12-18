import { apiUrl } from '../api/client';
import { shareViaWhatsApp } from '../utils/format';

export default function ProofViewerModal({ proof, onClose }) {
  if (!proof) return null;

  const fullProofUrl = `${window.location.origin}${apiUrl(`/api/proofs/${proof.id}`)}`;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 17 }}>{proof.kind}</h3>
            <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>Authenticated Private Proof #{proof.id}</span>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
        <div style={{ background: '#0b121c', borderRadius: 14, padding: 14, textAlign: 'center' }}>
          <img
            src={apiUrl(`/api/proofs/${proof.id}`)}
            alt={proof.kind}
            style={{ maxWidth: '100%', maxHeight: '62vh', borderRadius: 10, objectFit: 'contain' }}
          />
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-outline"
            style={{ background: '#117153', color: '#fff', borderColor: '#117153' }}
            onClick={() => shareViaWhatsApp(`${proof.kind} (Proof #${proof.id})\n${fullProofUrl}`, 'SSTT Proof Document')}
          >
            Share via WhatsApp
          </button>
          <a href={apiUrl(`/api/proofs/${proof.id}/download`)} className="btn btn-gold">
            Download Image
          </a>
        </div>
      </div>
    </div>
  );
}
