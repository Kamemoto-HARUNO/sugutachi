import { useEffect, useState } from 'react';
import { apiRequest, unwrapData } from '../lib/api';
import type { ApiEnvelope } from '../lib/types';
import { useAuth } from './useAuth';

export function useFavoritesData<T>(path: string) {
    const { token } = useAuth();
    const [data, setData] = useState<T>();
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (!token) return;
        const controller = new AbortController();
        const { signal } = controller;
        setFailed(false);
        setData(undefined);
        void apiRequest<ApiEnvelope<T>>(path, { token, signal })
            .then((payload) => {
                if (!signal.aborted) setData(unwrapData(payload));
            })
            .catch(() => {
                if (!signal.aborted) setFailed(true);
            });
        return () => controller.abort();
    }, [path, token, attempt]);

    return { data, setData, failed, retry: () => setAttempt((value) => value + 1) };
}
