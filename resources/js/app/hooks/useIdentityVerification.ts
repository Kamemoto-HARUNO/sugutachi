import { useCallback, useEffect, useState } from 'react';
import { ApiError, apiRequest } from '../lib/api';
import { verificationState } from '../lib/userVerification';
import type { ApiEnvelope, IdentityVerificationRecord } from '../lib/types';
import { useAuth } from './useAuth';

export async function getLatestVerification(token: string, signal?: AbortSignal) {
    try {
        const { data } = await apiRequest<ApiEnvelope<IdentityVerificationRecord>>('/me/identity-verification', {
            token,
            signal,
        });
        if (!data?.status || typeof data.status !== 'string') throw new Error('Invalid verification response');
        return data;
    } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
    }
}

export function useIdentityVerification() {
    const { token, account, refreshAccount } = useAuth();
    const [record, setRecord] = useState<IdentityVerificationRecord | null>(null);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [revision, setRevision] = useState(0);
    const reload = useCallback(() => setRevision((value) => value + 1), []);

    useEffect(() => {
        if (!token) return;
        const controller = new AbortController();
        const { signal } = controller;
        setLoading(true);
        setFailed(false);
        void getLatestVerification(token, signal)
            .then((latest) => {
                if (!signal.aborted) setRecord(latest);
            })
            .catch(() => {
                if (!signal.aborted) setFailed(true);
            })
            .finally(() => {
                if (!signal.aborted) setLoading(false);
            });
        return () => controller.abort();
    }, [token, revision]);

    const accountRecord = account?.latest_identity_verification;
    const outOfSync =
        !!record &&
        (record.status !== accountRecord?.status || record.is_age_verified !== accountRecord?.is_age_verified);
    useEffect(() => {
        if (outOfSync) void refreshAccount().catch(() => {});
    }, [outOfSync, refreshAccount, record]);

    return {
        record,
        setRecord,
        loading,
        failed: failed || (!loading && !record && !!accountRecord),
        reload,
        outOfSync,
        ...verificationState(record),
        pending: record?.status === 'pending',
        rejected: record?.status === 'rejected',
    };
}
