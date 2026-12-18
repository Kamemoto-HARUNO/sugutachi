import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { useToast } from '../../hooks/useToast';
import { apiRequest } from '../../lib/api';
import type { MessageRole } from '../../lib/directMessages';
import { reactionLabels, type Reaction, type Reactions } from '../../lib/messageReactions';

const choices = Object.keys(reactionLabels) as Reaction[];

function ReactionPicker({ anchor, selected, choose, dismiss }: {
    anchor: RefObject<HTMLDivElement | null>;
    selected: Reaction | null;
    choose: (emoji: Reaction) => void;
    dismiss: () => void;
}) {
    const ref = useRef<HTMLDialogElement>(null);

    useLayoutEffect(() => {
        const dialog = ref.current!;
        const viewport = window.visualViewport;
        function position() {
            if (!anchor.current) return;
            const rect = anchor.current.getBoundingClientRect();
            const left = viewport?.offsetLeft ?? 0;
            const top = viewport?.offsetTop ?? 0;
            const right = left + (viewport?.width ?? innerWidth);
            const bottom = top + (viewport?.height ?? innerHeight);
            const x = rect.left + (rect.width - dialog.offsetWidth) / 2;
            const above = rect.top - dialog.offsetHeight - 10;
            const y = above >= top + 8 ? above : rect.bottom + 10;
            dialog.style.left = Math.max(left + 8, Math.min(x, right - dialog.offsetWidth - 8)) + 'px';
            dialog.style.top = Math.max(top + 8, Math.min(y, bottom - dialog.offsetHeight - 8)) + 'px';
        }
        dialog.showModal();
        position();
        viewport?.addEventListener('resize', position);
        viewport?.addEventListener('scroll', position);
        return () => {
            viewport?.removeEventListener('resize', position);
            viewport?.removeEventListener('scroll', position);
            dialog.close();
        };
    }, [anchor]);

    return (
        <dialog
            ref={ref}
            aria-label="リアクションを選択"
            onCancel={dismiss}
            // Ignore the synthetic click from releasing the long press that opened this dialog.
            onPointerDown={(event) => {
                if (event.target === event.currentTarget) {
                    event.preventDefault();
                    dismiss();
                }
            }}
            className="fixed inset-auto m-0 w-[min(20rem,calc(100vw-16px))] max-w-none overflow-visible rounded-full border border-slate-100 bg-white p-0 shadow-[0_8px_35px_rgba(15,23,42,.2)] backdrop:bg-slate-950/15"
        >
            <div className="flex items-center justify-between p-1.5">
                {choices.map((emoji) => (
                    <button
                        key={emoji}
                        type="button"
                        aria-pressed={selected === emoji}
                        aria-label={reactionLabels[emoji] + (selected === emoji ? 'を取り消す' : '')}
                        onClick={() => choose(emoji)}
                        className="flex aspect-square min-w-0 max-w-12 flex-1 items-center justify-center rounded-full text-[26px] leading-none outline-offset-1 transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-emerald-700 active:scale-90 aria-pressed:bg-emerald-100 aria-pressed:ring-1 aria-pressed:ring-emerald-500 motion-safe:hover:scale-110"
                    >
                        {emoji}
                    </button>
                ))}
            </div>
        </dialog>
    );
}

