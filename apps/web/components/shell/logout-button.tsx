'use client';

import { clearAll } from '@/lib/field/store';

export function LogoutButton() {
  return (
    <form method="post" action="/api/auth/logout" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; void clearAll(true).finally(() => f.submit()); }}>
      <button
        type="submit"
        className="min-h-[44px] rounded-lg px-3 text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        Sair
      </button>
    </form>
  );
}
