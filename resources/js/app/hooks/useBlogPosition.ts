import { useLayoutEffect, useRef } from 'react';
import { useLocation, useOutletContext } from 'react-router-dom';

type Position = { top: number; link?: string; outlineOpen?: boolean };
export type BlogPositions = Map<string, Position>;

// The list and article mount before the requested content is tall enough to restore scroll.
export function useBlogPosition(ready: boolean) {
    const positions = useOutletContext<BlogPositions>();
    const { key } = useLocation();
    const content = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const root = content.current;
        if (!ready || !root) return;

        const saved = positions.get(key);
        const outline = root.querySelector('details');
        if (saved) {
            if (outline && saved.outlineOpen !== undefined) outline.open = saved.outlineOpen;
            const link = Array.from(root.querySelectorAll('a')).find((item) => item.href === saved.link);
            link?.focus({ preventScroll: true });
            window.scrollTo(0, saved.top);
        }

        const remember = () => {
            const active = document.activeElement;
            positions.set(key, {
                top: window.scrollY,
                link: active instanceof HTMLAnchorElement && root.contains(active) ? active.href : undefined,
                outlineOpen: outline?.open,
            });
        };
        if (!saved && positions.size >= 30) positions.delete(positions.keys().next().value!);
        remember();
        window.addEventListener('scroll', remember, { passive: true });
        root.addEventListener('focusin', remember);
        outline?.addEventListener('toggle', remember);
        return () => {
            window.removeEventListener('scroll', remember);
            root.removeEventListener('focusin', remember);
            outline?.removeEventListener('toggle', remember);
        };
    }, [key, positions, ready]);
    return content;
}
