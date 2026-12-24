import { createContext, useContext, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';

type Guard = { index: number | undefined; allow: () => boolean };
const PageLeaveContext = createContext<RefObject<Guard | null> | null>(null);

export function PageLeaveProvider({ children }: { children: ReactNode }) {
    const guard = useRef<Guard | null>(null);

    // Mount inside BrowserRouter so this layout effect runs before the router subscribes.
    // The active editor must still be mounted when a history traversal is cancelled.
    useLayoutEffect(() => {
        let restoreScroll: number | null = null;
        const checkHistory = (event: PopStateEvent) => {
            const index = guard.current?.index;
            const nextIndex = event.state?.idx;
            if (index == null || !Number.isInteger(nextIndex)) return;
            if (nextIndex === index) {
                if (restoreScroll !== null) {
                    const top = restoreScroll;
                    restoreScroll = null;
                    window.requestAnimationFrame(() => window.scrollTo({ top, behavior: 'instant' }));
                }
                return;
            }
            if (guard.current?.allow()) return;
            // Revisit the original entry without pushing duplicates onto the back stack.
            event.stopImmediatePropagation();
            restoreScroll = window.scrollY;
            window.history.go(index - nextIndex);
        };
        window.addEventListener('popstate', checkHistory, true);
        return () => window.removeEventListener('popstate', checkHistory, true);
    }, []);

    return <PageLeaveContext.Provider value={guard}>{children}</PageLeaveContext.Provider>;
}

export function useConfirmPageLeave() {
    const guard = useContext(PageLeaveContext);
    return () => guard?.current?.allow() ?? true;
}

export function usePageLeaveWarning(dirty: boolean, saving: boolean, confirmDiscard: () => boolean) {
    const guard = useContext(PageLeaveContext);
    useLayoutEffect(() => {
        if (!guard || (!dirty && !saving)) return;
        const allow = () => !saving && confirmDiscard();
        guard.current = { index: window.history.state?.idx, allow };

        const warn = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = true;
        };
        const checkLink = (event: MouseEvent) => {
            if (
                event.defaultPrevented ||
                event.button !== 0 ||
                event.ctrlKey ||
                event.metaKey ||
                event.shiftKey ||
                event.altKey
            )
                return;
            const link = event.target instanceof Element && event.target.closest('a');
            if (!link || link.target || link.origin !== window.location.origin) return;
            if (!allow()) {
                event.preventDefault();
                event.stopPropagation();
            }
        };
        window.addEventListener('beforeunload', warn);
        document.addEventListener('click', checkLink, true);
        return () => {
            guard.current = null;
            window.removeEventListener('beforeunload', warn);
            document.removeEventListener('click', checkLink, true);
        };
    }, [guard, dirty, saving, confirmDiscard]);
}
