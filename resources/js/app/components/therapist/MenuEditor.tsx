import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { ApiError, apiRequest } from '../../lib/api';
import { formatCurrency } from '../../lib/discovery';
import type { ApiEnvelope, TherapistMenu } from '../../lib/types';
import { BookingIcon } from '../booking/BookingIcon';

type Props = { menus: TherapistMenu[]; finish: (result?: string, publicId?: string) => void };
const endpoint = '/me/therapist/menus';
const field =
    'mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-base font-normal focus:border-[#21664e] focus:outline-2 focus:outline-[#bde1cf]';
const choice =
    'min-h-11 rounded-xl border border-slate-200 bg-white text-sm font-semibold aria-pressed:border-[#21664e] aria-pressed:bg-[#e9f5ee] aria-pressed:text-[#19543f]';
const control =
    'flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-slate-200 bg-white font-bold text-[#19543f] hover:bg-slate-50 disabled:opacity-30';

function MenuDialog({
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
            aria-labelledby="menu-dialog-title"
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
                    <h2 id="menu-dialog-title" className="text-base font-bold">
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

const durations = ['30', '60', '90', '120'];

function initialDraft(menu: TherapistMenu | null) {
    return {
        name: menu?.name ?? '',
        description: menu?.description ?? '',
        duration: String(menu?.minimum_duration_minutes ?? 60),
        rate: menu?.is_free ? '' : String(menu?.hourly_rate_amount ?? 12000),
        free: menu?.is_free ?? false,
        active: menu?.is_active ?? true,
    };
}

function digits(text: string) {
    return text.normalize('NFKC').replace(/[,\s]/g, '');
}

export function MenuEditor({ menu, menus, online, finish }: Props & { menu: TherapistMenu | null; online: boolean }) {
    const { token } = useAuth();
    const [draft, setDraft] = useState(() => initialDraft(menu));
    const [editingRate, setEditingRate] = useState(false);
    const rateInput = useRef<HTMLInputElement>(null);
    useLayoutEffect(() => {
        if (editingRate) rateInput.current?.select();
    }, [editingRate]);
    const [custom, setCustom] = useState(() => !durations.includes(draft.duration));
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const dirty = JSON.stringify(initialDraft(menu)) !== JSON.stringify(draft);
    const minutes = Number(draft.duration);
    const rate = Number(draft.rate);
    const durationValid = /^\d+$/.test(draft.duration) && minutes >= 30 && minutes <= 240;
    const priceValid = draft.free || (/^\d+$/.test(draft.rate) && rate >= 1000 && rate <= 300000);

    function update(patch: Partial<typeof draft>) {
        setDraft((current) => ({ ...current, ...patch }));
        setError('');
    }

    async function save() {
        if (!token || busy) return;
        if (!draft.name.trim()) return setError('メニュー名を入力してください。');
        if (!durationValid) return setError('最短時間は30〜240分の整数で入力してください。');
        if (!priceValid) return setError('60分料金は1,000〜300,000円の整数で入力してください。');
        setBusy(true);
        setError('');
        try {
            const nextOrder = menus.reduce((value, item) => Math.max(value, item.sort_order + 1), 0);
            const saved = await apiRequest<ApiEnvelope<TherapistMenu>>(
                menu ? endpoint + '/' + menu.public_id : endpoint,
                {
                    token,
                    method: menu ? 'PATCH' : 'POST',
                    body: {
                        name: draft.name.trim(),
                        description: draft.description.trim() || null,
                        minimum_duration_minutes: minutes,
                        hourly_rate_amount: draft.free ? null : rate,
                        is_free: draft.free,
                        ...(menu ? { is_active: draft.active } : { sort_order: Math.min(nextOrder, 1000) }),
                    },
                },
            );
            finish(menu ? 'メニューを保存しました。' : 'メニューを追加しました。', saved.data.public_id);
        } catch {
            setError('保存できませんでした。入力内容や通信状況を確認して、もう一度お試しください。');
            setBusy(false);
        }
    }

    async function remove() {
        if (!menu || !token || busy) return;
        if (
            !window.confirm(
                '「' + menu.name + '」を削除しますか？このメニューに紐づく料金ルールも削除され、元に戻せません。',
            )
        )
            return;
        setBusy(true);
        setError('');
        try {
            await apiRequest(endpoint + '/' + menu.public_id, { token, method: 'DELETE' });
            finish('メニューを削除しました。');
        } catch (reason) {
            setError(
                reason instanceof ApiError && reason.status === 409
                    ? '見積もりや予約で使用されたメニューは削除できません。受付を止めるには非公開にしてください。'
                    : '削除できませんでした。もう一度お試しください。',
            );
            setBusy(false);
        }
    }

    return (
        <MenuDialog
            title={menu ? 'メニューを編集' : 'メニューを追加'}
            action={menu ? '変更を保存' : 'メニューを追加'}
            dirty={dirty}
            busy={busy}
            error={error}
            submit={save}
            cancel={() => finish()}
        >
            <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                <label className="block text-sm font-bold">
                    メニュー名
                    <input
                        name="name"
                        maxLength={120}
                        required
                        value={draft.name}
                        onChange={(e) => update({ name: e.target.value })}
                        className={field}
                        placeholder="例　リラクゼーション"
                    />
                </label>
                <label className="block text-sm font-bold">
                    説明 <span className="ml-1 text-xs font-normal text-slate-500">任意</span>
                    <textarea
                        name="description"
                        maxLength={1000}
                        rows={2}
                        value={draft.description}
                        onChange={(e) => update({ description: e.target.value })}
                        className={field + ' block resize-y leading-6'}
                        placeholder="内容やおすすめのポイント"
                    />
                </label>
            </section>
            <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                <fieldset>
                    <legend className="text-sm font-bold">最短時間</legend>
                    <div className="mt-2 grid grid-cols-5 gap-1 min-[360px]:gap-2">
                        {durations.map((v) => (
                            <button
                                key={v}
                                type="button"
                                className={choice + ' text-[13px]'}
                                aria-pressed={!custom && draft.duration === v}
                                onClick={() => {
                                    setCustom(false);
                                    update({ duration: v });
                                }}
                            >
                                {v}分
                            </button>
                        ))}
                        <button
                            type="button"
                            className={choice + ' text-[13px]'}
                            aria-pressed={custom}
                            onClick={() => setCustom(true)}
                        >
                            その他
                        </button>
                    </div>
                    {custom && (
                        <label className="mt-3 flex items-center gap-2 text-[13px] text-slate-600">
                            30〜240分
                            <input
                                name="duration"
                                aria-label="最短時間（分）"
                                inputMode="numeric"
                                value={draft.duration}
                                onFocus={(e) => e.target.select()}
                                onChange={(e) => update({ duration: digits(e.target.value) })}
                                className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-300 px-3 text-right text-base text-slate-900"
                            />
                            分
                        </label>
                    )}
                </fieldset>
                <fieldset>
                    <legend className="text-sm font-bold">料金設定</legend>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                        <button
                            className={choice}
                            type="button"
                            aria-pressed={!draft.free}
                            onClick={() => update({ free: false })}
                        >
                            有料
                        </button>
                        <button
                            className={choice}
                            type="button"
                            aria-pressed={draft.free}
                            onClick={() => update({ free: true })}
                        >
                            無料
                        </button>
                    </div>
                </fieldset>
                {draft.free ? (
                    <p className="rounded-xl bg-[#edf7f1] p-3 text-[13px] leading-5 text-[#19543f]">
                        無料メニューに料金ルールや手数料は適用されません。カード決済なしで予約を受け付けます。
                    </p>
                ) : (
                    <>
                        <div>
                            <label htmlFor="menu-rate" className="text-sm font-bold">
                                60分あたりの料金
                            </label>
                            <div className="mt-2 flex items-center gap-2">
                                <button
                                    type="button"
                                    aria-label="500円下げる"
                                    disabled={!priceValid || rate < 1500}
                                    className={control + ' text-xl'}
                                    onClick={() => update({ rate: String(rate - 500) })}
                                >
                                    −
                                </button>
                                <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-300 px-3 focus-within:border-[#19543f]">
                                    <input
                                        id="menu-rate"
                                        name="rate"
                                        inputMode="numeric"
                                        value={editingRate || !priceValid ? draft.rate : rate.toLocaleString('ja-JP')}
                                        onBlur={() => setEditingRate(false)}
                                        onChange={(e) => update({ rate: digits(e.target.value) })}
                                        ref={rateInput}
                                        onFocus={() => setEditingRate(true)}
                                        placeholder="金額"
                                        className="h-12 min-w-0 flex-1 text-right text-lg font-bold tabular-nums outline-none"
                                    />
                                    円
                                </div>
                                <button
                                    type="button"
                                    aria-label="500円上げる"
                                    disabled={!priceValid || rate > 299500}
                                    className={control + ' text-xl'}
                                    onClick={() => update({ rate: String(rate + 500) })}
                                >
                                    ＋
                                </button>
                            </div>
                        </div>
                        {durationValid && priceValid && (
                            <p
                                aria-live="polite"
                                className="flex flex-wrap items-center justify-between gap-1 rounded-xl bg-[#edf7f1] px-3 py-2.5 text-[13px] text-[#19543f]"
                            >
                                最短{minutes}分の基本料金
                                <strong className="text-lg tabular-nums">
                                    {formatCurrency(Math.round((rate * minutes) / 60))}
                                </strong>
                            </p>
                        )}
                    </>
                )}
            </section>
            {menu ? (
                <section className="rounded-2xl border border-slate-200 bg-white px-4 py-2">
                    <label className="flex min-h-12 cursor-pointer items-center justify-between gap-2 text-sm font-bold">
                        メニューを公開する
                        <input
                            type="checkbox"
                            role="switch"
                            className="peer sr-only"
                            checked={draft.active}
                            onChange={(e) => update({ active: e.target.checked })}
                        />
                        <span className="flex h-7 w-12 shrink-0 items-center rounded-full bg-slate-300 p-1 after:size-5 after:rounded-full after:bg-white peer-checked:justify-end peer-checked:bg-[#21664e] peer-focus-visible:outline-2" />
                    </label>
                    {online && (
                        <p className="pb-2 text-xs leading-5 text-[#8b5316]">
                            内容や公開設定を変更するとオフラインになります。
                        </p>
                    )}
                </section>
            ) : (
                <p className="px-1 text-[13px] text-slate-600">新しいメニューは公開設定で追加されます。</p>
            )}
            {menu && (
                <button type="button" onClick={remove} className="min-h-11 w-full text-sm font-semibold text-[#a43e32]">
                    このメニューを削除
                </button>
            )}
        </MenuDialog>
    );
}

export function MenuOrder({ menus, finish }: Props) {
    const { token } = useAuth();
    const [items, setItems] = useState(menus);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [moved, setMoved] = useState('');
    const [drag, setDrag] = useState<number | null>(null);
    const dirty = Boolean(error) || items.some((item, index) => item.public_id !== menus[index].public_id);

    function move(from: number, to: number) {
        if (busy || from === to || to < 0 || to >= items.length) return;
        const next = [...items];
        const [item] = next.splice(from, 1);
        next.splice(to, 0, item);
        setItems(next);
        setMoved(item.public_id);
        requestAnimationFrame(() =>
            document.getElementById('order-' + item.public_id)?.scrollIntoView({ block: 'nearest' }),
        );
    }

    async function save() {
        if (!token || busy || !dirty) return;
        setBusy(true);
        setError('');
        // Reuse the saved positions unless there are duplicates. A retry must also repair partial writes.
        const unique = new Set(menus.map((menu) => menu.sort_order)).size === menus.length;
        const changes = items
            .map((item, index) => ({ item, position: unique ? menus[index].sort_order : index }))
            .filter(({ item, position }) => error || item.sort_order !== position);
        const results = await Promise.allSettled(
            changes.map(({ item, position }) =>
                apiRequest(endpoint + '/' + item.public_id, { token, method: 'PATCH', body: { sort_order: position } }),
            ),
        );
        if (results.some((result) => result.status === 'rejected')) {
            setError('一部の並び順を保存できませんでした。再度保存するか、キャンセルして実際の順番をご確認ください。');
            setBusy(false);
            return;
        }
        finish('並び順を保存しました。');
    }
    return (
        <MenuDialog
            title="並び替え"
            action="並び順を保存"
            dirty={dirty}
            busy={busy}
            error={error}
            submit={save}
            cancel={() => finish(error ? '保存状況を再読み込みしています。' : undefined)}
        >
            <p className="px-1 text-[13px] leading-5 text-slate-600">
                上下の矢印で表示順を変更できます。<span className="hidden sm:inline">ドラッグでも移動できます。</span>
            </p>
            <ol className="space-y-2">
                {items.map((menu, i) => (
                    <li
                        key={menu.public_id}
                        id={'order-' + menu.public_id}
                        draggable={!busy}
                        onDragStart={(event) => {
                            event.dataTransfer.setData('text/plain', menu.public_id);
                            setDrag(i);
                        }}
                        onDragEnd={() => setDrag(null)}
                        onDragOver={(event) => {
                            if (drag !== null) event.preventDefault();
                        }}
                        onDrop={(event) => {
                            event.preventDefault();
                            if (drag !== null) move(drag, i);
                            setDrag(null);
                        }}
                        className={`flex items-center gap-2 rounded-2xl border p-3 sm:cursor-grab sm:px-5 ${menu.public_id === moved ? 'border-[#81b69e] bg-[#eff8f3]' : 'border-slate-200 bg-white'}`}
                    >
                        <span className="w-5 shrink-0 text-center text-sm font-semibold tabular-nums text-slate-500">
                            {i + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold">{menu.name}</p>
                            <p className="mt-1 text-xs text-slate-600">
                                {menu.is_active ? '公開' : '非公開'} · 最短{menu.minimum_duration_minutes}分
                            </p>
                        </div>
                        <button
                            type="button"
                            aria-label={menu.name + 'を上へ'}
                            className={control}
                            disabled={i === 0}
                            onClick={() => move(i, i - 1)}
                        >
                            <BookingIcon name="arrow" className="size-5 -rotate-90" />
                        </button>
                        <button
                            type="button"
                            aria-label={menu.name + 'を下へ'}
                            className={control}
                            disabled={i === items.length - 1}
                            onClick={() => move(i, i + 1)}
                        >
                            <BookingIcon name="arrow" className="size-5 rotate-90" />
                        </button>
                    </li>
                ))}
            </ol>
            <p className="sr-only" role="status">
                {moved &&
                    items.find((item) => item.public_id === moved)?.name +
                        'を' +
                        (items.findIndex((item) => item.public_id === moved) + 1) +
                        '番目に移動しました。'}
            </p>
        </MenuDialog>
    );
}
