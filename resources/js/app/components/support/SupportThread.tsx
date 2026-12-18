import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { apiRequest, ApiError, getFieldError } from '../../lib/api';
import { prepareBookingMessageImage } from '../../lib/bookingMessageImages';
import { formatJstDateTime } from '../../lib/datetime';
import type { MessageRole } from '../../lib/directMessages';
import { useSupportDraft } from '../../lib/supportDrafts';
import { formatSupportCategory, notifySupportTicketsChanged } from '../../lib/supportTickets';
import type { ApiEnvelope, SupportTicketMessageRecord as Message, SupportTicketRecord } from '../../lib/types';
import { ConversationHeader } from '../messages/ConversationHeader';
import { MessageComposer } from '../messages/MessageComposer';
import { ReadVisibleMessage } from '../messages/ReadVisibleMessage';
import { SupportMark } from './SupportInbox';

type ThreadProps = {
    ticket: SupportTicketRecord;
    token: string;
    role: MessageRole | 'admin';
    onAdminChange?: (completed?: boolean) => void;
    disabled?: boolean;
};

// This component is keyed by ticket ID. A late response must never replace another conversation.
export function SupportThread({ ticket, token, role, onAdminChange, disabled }: ThreadProps) {
    const { account } = useAuth();
    const admin = role === 'admin';
    const adminRefresh = useRef(onAdminChange);
    adminRefresh.current = onAdminChange;
    const [loadedImages, setLoadedImages] = useState<Set<number>>(() => new Set());
    const [unavailable, setUnavailable] = useState(false);
    const endpoint = (admin ? '/admin/support-tickets/' : '/support/tickets/') + ticket.public_id;
    const { draft, change, reset } = useSupportDraft(account!.public_id, role, ticket.public_id);
    const [messages, setMessages] = useState(ticket.messages ?? []);
    const [closed, setClosed] = useState(!ticket.can_send);
    const [syncError, setSyncError] = useState(false);
    const [preview, setPreview] = useState('');
    const [menuOpen, setMenuOpen] = useState(false);
    const [away, setAway] = useState(false);
    const [imageUrl, setImageUrl] = useState('');
    const fileInput = useRef<HTMLInputElement>(null);
    const list = useRef<HTMLDivElement>(null);
    const alive = useRef(false);
    const follow = useRef(true);
    const positioned = useRef(false);
    const firstUnread = useRef(messages.find((m) => !m.is_read)?.id);
    const lastId = messages.at(-1)?.id;
    const [newBelow, setNewBelow] = useState(false);
    const previousLastId = useRef(lastId);
    const canSend = ticket.can_send && !closed;
    const sender = admin ? '運営' : role === 'therapist' ? 'タチキャスト' : '利用者';
    const [revision, setRevision] = useState(0);
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
        };
    }, []);
    useEffect(() => {
        if (!draft.image) {
            setImageUrl('');
            return;
        }
        const url = URL.createObjectURL(draft.image.file);
        setImageUrl(url);
        return () => URL.revokeObjectURL(url);
    }, [draft.image]);

    // Do not advance the poll cursor on a local send: a reply could arrive just before it.
    const cursor = useRef(ticket.messages?.at(-1)?.id ?? 0);
    function merge(incoming: Message[]) {
        if (!incoming.length) return;
        setMessages((previous) => {
            const byId = new Map(previous.map((m) => [m.id, m]));
            for (const m of incoming) {
                const existing = byId.get(m.id);
                byId.set(m.id, existing?.is_read ? { ...m, is_read: true } : m);
            }
            return Array.from(byId.values()).sort((a, b) => a.id - b.id);
        });
    }
    useEffect(() => {
        if (!canSend || unavailable) return;
        const controller = new AbortController();
        let busy = false;
        let refreshed = Date.now();
        async function refresh() {
            if (document.hidden || busy) return;
            busy = true;
            try {
                // Signed image URLs are valid for 30 minutes.
                const after = Date.now() - refreshed > 20 * 60_000 ? 0 : cursor.current;
                const { data } = await apiRequest<
                    ApiEnvelope<
                        Pick<SupportTicketRecord, 'public_id' | 'messages' | 'can_send'> & {
                            requester_role?: MessageRole;
                        }
                    >
                >(endpoint + '?after_id=' + after + (admin ? '' : '&requester_role=' + role), {
                    token,
                    signal: controller.signal,
                });
                if (
                    controller.signal.aborted ||
                    data.public_id !== ticket.public_id ||
                    (!admin && data.requester_role !== role)
                )
                    return;
                const incoming = data.messages ?? [];
                if (!after) refreshed = Date.now();
                const newest = incoming.at(-1)?.id ?? cursor.current;
                const changed = newest > cursor.current || !data.can_send;
                cursor.current = newest;
                merge(incoming);
                setClosed(!data.can_send);
                setSyncError(false);
                if (changed) {
                    adminRefresh.current?.(!data.can_send);
                    notifySupportTicketsChanged();
                }
            } catch (e) {
                if (!controller.signal.aborted) {
                    setSyncError(true);
                    if (e instanceof ApiError && [401, 403, 404].includes(e.status)) setUnavailable(true);
                }
            } finally {
                busy = false;
            }
        }
        if (revision) void refresh();
        const timer = window.setInterval(refresh, 5000);
        document.addEventListener('visibilitychange', refresh);
        window.addEventListener('focus', refresh);
        return () => {
            controller.abort();
            clearInterval(timer);
            document.removeEventListener('visibilitychange', refresh);
            window.removeEventListener('focus', refresh);
        };
    }, [admin, canSend, unavailable, endpoint, token, role, revision, ticket.public_id]);

    function bottom() {
        const el = list.current;
        if (el) {
            el.scrollTop = el.scrollHeight;
            follow.current = true;
            setNewBelow(false);
            setAway(false);
        }
    }
    function track() {
        const el = list.current;
        if (!el) return;
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        if (follow.current) setNewBelow(false);
        setAway(!follow.current);
    }
    useLayoutEffect(() => {
        const el = list.current;
        if (!el) return;
        if (!positioned.current) {
            positioned.current = true;
            const marker = el.querySelector<HTMLElement>('[data-first-unread]');
            if (marker) {
                el.scrollTop += marker.getBoundingClientRect().top - el.getBoundingClientRect().top - 12;
                track();
                return;
            }
        }
        if (follow.current) bottom();
        else if (previousLastId.current !== lastId) setNewBelow(true);
        previousLastId.current = lastId;
    }, [lastId]);
    useEffect(() => {
        const observer = new ResizeObserver(() => {
            if (follow.current) bottom();
            else track();
        });
        if (list.current) observer.observe(list.current);
        return () => observer.disconnect();
    }, []);

    const markRead = useVisibleReads(endpoint, role, token, (ids) => {
        setMessages((previous) => previous.map((m) => (ids.includes(m.id) ? { ...m, is_read: true } : m)));
        onAdminChange?.();
        notifySupportTicketsChanged();
    });
    async function selectImage(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file || draft.busy) return;
        const pending = change({ busy: 'preparing', error: '' });
        if (!pending) return;
        try {
            const image = await prepareBookingMessageImage(file);
            change({ image, busy: null }, pending);
        } catch (e) {
            change({ busy: null, error: e instanceof Error ? e.message : '画像を読み込めませんでした。' }, pending);
        }
    }
    async function send(event: FormEvent) {
        event.preventDefault();
        if (disabled || draft.busy || !canSend || (!draft.image && !draft.body.trim())) return;
        const pending = change({ busy: 'sending', error: '' });
        if (!pending) return;
        const form = new FormData();
        if (!admin) form.set('requester_role', role);
        if (draft.image) form.set('image', draft.image.file);
        else form.set('body', draft.body.trim());
        try {
            const { data } = await apiRequest<ApiEnvelope<Message>>(endpoint + '/messages', {
                method: 'POST',
                token,
                body: form,
            });
            if (draft.image) change({ busy: null, image: null }, pending);
            else reset(pending);
            notifySupportTicketsChanged();
            if (!alive.current) return;
            follow.current = true;
            merge([data]);
            onAdminChange?.();
        } catch (e) {
            const completed = e instanceof ApiError && e.status === 409;
            change(
                {
                    busy: null,
                    error:
                        getFieldError(e, 'image') ??
                        getFieldError(e, 'body') ??
                        '送信できませんでした。内容を確認して再度お試しください。',
                },
                pending,
            );
            if (completed && alive.current) {
                setClosed(true);
                notifySupportTicketsChanged();
                onAdminChange?.(true);
            }
        }
    }
    if (unavailable)
        return (
            <p role="alert" className="p-5 text-sm">
                この問い合わせは表示できません。
                <Link
                    className="block py-3 underline"
                    to={admin ? '/admin/support-tickets' : '/' + role + '/messages?tab=support'}
                >
                    一覧に戻る
                </Link>
            </p>
        );
    return (
        <>
            {role !== 'admin' && (
                <ConversationHeader
                    role={role}
                    kind="support"
                    avatar={<SupportMark />}
                    name={ticket.title}
                    subtitle={canSend ? '対応中' : '完了'}
                    onOpenChange={setMenuOpen}
                >
                    <div className="space-y-2 p-3">
                        <p className="text-xs text-slate-500">運営サポート ・ {sender}として</p>
                        <p className="font-bold [overflow-wrap:anywhere]">{ticket.title}</p>
                        <p>
                            {formatSupportCategory(ticket.category)} ・ {canSend ? '対応中' : '完了'}
                        </p>
                        <p className="select-text text-xs text-slate-500">受付番号 {ticket.public_id}</p>
                    </div>
                    <Link className="block border-t border-slate-100 p-3 font-semibold" to="/help">
                        よくある質問
                    </Link>
                    <Link className="block p-3 font-semibold" to="/first-time">
                        ご利用ガイド
                    </Link>
                </ConversationHeader>
            )}
            {syncError && (
                <p role="alert" className="bg-amber-50 px-4 text-sm text-amber-900">
                    更新できませんでした。
                    <button className="min-h-11 underline" onClick={() => setRevision((n) => n + 1)}>
                        再読み込み
                    </button>
                </p>
            )}
            <div className="relative flex min-h-0 flex-1 flex-col bg-white">
                <div
                    data-message-scroll
                    ref={list}
                    onScroll={track}
                    className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6"
                >
                    {messages.map((m) => {
                        const own = admin ? m.sender_role === 'admin' : m.sender_role !== 'admin';
                        return (
                            <div key={m.id}>
                                {firstUnread.current === m.id && (
                                    <div
                                        data-first-unread
                                        className="mb-3 flex items-center gap-2 text-xs text-[#91621a] before:h-px before:flex-1 before:bg-[#e5d3b6] after:h-px after:flex-1 after:bg-[#e5d3b6]"
                                    >
                                        ここから未読
                                    </div>
                                )}
                                <ReadVisibleMessage
                                    unread={
                                        !own &&
                                        !m.is_read &&
                                        !preview &&
                                        !menuOpen &&
                                        (m.message_type !== 'image' || loadedImages.has(m.id))
                                    }
                                    onRead={() => markRead(m.id)}
                                    data-support-id={m.id}
                                    className={
                                        'w-fit max-w-[calc(100%-2.25rem)] rounded-2xl px-4 py-3 text-sm [overflow-wrap:anywhere] ' +
                                        (own
                                            ? 'ml-auto bg-[#17202b] text-white'
                                            : 'mr-auto bg-[#f3f4f6] text-slate-900')
                                    }
                                >
                                    {admin && <p className="mb-1 text-xs opacity-75">{m.sender?.display_name}</p>}
                                    {m.attachment_url ? (
                                        <button
                                            type="button"
                                            aria-label="添付画像を拡大"
                                            onClick={() => setPreview(m.attachment_url!)}
                                        >
                                            <img
                                                className="max-h-64 max-w-full rounded-lg object-contain"
                                                alt={m.attachment_original_name ?? '添付画像'}
                                                src={m.attachment_url}
                                                onLoad={() => {
                                                    if (!m.is_read && !own)
                                                        setLoadedImages((prev) => new Set(prev).add(m.id));
                                                    if (follow.current) bottom();
                                                }}
                                            />
                                        </button>
                                    ) : (
                                        <p className="whitespace-pre-wrap leading-7">{m.body}</p>
                                    )}
                                    <p className={'mt-2 text-[11px] ' + (own ? 'text-white/75' : 'text-slate-500')}>
                                        {formatJstDateTime(m.sent_at)}
                                        {admin && own && m.read_by_user_at ? ' ・ 既読' : ''}
                                    </p>
                                </ReadVisibleMessage>
                            </div>
                        );
                    })}
                </div>
                {away && (
                    <button
                        onClick={bottom}
                        className="absolute right-4 bottom-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-800 shadow-md"
                    >
                        {newBelow ? '新着メッセージ ↓' : '最新へ ↓'}
                    </button>
                )}
            </div>
            {canSend ? (
                <form
                    onSubmit={send}
                    className="max-h-[48dvh] shrink-0 space-y-2 overflow-y-auto border-t border-slate-200 bg-white px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5"
                >
                    {draft.error && (
                        <p role="alert" className="text-sm text-red-700">
                            {draft.error}
                        </p>
                    )}
                    <MessageComposer
                        draft={draft.body}
                        maxLength={5000}
                        separateImage
                        onDraftChange={(body) => change({ body })}
                        placeholder={admin ? '運営として返信' : '運営に返信'}
                        fileInputRef={fileInput}
                        handleImageChange={selectImage}
                        selectedImage={draft.image?.file ?? null}
                        selectedImagePreviewUrl={imageUrl}
                        selectedImageOriginalSizeBytes={draft.image?.originalSizeBytes}
                        selectedImageWasOptimized={draft.image?.wasOptimized}
                        clearSelectedImage={() => change({ image: null })}
                        isSending={!!disabled || draft.busy === 'sending'}
                        isPreparingImage={draft.busy === 'preparing'}
                    />
                </form>
            ) : (
                <div className="shrink-0 border-t border-slate-200 bg-slate-50 p-4 text-center text-sm">
                    {syncError ? 'この会話には返信できません。' : '対応が完了したため、閲覧のみできます。'}
                    {!admin && (
                        <Link className="block py-2 font-bold underline" to={'/' + role + '/messages/support/new'}>
                            新規問い合わせ
                        </Link>
                    )}
                </div>
            )}
            {preview && (
                <dialog
                    ref={(node) => {
                        if (node && !node.open) node.showModal();
                    }}
                    onClose={() => setPreview('')}
                    className="m-auto max-h-[95dvh] max-w-[94vw] rounded-xl bg-white p-2 backdrop:bg-black/70"
                >
                    <img className="max-h-[78dvh] object-contain" src={preview} alt="添付画像" />
                    <button className="min-h-11 w-full font-semibold text-slate-900" onClick={() => setPreview('')}>
                        閉じる
                    </button>
                </dialog>
            )}
        </>
    );
}

function useVisibleReads(endpoint: string, role: ThreadProps['role'], token: string, done: (ids: number[]) => void) {
    const queue = useRef(new Map<number, (ok: boolean) => void>());
    const timer = useRef<number | undefined>(undefined);
    const callback = useRef(done);
    callback.current = done;
    useEffect(
        () => () => {
            clearTimeout(timer.current);
            queue.current.forEach((resolve) => resolve(false));
            queue.current.clear();
        },
        [],
    );
    return (id: number) =>
        new Promise<boolean>((resolve) => {
            queue.current.set(id, resolve);
            if (queue.current.size > 1) return;
            timer.current = window.setTimeout(async () => {
                const batch = queue.current;
                queue.current = new Map();
                const ids = Array.from(batch.keys());
                let success = false;
                try {
                    if (document.hidden) return;
                    await apiRequest(endpoint + '/read', {
                        method: 'POST',
                        token,
                        body: { message_ids: ids, requester_role: role },
                    });
                    success = true;
                    callback.current(ids);
                } catch {
                    // ReadVisibleMessage retries while this content remains visible.
                } finally {
                    batch.forEach((finish) => finish(success));
                }
            }, 40);
        });
}
