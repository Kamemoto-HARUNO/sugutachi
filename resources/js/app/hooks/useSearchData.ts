import { useEffect, useState } from 'react';
import { ApiError, apiRequest } from '../lib/api';
import type { ApiEnvelope } from '../lib/types';

// Keep results tied to their exact conditions, including while a previous request is completing.
export function useSearchData<T>(path: string | null, token: string | null) {
    const [revision, setRevision] = useState(0);
    const [response, setResponse] = useState<{
        path: string;
        token: string;
        revision: number;
        data?: T[];
        hasMore?: boolean;
        error?: string;
        updated?: Date;
    } | null>(null);

    useEffect(() => {
        if (!path || !token) {
            setResponse(null);
            return;
        }
        const controller = new AbortController();
        const { signal } = controller;
        void apiRequest<ApiEnvelope<T[]> & { meta?: { has_more?: boolean } }>(path, { token, signal })
            .then((payload) => {
                if (!signal.aborted)
                    setResponse({
                        path,
                        token,
                        revision,
                        data: payload.data,
                        hasMore: payload.meta?.has_more,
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
        hasMore: current?.hasMore ?? false,
        error: current?.error,
        updated: current?.updated,
        loading: Boolean(path && !current),
        reload: () => setRevision((value) => value + 1),
    };
}

export const homePreviewLimit = 4;
