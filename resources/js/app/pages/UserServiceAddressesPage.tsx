import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LoadingScreen } from '../components/LoadingScreen';
import { BookingIcon } from '../components/booking/BookingIcon';
import { AddressEditor } from '../components/location/AddressEditor';
import { PlaceIcon, places, addressEndpoint } from '../components/location/AddressPlace';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { ApiError, apiRequest, unwrapData } from '../lib/api';
import type { ApiEnvelope, ServiceAddress } from '../lib/types';

const container = 'mx-auto w-full max-w-[680px] px-4 sm:px-6';

function AddressPrivacyNotice({ cancel, proceed }: { cancel: () => void; proceed: () => void }) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const dialog = ref.current!;
        dialog.showModal();
        return () => dialog.close();
    }, []);
    return (
        <dialog
            ref={ref}
            aria-labelledby="address-privacy-title"
            aria-describedby="address-privacy-details"
            onCancel={cancel}
            className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[420px] overscroll-contain rounded-3xl bg-white p-5 text-[#17202b] shadow-xl backdrop:bg-slate-950/55 sm:p-6"
        >
            <div className="mx-auto mb-3 grid size-14 place-items-center rounded-full bg-[#e6f3eb] text-[#19543f]">
                <BookingIcon name="shield" className="size-8" />
            </div>
            <h2
                id="address-privacy-title"
                tabIndex={-1}
                autoFocus
                className="text-center text-lg font-bold leading-7 outline-none"
            >
                住所を登録しただけでは
                <br />
                タチキャストに公開されません
            </h2>
            <div id="address-privacy-details" className="my-5 space-y-3 text-sm leading-6">
                <p>タチキャストを検索しても、相手に住所やピンの位置は伝わりません。</p>
                <div className="rounded-2xl bg-[#fff7e8] px-4 py-3 text-[#674818]">
                    <h3 className="mb-1 font-bold">予約を申し込んだ後の公開範囲</h3>
                    <p>
                        予約確定前に相手に伝わるのは、<strong>都道府県と市区町村だけ</strong>です。
                    </p>
                    <p className="mt-2">
                        予約が確定すると、その時点の住所、建物名・部屋番号、表示名、補足、ピンの位置が相手に共有されます。
                    </p>
                    <p className="mt-2 font-bold">
                        その後、住所を変更・削除しても、確定済みの予約には確定時の情報が残ります。
                    </p>
                </div>
            </div>
            <button
                type="button"
                onClick={proceed}
                className="min-h-12 w-full rounded-xl bg-[#17202b] text-[15px] font-bold text-white hover:bg-slate-700"
            >
                確認して住所を入力する
            </button>
            <button
                type="button"
                onClick={cancel}
                className="mt-1 min-h-11 w-full text-sm font-semibold text-slate-600"
            >
                キャンセル
            </button>
        </dialog>
    );
}

