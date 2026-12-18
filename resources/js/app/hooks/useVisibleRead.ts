import { useEffect, useRef } from 'react';

// A distinct snapshot needs its own foreground visibility interval.
export function useVisibleRead<T extends HTMLElement>(key: string | null, onRead: () => Promise<boolean>) {
    const element = useRef<T>(null);
    const callback = useRef(onRead);
    callback.current = onRead;
    useEffect(() => {
        if (!key || !element.current) return;
        let visible = false;
        let busy = false;
        let done = false;
        let stopped = false;
        let timer: number | undefined;
        const update = () => {
            window.clearTimeout(timer);
            if (!visible || document.hidden || busy || done || stopped) return;
            timer = window.setTimeout(async () => {
                if (document.hidden || stopped || !visible) return;
                busy = true;
                done = await callback.current();
                busy = false;
                if (!done && !stopped) timer = window.setTimeout(update, 5000);
            }, 500);
        };
        const observer = new IntersectionObserver(([entry]) => {
            // Tall image messages need not fit entirely in the viewport.
            const required = Math.min(entry.boundingClientRect.height, entry.rootBounds?.height ?? innerHeight,
                element.current?.closest('[data-message-scroll]')?.clientHeight ?? Infinity) * 0.6;
            visible = entry.isIntersecting && entry.intersectionRect.height >= required;
            update();
        }, { threshold: Array.from({ length: 101 }, (_, i) => i / 100) });
        observer.observe(element.current);
        document.addEventListener('visibilitychange', update);
        return () => {
            stopped = true;
            observer.disconnect();
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', update);
        };
    }, [key]);
    return element;
}
