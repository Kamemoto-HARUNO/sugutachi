import { useMemo, useSyncExternalStore } from 'react';
import type { PreparedBookingMessageImage } from './bookingMessageImages';

interface Draft {
    body: string;
    title: string;
    category: string;
    image: PreparedBookingMessageImage | null;
    busy: 'sending' | 'preparing' | null;
    error: string;
}

const initial: Draft = { body: '', title: '', category: 'service', image: null, busy: null, error: '' };
// Keep files and text in this tab only. Async completions may only update the snapshot they started from.
const drafts = new Map<string, Draft>();
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
export function clearSupportDrafts() {
    drafts.clear();
    listeners.forEach((listener) => listener());
}

// Only unsent member inquiries can be offered for resumption, never messages in an existing thread.
export function newInquiryDrafts(account: string, role: string) {
    const result: { id: string; category: string; title: string }[] = [];
    for (const [key, draft] of drafts) {
        const [owner, mode, id] = JSON.parse(key);
        if (owner === account && mode === role && typeof id === 'string' && id.startsWith('new:')) {
            result.push({ id, category: draft.category, title: draft.title });
        }
    }
    return result;
}

export function useSupportDraft(account: string, role: string, id: string, category = initial.category) {
    const key = JSON.stringify([account, role, id]);
    // A category from Help only applies until the member starts editing their own draft.
    const empty = useMemo(() => (category === initial.category ? initial : { ...initial, category }), [category]);
    const current = () => drafts.get(key) ?? empty;
    const draft = useSyncExternalStore(subscribe, current);
    function change(patch: Partial<Draft>, expected = draft) {
        if (current() !== expected) return;
        const value = { ...expected, ...patch };
        if (
            !value.body &&
            !value.image &&
            !value.title &&
            !value.busy &&
            !value.error &&
            value.category === empty.category
        ) {
            drafts.delete(key);
        } else drafts.set(key, value);
        listeners.forEach((listener) => listener());
        return value;
    }
    return { draft, change, reset: (expected: Draft) => change(empty, expected) };
}
