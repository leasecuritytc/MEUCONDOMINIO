'use client';

import { useState } from 'react';
import { buttonSecondary } from '@/components/ui/field';

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={buttonSecondary}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 3000);
        } catch {
          /* sem permissão da área de transferência */
        }
      }}
    >
      <span aria-live="polite">{done ? 'Copiado ✓' : label}</span>
    </button>
  );
}