function AddressCard({
    address,
    edit,
    setDefault,
    pending,
}: {
    address: ServiceAddress;
    edit: () => void;
    setDefault: () => void;
    pending: boolean;
}) {
    const name = address.label || places[address.place_type].label;
    return (
        <article
            className={
                'rounded-2xl border bg-white shadow-sm ' +
                (address.is_default ? 'border-[#cba76b]' : 'border-slate-200')
            }
        >
            <button
                type="button"
                id={'edit-' + address.public_id}
                onClick={edit}
                aria-label={name + (address.is_default ? '（既定）' : '') + 'の住所を編集'}
                aria-describedby={'address-' + address.public_id}
                className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 rounded-t-2xl p-4 text-left hover:bg-slate-50"
            >
                <span
                    className={
                        'row-span-2 grid size-11 place-items-center rounded-xl ' +
                        (address.is_default ? 'bg-[#f8edda] text-[#875d21]' : 'bg-slate-100 text-slate-600')
                    }
                >
                    <PlaceIcon type={address.place_type} />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="mb-1 flex flex-wrap items-center gap-2 font-bold">
                        {name}
                        {address.is_default && (
                            <span className="rounded-md bg-[#f8edda] px-2 py-0.5 text-xs text-[#79521c]">既定</span>
                        )}
                    </span>
                </span>
                <span className="mt-0.5 flex shrink-0 items-center gap-0.5 text-[13px] font-semibold text-slate-600">
                    編集
                    <BookingIcon name="arrow" className="size-3.5" />
                </span>
                <span
                    id={'address-' + address.public_id}
                    className="col-span-2 col-start-2 text-sm leading-5 text-slate-600"
                >
                    {[address.prefecture, address.city, address.address_line].filter(Boolean).join('')}
                    {address.building && <span className="block">{address.building}</span>}
                </span>
            </button>
            <div className="mx-4 flex items-center border-t border-slate-100 text-[13px] font-semibold">
                {!address.is_default && (
                    <button
                        type="button"
                        onClick={setDefault}
                        className="min-h-12 flex-1 text-slate-600 hover:underline"
                    >
                        {pending ? '変更中…' : '既定にする'}
                    </button>
                )}
                {!address.is_default && <span aria-hidden="true" className="h-4 border-l border-slate-200" />}
                <Link
                    to={'/therapists?service_address_id=' + encodeURIComponent(address.public_id)}
                    className="flex min-h-12 flex-[1.4] items-center justify-center gap-1 text-[#815b23] hover:underline"
                >
                    <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        className="size-4"
                        stroke="currentColor"
                        strokeWidth="2"
                        fill="none"
                    >
                        <circle cx="10" cy="10" r="7" />
                        <path d="m15 15 6 6" />
                    </svg>
                    この住所で探す
                </Link>
            </div>
        </article>
    );
}