export function MessageReactions({ role, token, path, reactions, own, enabled, deleted, children }: {
    role: MessageRole;
    token: string | null;
    path: string;
    reactions: Reactions | null;
    own: boolean;
    enabled: boolean;
    deleted: boolean;
    children: ReactNode;
}) {
    const { showError } = useToast();
    const bubble = useRef<HTMLDivElement>(null);
    const press = useRef<{ timer: number; x: number; y: number } | null>(null);
    const longPressed = useRef(false);
    const [open, setOpen] = useState(false);
    const [saved, setSaved] = useState<Reactions | null>(null);
    const [pending, setPending] = useState<Reaction | null | undefined>();
    const state = saved && saved.version > (reactions?.version ?? 0) ? saved : reactions;
    const mine = pending !== undefined ? pending : state?.[role] ?? null;
    const other = state?.[role === 'user' ? 'therapist' : 'user'] ?? null;
    const canReact = enabled && !deleted && !!token && pending === undefined;

    function cancelPress() {
        if (press.current) window.clearTimeout(press.current.timer);
        press.current = null;
    }

    useEffect(() => {
        if (!canReact) setOpen(false);
        return cancelPress;
    }, [canReact]);

    function startPress(event: PointerEvent<HTMLDivElement>) {
        cancelPress();
        longPressed.current = false;
        if (!canReact || !event.isPrimary || event.button !== 0 || event.pointerType === 'mouse') return;
        const button = (event.target as Element).closest('button');
        if (button && !button.querySelector('img')) return;
        press.current = {
            x: event.clientX, y: event.clientY,
            timer: window.setTimeout(() => {
                press.current = null;
                longPressed.current = true;
                setOpen(true);
            }, 450),
        };
    }

    async function choose(emoji: Reaction) {
        if (!canReact) return;
        const reaction = mine === emoji ? null : emoji;
        setOpen(false);
        setPending(reaction);
        try {
            const result = await apiRequest<{ data: Reactions }>(path + '/reaction', {
                method: 'PUT', token, body: { reaction },
            });
            setSaved(result.data);
        } catch {
            showError('リアクションを変更できませんでした。もう一度お試しください。');
        } finally {
            setPending(undefined);
        }
    }

    if (deleted) return <>{children}</>;

    return (
        <div className="group/reaction relative min-w-0">
            <div
                ref={bubble}
                onPointerDown={startPress}
                onPointerMove={(event) => {
                    const start = press.current;
                    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) cancelPress();
                }}
                onPointerUp={cancelPress}
                onPointerCancel={cancelPress}
                onPointerLeave={cancelPress}
                onContextMenu={(event) => {
                    if (canReact && (press.current || longPressed.current)) event.preventDefault();
                }}
                onClickCapture={(event) => {
                    if (longPressed.current && event.detail > 0) {
                        event.preventDefault();
                        event.stopPropagation();
                    }
                }}
                className={[
                    canReact ? 'pointer-coarse:select-none [-webkit-touch-callout:none] [&_img]:[-webkit-user-drag:none]' : '',
                    open ? '[&>div]:ring-2 [&>div]:ring-[#44836d] [&>div]:ring-offset-2' : '',
                ].join(' ')}
            >
                {children}
            </div>
            {enabled && (
                <button
                    type="button"
                    aria-label="リアクションを選択"
                    aria-haspopup="dialog"
                    aria-expanded={open}
                    title="リアクションを選択"
                    disabled={!canReact}
                    onClick={() => setOpen(true)}
                    className={`absolute top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-emerald-800 focus-visible:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover/reaction:opacity-100 ${own ? 'right-full' : 'left-full'}`}
                >
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" className="size-5">
                        <path d="M20.8 11A9 9 0 1 1 13 3.1M8.5 14a4 4 0 0 0 7 0M9 9.5h.1m5.8 0h.1M19 2v6m-3-3h6" />
                    </svg>
                </button>
            )}
            {(mine || other) && (
                <div className={`relative -mt-1.5 flex gap-1 px-2 ${own ? 'justify-end' : 'justify-start'}`}>
                    {choices.filter((emoji) => mine === emoji || other === emoji).map((emoji) => {
                        const both = mine === emoji && other === emoji;
                        const who = both ? 'あなたと相手' : mine === emoji ? 'あなた' : '相手';
                        return (
                            <button
                                type="button"
                                key={emoji}
                                disabled={!canReact}
                                aria-label={who + 'のリアクション、' + reactionLabels[emoji]}
                                aria-pressed={mine === emoji}
                                title={who + 'のリアクション'}
                                onClick={() => setOpen(true)}
                                className="inline-flex min-h-8 min-w-10 items-center justify-center gap-1 rounded-full border border-slate-200 bg-white px-2 text-[17px] shadow-sm aria-pressed:border-[#72a28f] aria-pressed:bg-[#edf8f3]"
                            >
                                {emoji}{both && <span className="text-xs font-semibold text-emerald-900">2</span>}
                            </button>
                        );
                    })}
                </div>
            )}
            {open && canReact && (
                <ReactionPicker anchor={bubble} selected={mine} choose={choose} dismiss={() => setOpen(false)} />
            )}
        </div>
    );
}
