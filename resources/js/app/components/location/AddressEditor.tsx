import { useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { ApiError, apiRequest, unwrapData } from '../../lib/api';
import type { ApiEnvelope, ServiceAddress } from '../../lib/types';
import { SettingsDialog } from '../SettingsDialog';
import { BookingIcon } from '../booking/BookingIcon';
import { LocationMapPicker } from './LocationMapPicker';
import { PlaceIcon, places, addressEndpoint } from './AddressPlace';

const card = 'rounded-2xl border border-slate-200 bg-white p-4 text-sm font-semibold';
const field =
    'mt-1.5 min-h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 text-base font-normal outline-none placeholder:text-slate-400 focus:border-[#a57935] focus:ring-2 focus:ring-[#f6e8ce]';
const hint = 'text-[13px] font-normal leading-5 text-slate-600';
type PlaceType = ServiceAddress['place_type'];

function initialDraft(address: ServiceAddress | null, first: boolean) {
    const prefecture = address?.prefecture ?? '';
    const city = address?.city ?? '';
    const address_line = address?.address_line ?? '';
    return {
        place_type: address?.place_type ?? 'home',
        label: address?.label ?? '',
        postal_code: address?.postal_code ?? '',
        prefecture,
        city,
        address_line,
        building: address?.building ?? '',
        access_notes: address?.access_notes ?? '',
        is_default: first || !!address?.is_default,
        pin: address
            ? {
                  lat: String(address.lat ?? ''),
                  lng: String(address.lng ?? ''),
                  query: prefecture.trim() + city.trim() + address_line.trim(),
              }
            : null,
    };
}

type Draft = ReturnType<typeof initialDraft>;
type Props = { address: ServiceAddress | null; first: boolean; finish: (result?: string, id?: string) => void };

export function AddressEditor({ address, first, finish }: Props) {
    const { token } = useAuth();
    const [initial] = useState(() => initialDraft(address, first));
    const [draft, setDraft] = useState(initial);
    const [map, setMap] = useState(false);
    const [searching, setSearching] = useState(false);
    const [locating, setLocating] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const dirty = JSON.stringify(initial) !== JSON.stringify(draft);
    const query = [draft.prefecture, draft.city, draft.address_line].map((s) => s.trim()).join('');
    const pin = draft.pin?.query === query && draft.pin.lat && draft.pin.lng ? draft.pin : null;
    const endpoint = address ? addressEndpoint + '/' + address.public_id : addressEndpoint;
    function patch(changes: Partial<Draft>) {
        setDraft((current) => ({ ...current, ...changes }));
        setError('');
    }
    async function remove() {
        if (
            !token ||
            !address ||
            busy ||
            !window.confirm('「' + (address.label || places[address.place_type].label) + '」の住所を削除しますか？\n確定済みの予約には、確定時の住所が残ります。')
        )
            return;
        setBusy(true);
        try {
            await apiRequest(endpoint, { token, method: 'DELETE' });
            finish('住所を削除しました。');
        } catch (e) {
            setError(e instanceof ApiError ? e.message : '住所を削除できませんでした。');
        } finally {
            setBusy(false);
        }
    }
    async function submit() {
        if (!token || busy) return;
        setError('');
        if (!map) {
            if (!draft.address_line.trim()) {
                setError('町名・番地を入力してください。');
                return;
            }
            setMap(true);
            return;
        }
        if (!pin || locating || searching) return;
        setBusy(true);
        try {
            const saved = unwrapData(
                await apiRequest<ApiEnvelope<ServiceAddress>>(endpoint, {
                    token,
                    method: address ? 'PATCH' : 'POST',
                    body: {
                        label: draft.label.trim() || null,
                        place_type: draft.place_type,
                        postal_code: draft.postal_code.trim() || null,
                        prefecture: draft.prefecture.trim() || null,
                        city: draft.city.trim() || null,
                        address_line: draft.address_line.trim(),
                        building: draft.building.trim() || null,
                        access_notes: draft.access_notes.trim() || null,
                        lat: Number(pin.lat),
                        lng: Number(pin.lng),
                        ...(!address ? { is_default: draft.is_default } : {}),
                    },
                }),
            );
            if (address && !address.is_default && draft.is_default) {
                try {
                    await apiRequest(endpoint + '/default', { token, method: 'POST' });
                } catch {
                    finish('住所は保存しました。既定への変更は一覧から再度お試しください。', saved.public_id);
                    return;
                }
            }
            finish(address ? '住所を更新しました。' : '住所を追加しました。', saved.public_id);
        } catch (e) {
            setError(e instanceof ApiError ? e.message : '住所を保存できませんでした。もう一度お試しください。');
        } finally {
            setBusy(false);
        }
    }

    function input(
        name: 'label' | 'postal_code' | 'prefecture' | 'city' | 'address_line' | 'building',
        label: string,
        placeholder: string,
        maxLength: number,
        autoComplete = 'off',
    ) {
        return (
            <label className="block min-w-0">
                {label}
                {name === 'address_line' && <span className="ml-2 text-xs font-medium text-rose-700">必須</span>}
                <input
                    type="text"
                    name={name}
                    className={field}
                    placeholder={placeholder}
                    maxLength={maxLength}
                    autoComplete={autoComplete}
                    inputMode={name === 'postal_code' ? 'numeric' : 'text'}
                    required={name === 'address_line'}
                    value={draft[name]}
                    onChange={(e) => patch({ [name]: e.target.value })}
                />
            </label>
        );
    }

    return (
        <SettingsDialog
            mode="user"
            title={address ? '住所を編集' : '住所を追加'}
            action={map ? (address ? '変更を保存' : '住所を保存') : '地図で確認する'}
            canSubmit={!map || (!!pin && dirty && !locating && !searching)}
            dirty={dirty}
            busy={busy}
            error={error}
            submit={() => void submit()}
            cancel={() => finish()}
            back={
                map
                    ? () => {
                          setError('');
                          setLocating(false);
                          setSearching(false);
                          setMap(false);
                      }
                    : undefined
            }
        >
            <ol className="mx-auto flex max-w-sm items-center justify-center gap-3 px-3 pb-1 text-[13px] font-semibold">
                {['住所を入力', '地図で確認'].map((step, i) => {
                    const current = Number(map) === i;
                    return (
                        <li
                            key={step}
                            aria-current={current ? 'step' : undefined}
                            className={'flex items-center gap-2 ' + (current ? 'text-[#17202b]' : 'text-slate-500')}
                        >
                            {i === 1 && <span className="mr-1 w-7 border-t border-slate-300" />}
                            <span
                                className={
                                    'grid size-6 place-items-center rounded-full text-xs ' +
                                    (current ? 'bg-[#17202b] text-white' : 'bg-slate-200')
                                }
                            >
                                {i === 0 && map ? <BookingIcon name="check" className="size-4" /> : i + 1}
                            </span>
                            {step}
                        </li>
                    );
                })}
            </ol>
            {!map ? (
                <>
                    <section className={card}>
                        <h3>場所の種類</h3>
                        <div className="mt-2 mb-4 grid grid-cols-4 gap-1.5">
                            {(Object.keys(places) as PlaceType[]).map((type) => (
                                <button
                                    key={type}
                                    type="button"
                                    className="flex min-h-17 flex-col items-center justify-center gap-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 aria-pressed:border-[#b58a49] aria-pressed:bg-[#fff8eb] aria-pressed:text-[#80571e]"
                                    aria-pressed={draft.place_type === type}
                                    onClick={() => patch({ place_type: type })}
                                >
                                    <PlaceIcon type={type} />
                                    {places[type].label}
                                </button>
                            ))}
                        </div>
                        {input('label', '表示名（任意）', '例　' + places[draft.place_type].label, 80)}
                    </section>
                    <section className={card + ' space-y-4'}>
                        <div className="grid grid-cols-2 gap-3">
                            {input('postal_code', '郵便番号', '160-0023', 20, 'postal-code')}
                            {input('prefecture', '都道府県', '東京都', 50, 'address-level1')}
                        </div>
                        {input('city', '市区町村', '新宿区', 100, 'address-level2')}
                        {input('address_line', '町名・番地', '西新宿 1-2-3', 500, 'address-line1')}
                        {input('building', '建物名・部屋番号', 'サンプルビル 301', 255, 'address-line2')}
                    </section>
                    <section className={card}>
                        <label>
                            待ち合わせの補足（任意）
                            <textarea
                                className={field + ' py-3'}
                                name="access_notes"
                                rows={2}
                                value={draft.access_notes}
                                placeholder="例　正面入口で待ち合わせ"
                                maxLength={1000}
                                onChange={(e) => patch({ access_notes: e.target.value })}
                            />
                        </label>
                        {address && (
                            <p className={hint + ' mt-3'}>
                                ここで変更した住所は、確定済みの予約には反映されません。住所を削除しても、予約には確定時の住所とピンの位置が残ります。
                            </p>
                        )}
                        {first || address?.is_default ? (
                            <p className={hint + ' mt-3'}>
                                {first
                                    ? '最初の住所は自動で既定になります。'
                                    : '既定の住所です。変更するには一覧で別の住所を既定にしてください。'}
                            </p>
                        ) : (
                            <label className="mt-2 flex min-h-12 items-center gap-3">
                                <input
                                    type="checkbox"
                                    className="size-5 accent-[#17202b]"
                                    checked={draft.is_default}
                                    onChange={(e) => patch({ is_default: e.target.checked })}
                                />
                                この住所を既定にする
                            </label>
                        )}
                    </section>
                    {address && (
                        <button
                            type="button"
                            className="min-h-12 w-full text-sm font-semibold text-rose-700"
                            onClick={() => void remove()}
                        >
                            この住所を削除
                        </button>
                    )}
                </>
            ) : (
                <>
                    <section className={card}>
                        <div className="flex items-center justify-between gap-2">
                            <h3 className="font-bold">{draft.label.trim() || places[draft.place_type].label}</h3>
                            <span
                                className={
                                    'shrink-0 rounded-md px-2 py-1 text-xs ' +
                                    (pin ? 'bg-[#e6f3eb] text-[#19543f]' : 'bg-[#f8edda] text-[#79521c]')
                                }
                            >
                                {pin ? 'ピン設定済み' : 'ピン未設定'}
                            </span>
                        </div>
                        <p className={hint + ' mt-1'}>
                            {query} {draft.building}
                        </p>
                    </section>
                    <section className={card}>
                        <h3>待ち合わせの位置</h3>
                        <p className={hint + ' mt-1 mb-3'}>
                            {locating
                                ? '現在地を取得しています。'
                                : pin
                                  ? '移動時間や料金の目安に使う位置です。地図をタップして調整できます。'
                                  : '検索結果を選ぶか、地図をタップしてピンを置いてください。'}
                        </p>
                        <LocationMapPicker
                            label="待ち合わせ場所"
                            latValue={pin?.lat ?? ''}
                            lngValue={pin?.lng ?? ''}
                            initialQuery={query}
                            isSearching={searching}
                            setIsSearching={setSearching}
                            clearPin={() => patch({ pin: null })}
                            locating={locating}
                            setLocating={setLocating}
                            onChange={(lat, lng) => patch({ pin: { lat, lng, query } })}
                            searchToken={token}
                            disabled={busy}
                        />
                    </section>
                </>
            )}
        </SettingsDialog>
    );
}
