const SETTLEMENT_STAGES = [
  'Requested',
  'Quoted',
  'Accepted',
  'Token issued',
  'Receipt submitted',
  'Payment confirmed',
  'Delivery details received',
  'Office notified',
  'Settled',
];

export default function OrderStepper({ phase }) {
  if (phase === 'Cancelled') {
    return (
      <div className="badge badge-closed" style={{ padding: '8px 14px', fontSize: 13 }}>
        Order Cancelled — Assigned token returned to open pool
      </div>
    );
  }

  const currentIdx = SETTLEMENT_STAGES.indexOf(phase);

  return (
    <div className="stepper" aria-label="Settlement progress">
      {SETTLEMENT_STAGES.map((stage, idx) => {
        const isDone = currentIdx > idx || phase === 'Settled';
        const isCurrent = currentIdx === idx && phase !== 'Settled';
        return (
          <div key={stage} className={`step-node ${isDone ? 'done' : isCurrent ? 'current' : ''}`}>
            <div style={{ fontWeight: 800, marginBottom: 2 }}>
              {isDone ? '✓' : `${idx + 1}.`} {stage}
            </div>
            <div style={{ fontSize: 10.5, opacity: 0.78 }}>
              {isDone ? 'Completed' : isCurrent ? 'Active stage' : 'Pending'}
            </div>
          </div>
        );
      })}
    </div>
  );
}
