import { BlockedBadge } from "../components/messages/BlockedBadge";
import { MessageSelect } from "../components/messages/MessageSelect";
import { useConversationSearch } from "../hooks/useConversationSearch";
import { RoleBlocks } from "../components/messages/RoleBlocks";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { apiRequest } from "../lib/api";
import {
    dmBase,
    dmError,
    onBlockChange,
    type DmSettings,
    type DmThread,
    type MessageRole,
} from "../lib/directMessages";

function DmSettingSwitch({
    label,
    checked,
    disabled,
    onChange,
}: {
    label: string;
    checked: boolean;
    disabled: boolean;
    onChange: (checked: boolean) => void;
}) {
    return (
        <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 py-3 has-[:disabled]:cursor-not-allowed">
            <span className="min-w-0 text-sm font-semibold text-[#17202b]">
                {label}
            </span>
            <span className="relative inline-flex shrink-0 items-center">
                <input
                    type="checkbox"
                    role="switch"
                    checked={checked}
                    disabled={disabled}
                    onChange={(event) => onChange(event.target.checked)}
                    className="peer sr-only"
                />
                <span
                    aria-hidden="true"
                    className="h-7 w-12 rounded-full bg-[#ded4c5] transition peer-checked:bg-[#17202b] peer-disabled:opacity-50 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#b5894d]"
                />
                <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-1 h-5 w-5 rounded-full bg-white shadow-[0_2px_8px_rgba(23,32,43,0.22)] transition peer-checked:translate-x-5 peer-disabled:opacity-50"
                />
            </span>
        </label>
    );
}

