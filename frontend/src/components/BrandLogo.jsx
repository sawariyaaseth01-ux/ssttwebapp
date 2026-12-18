export default function BrandLogo({ compact = false }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <img
        src="/sstt-logo.jpg"
        alt="SSTT"
        style={{
          width: compact ? 36 : 42,
          height: compact ? 36 : 42,
          borderRadius: 10,
          objectFit: 'cover',
          border: '1px solid rgba(237, 205, 133, 0.5)',
          background: '#0b1c31',
        }}
      />
      <div style={{ lineHeight: 1.15 }}>
        <div
          style={{
            fontSize: compact ? 16 : 18,
            fontWeight: 800,
            letterSpacing: '0.04em',
            color: '#edcd85',
          }}
        >
          SSTT
        </div>
        {!compact && (
          <div
            style={{
              fontSize: 10.5,
              letterSpacing: '0.09em',
              textTransform: 'uppercase',
              color: '#9fb0c4',
              fontWeight: 600,
            }}
          >
            Sanwariya Seth Trust
          </div>
        )}
      </div>
    </div>
  );
}
