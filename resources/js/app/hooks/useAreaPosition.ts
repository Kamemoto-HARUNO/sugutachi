import { useLayoutEffect, useRef, type MouseEvent } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';

type Position = { top: number; href?: string; offset?: number };
const positions = new Map<string, Position>();

export function useAreaPosition(phase: 'loading' | 'error' | 'ready') {
    const { key } = useLocation();
    const navigation = useNavigationType();
    const root = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const element = root.current;
        if (!element) return;
        // Query-only page changes don't trigger the app's pathname scroll reset.
        if (phase === 'loading') {
            window.scrollTo(0, 0);
            return;
        }

        if (phase === 'error') {
            const message = element.querySelector('[role="alert"], [role="status"]');
            message?.scrollIntoView({ block: 'nearest' });
            return;
        }

        const saved = positions.get(key);
        const link = saved?.href && Array.from(element.querySelectorAll('a')).find((a) => a.href === saved.href);
        if (link) {
            link.focus({ preventScroll: true });
        } else if (navigation !== 'POP' && document.activeElement === document.body) {
            element.querySelector('h1')?.focus({ preventScroll: true });
        }
        // Online status can change the order while the user is reading a profile.
        const top = link && saved?.offset != null
            ? window.scrollY + link.getBoundingClientRect().top - saved.offset
            : saved?.top ?? 0;
        window.scrollTo(0, top);

        if (!saved && positions.size >= 30) positions.delete(positions.keys().next().value!);
        const remember = (event?: Event) => {
            const target = event?.target instanceof Element ? event.target.closest('a') : null;
            const active = target ?? document.activeElement;
            const anchor = active instanceof HTMLAnchorElement && element.contains(active) ? active : null;
            const rect = anchor?.getBoundingClientRect();
            const visible = rect && rect.top < window.innerHeight && rect.bottom > 0;
            positions.set(key, {
                top: window.scrollY,
                href: visible ? anchor?.href : undefined,
                offset: visible ? rect.top : undefined,
            });
        };
        remember();
        window.addEventListener('scroll', remember, { passive: true });
        element.addEventListener('focusin', remember);
        element.addEventListener('click', remember);
        return () => {
            window.removeEventListener('scroll', remember);
            element.removeEventListener('focusin', remember);
            element.removeEventListener('click', remember);
        };
    }, [key, navigation, phase]);
    return root;
}

export function useAreaReturn(fallback: string) {
    const { state } = useLocation();
    const navigate = useNavigate();
    const area = state?.areaList;
    if (typeof area?.path !== 'string' || !/^\/gay-massage\/[a-z0-9-]+(?:\?page=\d+)?$/.test(area.path)) {
        return { to: fallback };
    }
    return {
        to: area.path as string,
        onClick(event: MouseEvent<HTMLAnchorElement>) {
            if (!positions.has(area.key) || event.button || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
            event.preventDefault();
            navigate(-1);
        },
    };
}
