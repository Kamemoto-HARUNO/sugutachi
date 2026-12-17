import { useEffect, useRef, type ReactNode } from 'react';

export function SettingsDialog({
    title,
    children,
    action,
    dirty,
    busy,
    error,
    submit,
    cancel,
}: {
    title: string;
    children: ReactNode;
    action: string;
    dirty: boolean;
    busy: boolean;
    error: string;
    submit: () => void;
    cancel: () => void;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const dialog = ref.current!;
        const previous = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        dialog.showModal();
        // Keep the footer inside the visible part of the screen when the keyboard opens.
        const viewport = window.visualViewport;
        function resize() {
            if (!viewport) return;
            dialog.style.height = viewport.height + 'px';
            dialog.style.top = viewport.offsetTop + 'px';
            dialog.style.bottom = 'auto';
        }
        resize();
        viewport?.addEventListener('resize', resize);
        viewport?.addEventListener('scroll', resize);
        return () => {
            viewport?.removeEventListener('resize', resize);
            viewport?.removeEventListener('scroll', resize);
            dialog.close();
            document.body.style.overflow = previous;
        };
    }, []);
    useEffect(() => {
        if (!dirty) return;
        const warn = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = true;
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [dirty]);

    function close() {
        if (!busy && (!dirty || window.confirm('保存していない変更を破棄しますか？'))) cancel();
    }

    return (
        <dialog
            ref={ref}
            aria-labelledby="settings-dialog-title"
            onCancel={(e) => {
                e.preventDefault();
                close();
            }}
            className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-transparent p-0 text-[#17202b] backdrop:bg-slate-950/45 open:flex open:items-center open:justify-center sm:p-5"
        >
            <form
                onSubmit={(event) => {
                    event.preventDefault();
                    if (!busy && dirty) submit();
                }}
                className="flex h-full w-full max-w-[580px] flex-col overflow-hidden bg-[#f5f6f7] sm:h-auto sm:max-h-full sm:rounded-2xl sm:shadow-xl"
            >
                <header className="grid min-h-14 shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-slate-200 bg-white px-4 pt-[env(safe-area-inset-top)]">
                    <button
                        type="button"
                        disabled={busy}
                        onClick={close}
                        className="min-h-11 justify-self-start text-[13px] font-semibold text-slate-600"
                    >
                        キャンセル
                    </button>
                    <h2 id="settings-dialog-title" className="text-base font-bold">
                        {title}
                    </h2>
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:flex-auto sm:px-5">
                    <fieldset className="min-w-0 space-y-3" disabled={busy}>
                        {children}
                    </fieldset>
                </div>
                <footer className="shrink-0 border-t border-slate-200 bg-white px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
                    {error && (
                        <p role="alert" className="mb-2 text-sm font-medium text-rose-800">
                            {error}
                        </p>
                    )}
                    <button
                        type="submit"
                        disabled={busy || !dirty}
                        className="min-h-12 w-full rounded-xl bg-[#19543f] text-[15px] font-bold text-white hover:bg-[#103e2e] disabled:opacity-50"
                    >
                        {busy ? '処理中…' : action}
                    </button>
                </footer>
            </form>
        </dialog>
    );
}
