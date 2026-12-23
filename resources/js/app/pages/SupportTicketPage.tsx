import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { ApiError, apiRequest, getFieldError } from '../lib/api';
import type { MessageRole } from '../lib/directMessages';
import { inquiryCategory, inquiryOptions, notifySupportTicketsChanged } from '../lib/supportTickets';
import type { ApiEnvelope, SupportTicketRecord } from '../lib/types';
import { newInquiryDrafts, useSupportDraft } from '../lib/supportDrafts';
import { ConversationHeader } from '../components/messages/ConversationHeader';
import { SupportMark } from '../components/support/SupportInbox';
import { FormSelect } from '../components/FormSelect';
import { SupportThread } from '../components/support/SupportThread';

export function SupportTicketPage({ role }: { role?: MessageRole }) {
    const { publicId = '' } = useParams();
    const location = useLocation();
    const { account, token } = useAuth();
    usePageTitle('運営サポート');
    if (!token || !account) return null;
    if (role && publicId === 'new')
        return <NewTicket key={location.key} role={role} token={token} accountId={account.public_id} />;
    return <TicketLoader key={publicId} id={publicId} token={token} role={role} />;
}

function TicketLoader({ id, token, role }: { id: string; token: string; role?: MessageRole }) {
    const [ticket, setTicket] = useState<SupportTicketRecord | null>(null);
    const [error, setError] = useState('');
    const [revision, retry] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        setError('');
        const path = '/support/tickets/' + encodeURIComponent(id) + (role ? '?requester_role=' + role : '');
        void apiRequest<ApiEnvelope<SupportTicketRecord>>(path, { token, signal: controller.signal })
            .then(({ data }) => {
                if (controller.signal.aborted) return;
                if (data.public_id !== id || (role && data.requester_role !== role)) throw new Error();
                setTicket(data);
            })
            .catch(() => {
                if (!controller.signal.aborted) setError('問い合わせを開けませんでした。');
            });
        return () => controller.abort();
    }, [id, role, token, revision]);
    if (!ticket)
        return (
            <div className="h-full bg-white p-6 text-sm text-slate-700">
                {error ? (
                    <>
                        <p role="alert">{error}</p>
                        <button className="mr-4 min-h-11 underline" onClick={() => retry((v) => v + 1)}>
                            再試行
                        </button>
                        <Link className="underline" to={role ? '/' + role + '/messages?tab=support' : '/help'}>
                            戻る
                        </Link>
                    </>
                ) : (
                    '読み込み中…'
                )}
            </div>
        );
    // Old notification links did not encode a role. Let RoleRoute handle any required mode change.
    if (!role) return <Navigate replace to={'/' + ticket.requester_role + '/messages/support/' + ticket.public_id} />;
    return (
        <div className="flex h-full min-h-0 flex-col">
            <SupportThread ticket={ticket} role={role} token={token} />
        </div>
    );
}

const field =
    'mt-1.5 w-full rounded-xl border border-slate-300 bg-white p-3 text-base font-normal focus:outline-[#b5894d]';
function NewTicket({ role, token, accountId }: { role: MessageRole; token: string; accountId: string }) {
    const [params] = useSearchParams();
    const category = inquiryCategory(params.get('category'));
    const [choices] = useState(() => newInquiryDrafts(accountId, role));
    const [slot, setSlot] = useState(() => {
        if (!choices.length) return 'new:' + crypto.randomUUID();
        if (choices.length === 1 && (!category || choices[0].category === category)) return choices[0].id;
        return null;
    });
    return (
        <div className="flex h-full flex-col">
            <ConversationHeader newInquiry name="新規問い合わせ" role={role} kind="support" avatar={<SupportMark />}>
                <Link className="block p-3" to="/help">
                    よくある質問
                </Link>
            </ConversationHeader>
            {slot ? (
                <TicketForm role={role} accountId={accountId} token={token} slot={slot} category={category} />
            ) : (
                <div className="min-h-0 flex-1 overflow-y-auto p-4">
                    <section className="mx-auto max-w-xl space-y-4 text-sm">
                        <h2 className="text-base font-bold">書きかけの相談があります</h2>
                        <p className="leading-6 text-slate-600">新しく相談しても、下書きはこのタブに残ります。</p>
                        <button
                            type="button"
                            className="min-h-12 w-full rounded-full bg-[#17202b] px-4 py-3 font-bold text-white"
                            onClick={() => setSlot('new:' + crypto.randomUUID())}
                        >
                            {category ? inquiryOptions[category] + 'で新しく相談する' : '新しく相談する'}
                        </button>
                        <h3 className="font-bold">下書きの続きを書く</h3>
                        {choices.map((choice) => (
                            <button
                                type="button"
                                key={choice.id}
                                onClick={() => setSlot(choice.id)}
                                className="block min-h-12 w-full rounded-2xl border border-slate-300 p-4 text-left font-bold hover:bg-slate-50"
                            >
                                <span className="mb-1 block text-[13px] text-[#815721]">
                                    {inquiryOptions[choice.category]}
                                </span>
                                <span className="line-clamp-2 [overflow-wrap:anywhere]">
                                    {choice.title.trim() || '件名未入力'}
                                </span>
                            </button>
                        ))}
                    </section>
                </div>
            )}
        </div>
    );
}