export function UserServiceAddressesPage() {
    usePageTitle('住所');
    const { token } = useAuth();
    const [addresses, setAddresses] = useState<ServiceAddress[] | null>(null);
    const [editor, setEditor] = useState<ServiceAddress | 'notice' | 'add' | null>(null);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [pending, setPending] = useState('');
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const saved = useRef<string | undefined>(undefined);
    const load = useCallback(
        async (signal?: AbortSignal) => {
            if (!token) return;
            setLoading(true);
            try {
                const data = unwrapData(
                    await apiRequest<ApiEnvelope<ServiceAddress[]>>(addressEndpoint, { token, signal }),
                );
                if (signal?.aborted) return;
                setAddresses(data);
                setFailed(false);
            } catch {
                if (!signal?.aborted) setFailed(true);
            } finally {
                if (!signal?.aborted) setLoading(false);
            }
        },
        [token],
    );
    useEffect(() => {
        const controller = new AbortController();
        void load(controller.signal);
        return () => controller.abort();
    }, [load]);
    useEffect(() => {
        if (!saved.current || loading || failed) return;
        const card = document.getElementById('edit-' + saved.current);
        saved.current = undefined;
        card?.focus({ preventScroll: true });
        card?.closest('article')?.scrollIntoView({ block: 'nearest' });
    }, [addresses, loading, failed]);

    function open(next: NonNullable<typeof editor>) {
        setError('');
        setMessage('');
        setEditor(next);
    }
    function finish(result?: string, id?: string) {
        setEditor(null);
        if (result) {
            saved.current = id;
            setMessage(result);
            void load();
        }
    }
    async function setDefault(address: ServiceAddress) {
        if (!token || pending) return;
        setPending(address.public_id);
        setMessage('');
        setError('');
        try {
            await apiRequest(addressEndpoint + '/' + address.public_id + '/default', { method: 'POST', token });
            finish('既定の住所を変更しました。', address.public_id);
        } catch (e) {
            setError(e instanceof ApiError ? e.message : '既定の住所を変更できませんでした。');
        } finally {
            setPending('');
        }
    }

    if (loading && !addresses)
        return <LoadingScreen title="住所を読み込み中" message="登録した待ち合わせ場所を確認しています。" />;
    const busy = loading || !!pending;
    return (
        <main className="flex h-[calc(100dvh-var(--mode-bar-height,0px))] flex-col bg-[#f5f6f7] text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="shrink-0 border-b border-slate-200 bg-white">
                <div
                    className={
                        container +
                        ' grid min-h-15 grid-cols-[1fr_auto_1fr] items-center text-[13px] font-semibold sm:min-h-17 sm:text-sm'
                    }
                >
                    <Link
                        to="/user/dashboard"
                        className="flex min-h-11 items-center gap-1 justify-self-start hover:underline"
                    >
                        <BookingIcon name="back" />
                        マイページ
                    </Link>
                    <h1 className="text-base font-bold sm:text-lg">住所</h1>
                    <Link
                        to="/therapists"
                        className="flex min-h-11 items-center gap-1 justify-self-end hover:underline"
                    >
                        検索へ
                        <BookingIcon name="arrow" className="size-4" />
                    </Link>
                </div>
            </header>
            {message && (
                <div className={container}>
                    <p
                        role="status"
                        className="mt-3 flex items-center gap-2 rounded-xl bg-[#e6f3eb] p-3 text-sm font-semibold text-[#19543f]"
                    >
                        <BookingIcon name="check" />
                        {message}
                    </p>
                </div>
            )}
            {error && (
                <div className={container}>
                    <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
                        {error}
                    </p>
                </div>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <div className={container + ' pb-5'}>
                    {failed ? (
                        <div
                            role="alert"
                            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
                        >
                            最新の住所を取得できませんでした。
                            <button className="min-h-11 underline" disabled={loading} onClick={() => void load()}>
                                再読み込み
                            </button>
                        </div>
                    ) : addresses?.length ? (
                        <>
                            <div className="py-5">
                                <h2 className="flex items-center justify-between text-lg font-bold">
                                    待ち合わせ場所
                                    <span className="text-sm font-medium text-slate-600">{addresses.length}件</span>
                                </h2>
                                <p className="mt-1 text-[13px] leading-5 text-slate-600">
                                    {addresses.some((a) => a.is_default)
                                        ? '検索時は既定の住所が最初に選ばれます。'
                                        : 'よく使う住所を「既定にする」で選べます。'}
                                </p>
                            </div>
                            <div className="space-y-3" inert={busy}>
                                {addresses.map((address) => (
                                    <AddressCard
                                        key={address.public_id}
                                        address={address}
                                        pending={pending === address.public_id}
                                        edit={() => open(address)}
                                        setDefault={() => void setDefault(address)}
                                    />
                                ))}
                            </div>
                        </>
                    ) : (
                        <div className="mt-6 rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center">
                            <span className="mx-auto mb-4 grid size-14 place-items-center rounded-full bg-[#f8edda] text-[#80571e]">
                                <BookingIcon name="pin" className="size-7" />
                            </span>
                            <h2 className="text-lg font-bold">待ち合わせ場所を登録</h2>
                            <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-600">
                                住所を入力して地図で位置を確認すると、移動時間や料金の目安を見ながらタチキャストを探せます。
                            </p>
                        </div>
                    )}
                </div>
            </div>
            {!failed && (
                <div className="shrink-0 border-t border-slate-200 bg-white pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
                    <div className={container}>
                        <p className="mb-2 flex items-center justify-center gap-1.5 text-center text-xs text-slate-600">
                            <BookingIcon name="shield" className="size-4" />
                            住所の登録だけでは相手に公開されません
                        </p>
                        <button
                            type="button"
                            onClick={() => open('notice')}
                            disabled={busy}
                            className="flex min-h-13 w-full items-center justify-center gap-2 rounded-xl bg-[#17202b] font-bold text-white hover:bg-slate-700 disabled:opacity-50"
                        >
                            <span aria-hidden="true" className="text-xl font-normal">
                                ＋
                            </span>
                            住所を追加
                        </button>
                    </div>
                </div>
            )}
            {editor === 'notice' ? (
                <AddressPrivacyNotice cancel={() => finish()} proceed={() => open('add')} />
            ) : (
                editor && (
                    <AddressEditor
                        address={editor === 'add' ? null : editor}
                        first={addresses?.length === 0}
                        finish={finish}
                    />
                )
            )}
        </main>
    );
}
