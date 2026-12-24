import { useEffect, useState } from 'react';
import { ApiError, apiRequest } from '../lib/api';
import type { ApiEnvelope } from '../lib/types';

// Keep results tied to their exact conditions, including while a previous request is completing.
export function useSearchData<T>(path: string | null, token: string | null) {
    const [revision, setRevision] = useState(0);
    const [response, setResponse] = useState<{
        path: string;
        token: string | null;
        revision: number;
        data?: T[];
        hasMore?: boolean;
        total?: number;
        error?: string;
        updated?: Date;
    } | null>(null);

    useEffect(() => {
        // Only the public directory accepts guests. Never fetch addresses without a session.
        if (!path || (!token && !path.startsWith('/public-therapists?'))) {
            setResponse(null);
            return;
        }
        const controller = new AbortController();
        const { signal } = controller;
        void apiRequest<ApiEnvelope<T[]> & { meta?: { has_more?: boolean; total?: number } }>(path, { token, signal })
            .then((payload) => {
                if (!Array.isArray(payload?.data)) throw new Error('Invalid search response');
                if (!signal.aborted)
                    setResponse({
                        path,
                        token,
                        revision,
                        data: payload.data,
                        hasMore: payload.meta?.has_more,
                        total: payload.meta?.total,
                        updated: new Date(),
                    });
            })
            .catch((error) => {
                if (!signal.aborted) {
                    setResponse({
                        path,
                        token,
                        revision,
                        error: error instanceof ApiError ? error.message : '読み込みに失敗しました。',
                    });
                }
            });
        return () => controller.abort();
    }, [path, token, revision]);

    const current =
        response && response.token === token && response.path === path && response.revision === revision
            ? response
            : null;
    return {
        data: current?.data,
        total: current?.total,
        hasMore: current?.hasMore ?? false,
        error: current?.error,
        updated: current?.updated,
        loading: Boolean(path && !current),
        reload: () => setRevision((value) => value + 1),
    };
}

export const homePreviewLimit = 4;
