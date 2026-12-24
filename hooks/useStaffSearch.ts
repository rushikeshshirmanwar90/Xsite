import { type FoundStaff, searchStaff } from '@/services/staffRequestService';
import { serverMessage } from '@/utils/serverMessage';
import { readiness } from '@/utils/staffSearch';
import { useEffect, useState } from 'react';

const TYPING_PAUSE_MS = 350;

/**
 * Searches every registered staff member by itself once typing pauses. An answer
 * to an older text is dropped; earlier results stay in `shown` while the next load.
 */
export function useStaffSearch(text: string, enabled = true) {
  const [results, setResults] = useState<{ query: string; staff: FoundStaff[] } | null>(null);
  const [failure, setFailure] = useState<{ query: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  const query = text.trim().replace(/\s+/g, ' ');
  const { ready: typedEnough, hint } = readiness(query);
  const ready = enabled && typedEnough;

  useEffect(() => {
    if (!ready) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const staff = await searchStaff(query);
        if (current) { setResults({ query, staff }); setFailure(null); }
      } catch (e) {
        if (current) setFailure({ query, message: serverMessage(e, 'Could not search. Check your connection and try again.') });
      }
    }, TYPING_PAUSE_MS);
    return () => { current = false; clearTimeout(timer); };
  }, [query, ready, attempt]);

  const failed = ready && failure?.query === query ? failure.message : null;
  return {
    query,
    ready,
    hint,
    failed,
    searching: ready && !failed && results?.query !== query,
    shown: ready && !failed ? results : null,
    setResults,
    retry: () => { setFailure(null); setAttempt((n) => n + 1); },
  };
}
