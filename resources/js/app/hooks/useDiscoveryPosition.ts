import { useLayoutEffect, useRef, type MouseEvent } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';

type Position = { top: number; href?: string; offset?: number };
const positions = new Map<string, Position>();

export function revealSearchResult(root: HTMLElement | null) {
    const target = root?.querySelector('[role="alert"], [data-results] a, [data-empty]');
    if (!target) return;
    if (document.activeElement === document.body) {
        root?.querySelector<HTMLElement>('[data-empty], [data-summary] [role="status"]')?.focus({ preventScroll: true });
    }
    const rect = target.getBoundingClientRect();
    // At large text sizes keep the count and the start of a tall card together.
    if (rect.height > window.innerHeight * 0.75 && rect.bottom > window.innerHeight) {
        (root?.querySelector('[data-summary]') ?? target).scrollIntoView({ block: 'start' });
    } else {
        target.scrollIntoView({ block: 'nearest' });
    }
}

export function useDiscoveryPosition(phase: 'loading' | 'error' | 'ready', revealResults = false) {
    const { key } = useLocation();
    const navigation = useNavigationType();
    const root = useRef<HTMLDivElement>(null);
    const loadingTop = useRef(0);
    useLayoutEffect(() => {
        const element = root.current;
        if (!element) return;
        // Keep the controls in place when filtering. Page links start at the top.
        if (phase === 'loading') {
            if (!revealResults) window.scrollTo(0, 0);
            loadingTop.current = window.scrollY;
            return;
        }

        // A slow response must not undo scrolling while the request was in flight.
        const moved = Math.abs(window.scrollY - loadingTop.current) > 1;
        if (phase === 'error') {
            const message = element.querySelector('[role="alert"]') ?? element.querySelector('[role="status"]');
            if (!moved) message?.scrollIntoView({ block: 'nearest' });
            return;
        }

        const saved = positions.get(key);
        if (saved) {
            // Online status can change the order while the user is reading a profile.
            const link = saved.href && Array.from(element.querySelectorAll('a')).find((a) => a.href === saved.href);
            if (link) link.focus({ preventScroll: true });
            const top = link && saved.offset != null
                ? window.scrollY + link.getBoundingClientRect().top - saved.offset
                : saved.top;
            window.scrollTo(0, top);
        } else if (!moved && revealResults) {
            revealSearchResult(element);
        } else if (!moved && navigation !== 'POP' && document.activeElement === document.body) {
            element.querySelector('h1')?.focus({ preventScroll: true });
        }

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
    }, [key, navigation, phase, revealResults]);
    return root;
}

export function useDiscoveryReturn(fallback: string) {
    const { state } = useLocation();
    const navigate = useNavigate();
    const list = state?.areaList ?? state?.guestList;
    const path = list?.path;
    if (typeof path !== 'string' || !/^\/(?:gay-massage\/[a-z0-9-]+|therapists)?(?:\?[^#\\]*)?$/.test(path)) {
        return { to: fallback };
    }
    return {
        to: path,
        onClick(event: MouseEvent<HTMLAnchorElement>) {
            if (!positions.has(list.key) || event.button || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
            event.preventDefault();
            navigate(-1);
        },
    };
}