function TicketForm({
    role,
    accountId,
    token,
    slot,
    category,
}: {
    role: MessageRole;
    accountId: string;
    token: string;
    slot: string;
    category?: string;
}) {
    const { draft, change, reset } = useSupportDraft(accountId, role, slot, category);
    const navigate = useNavigate();
    const mounted = useRef(false);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);
    async function submit(event: FormEvent) {
        event.preventDefault();
        if (draft.busy || !draft.title.trim() || draft.body.trim().length < 2) return;
        const pending = change({ busy: 'sending', error: '' });
        if (!pending) return;
        try {
            const { data } = await apiRequest<ApiEnvelope<SupportTicketRecord>>('/support/tickets', {
                method: 'POST',
                token,
                body: {
                    title: draft.title.trim(),
                    category: draft.category,
                    message: draft.body.trim(),
                    requester_role: role,
                },
            });
            if (!reset(pending)) return;
            notifySupportTicketsChanged();
            if (mounted.current) navigate('/' + role + '/messages/support/' + data.public_id, { replace: true });
        } catch (e) {
            change(
                {
                    busy: null,
                    error:
                        getFieldError(e, 'message') ??
                        getFieldError(e, 'title') ??
                        (e instanceof ApiError ? e.message : '送信できませんでした。'),
                },
                pending,
            );
        }
    }
    return (
        <form onSubmit={submit} className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-sm">
            <fieldset className="mx-auto max-w-xl space-y-4" disabled={!!draft.busy}>
                <p className="rounded-xl bg-[#faf5ee] p-3 text-[#745326]">
                    {role === 'user' ? '利用者' : 'タチキャスト'}として運営に送信します。
                </p>
                <FormSelect
                    label="問い合わせの種類"
                    value={draft.category}
                    options={inquiryOptions}
                    onChange={(value) => change({ category: value })}
                />
                <label className="block font-bold">
                    件名
                    <input
                        className={field}
                        required
                        maxLength={160}
                        placeholder="例：予約日時の変更について"
                        value={draft.title}
                        onChange={(e) => change({ title: e.target.value })}
                    />
                </label>
                <label className="block font-bold">
                    お問い合わせ内容
                    <textarea
                        className={field}
                        rows={6}
                        minLength={2}
                        maxLength={5000}
                        required
                        placeholder="2文字以上で入力してください"
                        value={draft.body}
                        onChange={(e) => change({ body: e.target.value })}
                    />
                </label>
                <p className="text-xs text-slate-600">
                    画像は送信後の会話で添付できます。<span className="float-right">{draft.body.length}/5000</span>
                </p>
                {draft.error && (
                    <p role="alert" className="text-red-700">
                        {draft.error}
                    </p>
                )}
                <button
                    className="min-h-12 w-full rounded-full bg-[#17202b] font-bold text-white disabled:opacity-50"
                    disabled={!draft.title.trim() || draft.body.trim().length < 2}
                >
                    {draft.busy ? '送信中…' : '運営に送信する'}
                </button>
            </fieldset>
        </form>
    );
}
