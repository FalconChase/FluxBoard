import { createContext, useContext, useState } from 'react';
import { buttonStyle, hintStyle } from './MarketFields';
import { theme } from './theme';

/** Plays one reveal on the canvas: a node id, `a:<annotation id>` or `e:<edge id>`. */
export const RevealPreviewContext = createContext<(key: string) => void>(() => {});

/** The Initially Hidden switch and Preview Reveal button of one object. */
export function RevealFields({ previewKey, hidden, onChange }: { previewKey: string; hidden: boolean; onChange: (hidden: boolean) => void }) {
  const preview = useContext(RevealPreviewContext);
  const [, setRevision] = useState(0);
  return (
    <div style={{ margin: '10px 0' }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: theme.text1, marginBottom: 6 }}>
        <input
          type="checkbox"
          checked={hidden}
          onChange={(e) => {
            onChange(e.target.checked);
            setRevision((r) => r + 1);
          }}
        />
        Initially Hidden
      </label>
      <button type="button" style={{ ...buttonStyle, width: '100%' }} onClick={() => preview(previewKey)}>
        Preview Reveal
      </button>
      {hidden && <p style={hintStyle}>Not drawn until a Reveal or Cascade cue on the Timeline shows it. It stays faint here while paused.</p>}
    </div>
  );
}