export function DirectMessagesPage({ role }: { role: MessageRole }) {
    const { token } = useAuth();
    const location = useLocation();
    const { search, setSearch, query, pending } = useConversationSearch();
    const requestAbort = useRef<AbortController | null>(null);
    const [loadingMore, setLoadingMore] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const expanded = useRef(false);
    const [threads, setThreads] = useState<DmThread[]>([]);
    const [settings, setSettings] = useState<DmSettings | null>(null);
    const [filter, setFilter] = useState("all");
    const [cursor, setCursor] = useState<string | null>(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const load = useCallback(
        async (signal?: AbortSignal, next?: string) => {
            if (!token) return;
            if (next) setLoadingMore(true);
            try {
                const [inbox, config] = await Promise.all([
                    apiRequest<{
                        data: DmThread[];
                        meta: { next_cursor: string | null };
                    }>(
                        `${dmBase(role)}?filter=${filter}&q=${encodeURIComponent(query)}${next ? `&cursor=${encodeURIComponent(next)}` : ""}`,
                        { token, signal },
                    ),
                    apiRequest<{ data: DmSettings }>(
                        `${dmBase(role)}/settings`,
                        { token, signal },
                    ),
                ]);
                if (signal?.aborted) return;
                setThreads((old) =>
                    next
                        ? [
                              ...old,
                              ...inbox.data.filter(
                                  (t) =>
                                      !old.some(
                                          (o) => o.public_id === t.public_id,
                                      ),
                              ),
                          ]
                        : expanded.current
                          ? [
                                ...inbox.data,
                                ...old.filter(
                                    (t) =>
                                        !inbox.data.some(
                                            (n) => n.public_id === t.public_id,
                                        ),
                                ),
                            ]
                          : inbox.data,
                );
                if (next || !expanded.current)
                    setCursor(inbox.meta.next_cursor);
                if (next) expanded.current = true;
                setSettings(config.data);
                setError("");
            } catch (e) {
                if (!signal?.aborted) setError(dmError(e));
            } finally {
                if (!signal?.aborted) {
                    setLoading(false);
                    setLoadingMore(false);
                }
            }
        },
        [token, role, filter, query],
    );
    useEffect(() => {
        const abort = new AbortController();
        requestAbort.current = abort;
        setCursor(null);
        setLoadingMore(false);
        expanded.current = false;
        setThreads([]);
        setLoading(true);
        void load(abort.signal);
        const timer = setInterval(() => {
            if (!document.hidden) void load(abort.signal);
        }, 30000);
        const refresh = () => {
            if (!document.hidden) void load(abort.signal);
        };
        window.addEventListener("booking-message-summary:refresh", refresh);
        return () => {
            window.removeEventListener(
                "booking-message-summary:refresh",
                refresh,
            );
            abort.abort();
            clearInterval(timer);
        };
    }, [load]);
    useEffect(
        () =>
            onBlockChange(role, ({ relationshipId, blockedByMe }) => {
                // The regular inbox refresh only replaces the first page.
                setThreads((rows) =>
                    rows.map((row) =>
                        row.relationship_id === relationshipId
                            ? { ...row, blocked_by_me: blockedByMe }
                            : row,
                    ),
                );
            }),
        [role],
    );
    async function updateSettings(change: Partial<DmSettings>) {
        setSaving(true);
        setError("");
        try {
            setSettings(
                (
                    await apiRequest<{ data: DmSettings }>(
                        `${dmBase(role)}/settings`,
                        { token, method: "PATCH", body: change },
                    )
                ).data,
            );
        } catch (e) {
            setError(dmError(e));
        } finally {
            setSaving(false);
        }
    }
    return (
        <section className="text-slate-900">
            <div className="space-y-3 px-4 pb-3">
                <input
                    aria-label="会話を検索"
                    type="search"
                    maxLength={100}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="会話を検索"
                    className="min-h-11 w-full rounded-full border border-slate-200 bg-slate-50 px-4 text-sm outline-none focus:border-[#b5894d]"
                />
                <div className="flex items-center justify-between gap-3">
                    <label className="flex items-center gap-2 text-sm">
                        <span className="sr-only">表示</span>
                        <MessageSelect
                            value={filter}
                            onChange={(e) => setFilter(e.target.value)}
                            className="bg-white text-slate-600"
                        >
                            <option value="all">すべて</option>
                            <option value="unread">未読</option>
                            <option value="archived">アーカイブ</option>
                        </MessageSelect>
                    </label>{" "}
                    <button
                        type="button"
                        aria-expanded={settingsOpen}
                        onClick={() => setSettingsOpen(!settingsOpen)}
                        className="min-h-10 rounded-full px-3 text-xs font-semibold text-slate-500 hover:bg-slate-100"
                    >
                        DMの設定
                    </button>
                </div>
                {settingsOpen && (
                    <div className="space-y-3 border-t border-slate-100 pt-3">
                        {settings && (
                            <div className="rounded-2xl border border-slate-200 bg-white px-4">
                                {!settings.enabled && (
                                    <p className="pt-3 text-xs leading-5 text-slate-500">
                                        DMの新規受付・送信は現在停止しています。
                                    </p>
                                )}
                                {role === "therapist" && (
                                    <div className="border-b border-[#efe5d7] pb-3">
                                        <DmSettingSwitch
                                            label="新しいDMの受付"
                                            checked={
                                                !!settings.consultation_enabled
                                            }
                                            disabled={
                                                saving || !settings.enabled
                                            }
                                            onChange={(checked) =>
                                                void updateSettings({
                                                    consultation_enabled:
                                                        checked,
                                                })
                                            }
                                        />
                                        <p className="text-xs leading-5 text-[#68707a]">
                                            予約の受付とは別の設定です。オフにしても、開始済みのDMは続けられます。
                                        </p>
                                    </div>
                                )}
                                <div className="divide-y divide-[#efe5d7]">
                                    <DmSettingSwitch
                                        label="メール通知"
                                        checked={settings.email_enabled}
                                        disabled={saving}
                                        onChange={(checked) =>
                                            void updateSettings({
                                                email_enabled: checked,
                                            })
                                        }
                                    />
                                    <DmSettingSwitch
                                        label="プッシュ通知"
                                        checked={settings.push_enabled}
                                        disabled={saving}
                                        onChange={(checked) =>
                                            void updateSettings({
                                                push_enabled: checked,
                                            })
                                        }
                                    />
                                </div>
                            </div>
                        )}
                        <RoleBlocks role={role} />
                    </div>
                )}
            </div>
            {error && (
                <p role="alert" className="text-sm text-red-700">
                    {error}
                </p>
            )}
            {loading || pending ? (
                <p
                    role="status"
                    className="p-6 text-center text-sm text-slate-500"
                >
                    {search.trim() ? "検索中…" : "DMを読み込み中…"}
                </p>
            ) : threads.length === 0 && query ? (
                <p
                    role="status"
                    className="p-6 text-center text-sm text-slate-500"
                >
                    一致する会話がありません。
                </p>
            ) : threads.length === 0 ? (
                <div className="rounded-xl bg-slate-50 p-6 text-center">
                    <p>まだDMはありません。</p>
                    <p className="mt-2 text-sm text-slate-600">
                        {role === "user"
                            ? "キャストのプロフィールから「予約前に質問する」を選んでください。"
                            : "DM受付をONにすると、プロフィールから相談を受け付けられます。"}
                    </p>
                </div>
            ) : (
                <div className="divide-y divide-slate-100">
                    {threads.map((t) => (
                        <Link
                            key={t.public_id}
                            to={`${dmBase(role)}/${t.public_id}`}
                            aria-current={
                                location.pathname.endsWith(`/${t.public_id}`)
                                    ? "page"
                                    : undefined
                            }
                            className={`flex gap-3 border-l-2 px-4 py-4 transition ${location.pathname.endsWith(`/${t.public_id}`) ? "border-[#b5894d] bg-[#faf5ee]" : "border-transparent hover:bg-slate-50"}`}
                        >
                            {t.counterparty.avatar_url ? (
                                <img
                                    src={t.counterparty.avatar_url}
                                    alt=""
                                    className="h-12 w-12 shrink-0 rounded-full object-cover"
                                />
                            ) : (
                                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#f3e5d1]">
                                    {t.counterparty.display_name.slice(0, 1)}
                                </span>
                            )}
                            <div className="min-w-0 flex-1">
                                <p className="flex items-center gap-2 font-semibold">
                                    <span className="truncate">
                                        {t.counterparty.display_name}
                                    </span>
                                    {t.blocked_by_me && <BlockedBadge />}
                                    {t.unread_count > 0 && (
                                        <span className="h-2 w-2 shrink-0 rounded-full bg-[#d67c7c]">
                                            <span className="sr-only">
                                                未読 {t.unread_count}件
                                            </span>
                                        </span>
                                    )}
                                </p>
                                <p
                                    className={`${t.search_preview ? "line-clamp-2" : "truncate"} text-sm text-slate-600`}
                                >
                                    {t.search_preview ??
                                        t.preview ??
                                        "メッセージは削除されました"}
                                </p>
                                {!t.can_send && (
                                    <p className="text-xs text-slate-500">
                                        現在送信できません
                                    </p>
                                )}
                                {role === "therapist" &&
                                    !t.first_reply_at &&
                                    t.last_message_at &&
                                    Date.now() - Date.parse(t.last_message_at) >
                                        86400000 && (
                                        <p className="text-xs text-amber-700">
                                            初回の返信をお待ちです
                                        </p>
                                    )}
                            </div>
                            <time className="shrink-0 text-[11px] text-slate-400">
                                {t.last_message_at
                                    ? new Date(
                                          t.last_message_at,
                                      ).toLocaleDateString("ja-JP")
                                    : ""}
                            </time>
                        </Link>
                    ))}
                </div>
            )}
            {cursor && !pending && !loading && (
                <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() =>
                        void load(requestAbort.current?.signal, cursor)
                    }
                    className="min-h-11 underline"
                >
                    {loadingMore ? "読み込み中…" : "さらに表示"}
                </button>
            )}
        </section>
    );
}
