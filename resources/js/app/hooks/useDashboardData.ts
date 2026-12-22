import { useCallback, useEffect, useState } from 'react';
import { apiRequest, unwrapData } from '../lib/api';
import type { ApiEnvelope, CampaignOfferRecord } from '../lib/types';
import { useAuth } from './useAuth';

// Panels load independently, so a failed request never hides the other panels.
export function useDashboardData<T>(path: string, refreshMs?: number) {
    const { token } = useAuth();
    const [data, setData] = useState<T>();
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (!token) return;
        const controller = new AbortController();
        const { signal } = controller;
        let pending = false;
        async function load() {
            if (pending) return;
            pending = true;
            try {
                const payload = await apiRequest<ApiEnvelope<T>>(path, { token, signal });
                if (!signal.aborted) {
                    setData(unwrapData(payload));
                    setFailed(false);
                }
            } catch {
                if (!signal.aborted) setFailed(true);
            } finally {
                pending = false;
            }
        }
        function refresh() {
            if (!document.hidden) void load();
        }
        void load();
        const timer = refreshMs ? window.setInterval(refresh, refreshMs) : undefined;
        document.addEventListener('visibilitychange', refresh);
        window.addEventListener('focus', refresh);
        return () => {
            controller.abort();
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', refresh);
            window.removeEventListener('focus', refresh);
        };
    }, [path, token, attempt]);

    const retry = useCallback(() => {
        setFailed(false);
        setData(undefined);
        setAttempt((value) => value + 1);
    }, []);
    return { data, failed, retry };
}

// Ask the server for the new status when a displayed offer reaches its deadline.
export function useCampaignOffers() {
    const result = useDashboardData<CampaignOfferRecord[]>('/me/campaign-offers');
    const { data, retry } = result;
    useEffect(() => {
        if (!data) return;
        const now = Date.now();
        const upcoming = data
            .filter((o) => o.status === 'available' && o.offer_expires_at)
            .map((o) => Date.parse(o.offer_expires_at!) - now)
            .filter((delay) => delay > 0);
        if (!upcoming.length) return;
        const timer = window.setTimeout(retry, Math.min(...upcoming, 86400000) + 1000);
        return () => window.clearTimeout(timer);
    }, [data, retry]);
    return result;
}
