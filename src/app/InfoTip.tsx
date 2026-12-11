import { useState, type ReactNode } from 'react';
import { hintStyle } from './MarketFields';
import { theme } from './theme';

/** A small "i" that opens the explanation under it, so a panel shows the
 * controls first and the long description only when asked for. */
export function InfoTip({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ margin: '-2px 0 6px' }}>
      <button
        type="button"
        aria-label="More info"
        aria-expanded={open}
        title="More info"
        onClick={() => setOpen((o) => !o)}
        style={{
          width: 16,
          height: 16,
          padding: 0,
          borderRadius: '50%',
          border: `1px solid ${theme.borderStrong}`,
          background: open ? theme.borderStrong : 'transparent',
          color: theme.text2,
          fontSize: 10,
          fontWeight: 700,
          fontStyle: 'italic',
          lineHeight: '14px',
          cursor: 'pointer',
        }}
      >
        i
      </button>
      {open && <div style={{ ...hintStyle, marginTop: 4, marginBottom: 0 }}>{children}</div>}
    </div>
  );
}
