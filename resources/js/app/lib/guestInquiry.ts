import { useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { apiRequest, getFieldError } from './api';
import { trackContactSubmitComplete } from './analytics';
import { emailError, requestMessage, type FieldErrors } from './authForm';
import type { ApiEnvelope, ContactInquirySubmissionRecord } from './types';

type Fields = { name: string; email: string; message: string; category: string };
type Inquiry = Fields & {
    entry?: string;
    validation: number;
    errors: FieldErrors;
    sending: boolean;
    receipt?: ContactInquirySubmissionRecord;
    attempt?: { id: string; fields: Fields };
};

// Tab memory only. A late response must never change a subsequent session.
const empty: Inquiry = { name: '', email: '', message: '', category: '', sending: false, validation: 0, errors: {} };
let drafts: Inquiry[] = [];
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
function update(next: Inquiry[]) {
    drafts = next;
    listeners.forEach((listener) => listener());
}
export function clearGuestInquiry() {
    if (drafts.length) update([]);
}

export function useGuestInquiry(initialCategory?: string) {
    const { key: entry } = useLocation();
    const snapshot = useSyncExternalStore(subscribe, () => drafts);
    // Back restores that form. A different FAQ topic must not inherit another topic's message.
    const latest = snapshot[0];
    const state =
        latest?.sending || latest?.receipt
            ? latest
            : (snapshot.find((item) => item.entry === entry) ??
              snapshot.find((item) => !initialCategory || item.category === initialCategory) ??
              empty);
    const category = state.category || initialCategory || 'service';
    function save(next: Inquiry) {
        update([next, ...snapshot.filter((item) => item !== state)]);
    }
    function edit(key: keyof Fields, value: string) {
        if (drafts !== snapshot || state.sending || state.receipt) return;
        const errors = { ...state.errors };
        delete errors[key];
        delete errors.form;
        save({ ...state, entry, category, [key]: value, errors });
    }
    async function submit() {
        if (drafts !== snapshot || state.sending || state.receipt) return;
        const fields = { name: state.name.trim(), email: state.email.trim(), message: state.message.trim(), category };
        const errors: FieldErrors = {};
        if (!fields.name) errors.name = 'お名前を入力してください。';
        const issue = emailError(fields.email);
        if (issue) errors.email = issue;
        const length = [...fields.message].length;
        if (length < 10 || length > 5000) errors.message = 'お問い合わせ内容は10〜5,000文字で入力してください。';
        if (Object.keys(errors).length) {
            save({ ...state, entry, category, validation: state.validation + 1, errors });
            return;
        }

        const last = state.attempt;
        const attempt =
            last && JSON.stringify(last.fields) === JSON.stringify(fields) ? last : { fields, id: crypto.randomUUID() };
        const pending = { ...state, entry, category, attempt, sending: true, errors: {} };
        save(pending);
        let record: ContactInquirySubmissionRecord;
        try {
            const response = await apiRequest<ApiEnvelope<ContactInquirySubmissionRecord>>('/contact', {
                method: 'POST',
                body: { ...fields, submission_id: attempt.id },
            });
            if (!response?.data?.public_id) throw new Error();
            record = response.data;
        } catch (error) {
            if (drafts[0] !== pending) return;
            for (const key of ['name', 'email', 'message']) {
                const issue = getFieldError(error, key);
                if (issue) errors[key] = issue;
            }
            if (!Object.keys(errors).length)
                errors.form =
                    getFieldError(error, 'category') ??
                    requestMessage(error, '送信結果を確認できませんでした。通信状況をご確認ください。');
            save({ ...pending, sending: false, validation: state.validation + 1, errors });
            return;
        }
        if (drafts[0] !== pending) return;
        save({ ...empty, receipt: record, email: fields.email });
        trackContactSubmitComplete({ inquiry_id: record.public_id, category, is_logged_in: false });
    }
    function startAnother() {
        if (drafts === snapshot && state.receipt) update(snapshot.slice(1));
    }
    return { ...state, category, edit, submit, startAnother };
}
