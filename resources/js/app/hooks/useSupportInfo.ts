import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import type { ApiEnvelope, HelpFaqItem, ServiceMeta } from '../lib/types';

type SupportInfo = { '/help/faqs': HelpFaqItem[]; '/service-meta': ServiceMeta };

export function useSupportInfo<Path extends keyof SupportInfo>(path: Path) {
    const [data, setData] = useState<SupportInfo[Path]>();
    const [failed, setFailed] = useState(false);
    const [revision, setRevision] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        void apiRequest<ApiEnvelope<SupportInfo[Path]>>(path, { signal })
            .then(({ data }) => {
                if (
                    !data ||
                    (path === '/help/faqs'
                        ? !Array.isArray(data)
                        : !('contact' in data && typeof data.contact?.form_enabled === 'boolean'))
                )
                    throw new Error();
                if (!signal.aborted) setData(data);
            })
            .catch(() => {
                if (!signal.aborted) setFailed(true);
            });
        return () => controller.abort();
    }, [path, revision]);
    return {
        data,
        failed,
        retry: () => {
            setData(undefined);
            setFailed(false);
            setRevision((v) => v + 1);
        },
    };
}
