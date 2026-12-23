import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { BookingIcon } from '../components/booking/BookingIcon';
import { BookingNote, actionButton, card } from '../components/booking/BookingAction';
import { DashboardListLayout, ListLoadError } from '../components/discovery/DashboardListLayout';
import { FormSelect } from '../components/FormSelect';
import { useAuth } from '../hooks/useAuth';
import { useDashboardData } from '../hooks/useDashboardData';
import { usePageTitle } from '../hooks/usePageTitle';
import { trackTravelRequestComplete } from '../lib/analytics';
import { ApiError, apiRequest } from '../lib/api';
import { formatJstDateTime } from '../lib/datetime';
import { getDefaultServiceAddress } from '../lib/discovery';
import type { ApiEnvelope, ServiceAddress, TherapistDetail, TherapistTravelRequestRecord } from '../lib/types';
import { isTravelPrefecture, prefectureOptions } from '../lib/travelRequests';

const options = {
    '': '都道府県を選択してください',
    ...Object.fromEntries(prefectureOptions.map((name) => [name, name])),
};
type Limits = {
    remaining: number;
    quota_available_at: string | null;
    area_available_at: Record<string, string>;
    restricted_until: string | null;
};

const unavailable = '現在、このタチキャストに出張リクエストを送信できません。';

function isUnavailable(status?: number) {
    return status === 403 || status === 404 || status === 409;
}

function sendError(error: unknown) {
    if (error instanceof ApiError) {
        if (error.status === 422 && error.errors?.prefecture) return '希望エリアを選び直してください。';
        if (error.status === 422) return '連絡先やSNSの情報を含めずに、希望の日時やエリアを入力してください。';
        if (error.status === 429)
            return error.message.includes('restricted')
                ? '現在、出張リクエストの送信が制限されています。'
                : '送信上限に達しました。時間をおいてお試しください。';
        if (error.status === 409 && error.message.includes('same prefecture'))
            return 'このエリアのリクエストは送信済みです。';
        if (isUnavailable(error.status)) return unavailable;
    }
    return '送信結果を確認できませんでした。再送する前に送信状況をご確認ください。';
}

export function UserTherapistTravelRequestPage() {
    const { publicId = '' } = useParams();
    const { search } = useLocation();
    usePageTitle('出張リクエスト');
    return (
        <DashboardListLayout
            title="出張リクエスト"
            role="user"
            back={{ to: '/therapists/' + publicId + search, label: 'プロフィール' }}
        >
            <TravelForm key={publicId + search} id={publicId} />
        </DashboardListLayout>
    );
}

function TravelForm({ id }: { id: string }) {
    const { token } = useAuth();
    const [params] = useSearchParams();
    const base = '/therapists/' + id;
    const detail = useDashboardData<TherapistDetail>(base);
    const addresses = useDashboardData<ServiceAddress[]>('/me/service-addresses');
    const limits = useDashboardData<Limits>(base + '/travel-request-limits');
    const [choice, setChoice] = useState<string>();
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [sent, setSent] = useState<TherapistTravelRequestRecord>();
    const [failedPhoto, setFailedPhoto] = useState<string>();
    const addressId = params.get('service_address_id');
    const address = addresses.data?.find((row) => row.public_id === addressId);
    const suggested =
        [
            address?.prefecture,
            params.get('prefecture'),
            addressId ? null : getDefaultServiceAddress(addresses.data ?? [])?.prefecture,
        ].find(isTravelPrefecture) ?? '';
    // Keep the initial suggestion stable when focus triggers an address reload.
    useEffect(() => {
        if (addresses.data || addresses.failed) setChoice((current) => current ?? suggested);
    }, [addresses.data, addresses.failed, suggested]);
    const prefecture = choice ?? suggested;
    const info = limits.data;
    const areaUntil = info?.area_available_at?.[prefecture];
    const unlock = [info?.restricted_until, info?.quota_available_at, areaUntil]
        .filter((time): time is string => !!time)
        .sort()
        .at(-1);
    const reason = info?.restricted_until
        ? '現在、送信が制限されています。'
        : info?.remaining === 0
          ? '過去7日間の送信上限に達しました。'
          : areaUntil
            ? 'この相手には' + prefecture + 'の希望を送信済みです。'
            : '';
    const { retry } = limits;
    useEffect(() => {
        if (!unlock || sent) return;
        const delay = Date.parse(unlock) - Date.now();
        const timer = window.setTimeout(retry, Math.min(86400000, delay < 0 ? 30000 : delay + 1000));
        return () => window.clearTimeout(timer);
    }, [unlock, retry, sent]);
    const detailData = detail.data;
    const available = !!detailData && !detailData.is_self_view && !reason && !!info && !limits.failed && !detail.failed;
    const valid = available && isTravelPrefecture(prefecture) && !!message.trim() && !sent && !busy;
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!token || !valid) return;
        setBusy(true);
        setError('');
        try {
            const { data } = await apiRequest<ApiEnvelope<TherapistTravelRequestRecord>>(base + '/travel-requests', {
                token,
                method: 'POST',
                body: { prefecture, message: message.trim() },
            });
            setSent(data);
            window.scrollTo(0, 0);
            trackTravelRequestComplete({ therapist_id: id, prefecture });
        } catch (err) {
            setError(sendError(err));
            if (!(err instanceof ApiError) || [409, 429].includes(err.status) || err.status >= 500) retry();
        } finally {
            setBusy(false);
        }
    }
    const nextParams = new URLSearchParams(params);
    nextParams.delete('prefecture');
    nextParams.delete('travel_prefecture');
    const destination = sent?.prefecture ?? prefecture;
    if (isTravelPrefecture(destination)) {
        const matching = (addresses.data ?? []).filter((row) => row.prefecture === destination);
        const meeting = address?.prefecture === destination ? address : getDefaultServiceAddress(matching);
        nextParams.set('travel_prefecture', destination);
        if (meeting) nextParams.set('service_address_id', meeting.public_id);
        else nextParams.delete('service_address_id');
        if (!meeting || meeting.public_id !== addressId) {
            nextParams.delete('availability_slot_id');
            nextParams.delete('requested_start_at');
            nextParams.delete('walking_time_range');
        }
    }
    const slots = '/user' + base + '/availability' + (nextParams.size ? '?' + nextParams : '');
    const primary = actionButton + ' gap-2 bg-[#815721] text-white';
    if (!sent && (isUnavailable(detail.errorStatus) || isUnavailable(limits.errorStatus) || error === unavailable)) {
        return (
            <section className={card + ' space-y-4 text-center'}>
                <p role="alert">{unavailable}</p>
                <Link className={primary} to="/user/therapists">
                    タチキャストを探す
                </Link>
            </section>
        );
    }
    if (!detailData)
        return detail.failed ? (
            <ListLoadError retry={detail.retry} />
        ) : (
            <p role="status" className="py-10 text-center">
                読み込み中…
            </p>
        );
    const photo = detailData.photos[0]?.url;
    return (
        <>
            <section className={card + ' flex items-center gap-3'}>
                {photo && photo !== failedPhoto ? (
                    <img
                        alt=""
                        src={photo}
                        onError={() => setFailedPhoto(photo)}
                        className="size-14 shrink-0 rounded-full object-cover"
                    />
                ) : (
                    <span className="grid size-14 shrink-0 place-items-center rounded-full bg-[#f5ead8] text-[#815721]">
                        <BookingIcon name="person" className="size-6" />
                    </span>
                )}
                <div>
                    <p className="text-xs font-semibold text-slate-600">{sent ? '送信先' : 'リクエスト先'}</p>
                    <h2 className="mt-1 text-lg font-bold">{detailData.public_name}</h2>
                </div>
            </section>
            {sent ? (
                <section role="status" className={card + ' text-center'}>
                    <span className="mx-auto grid size-12 place-items-center rounded-full bg-emerald-50 text-emerald-800">
                        <BookingIcon name="check" className="size-7" />
                    </span>
                    <h2 className="mt-3 text-lg font-bold">{sent.prefecture}の希望を送りました</h2>
                    <p className="mt-2 text-[13px] leading-6 text-slate-600">
                        出張の希望を伝える手続きが完了しました。
                        <br />
                        予約は空き枠が公開された後にお申し込みください。
                    </p>
                    <div className="my-4 rounded-xl bg-slate-50 p-3 text-left">
                        <p className="text-xs font-semibold text-slate-600">
                            送信内容　{formatJstDateTime(sent.created_at)}
                        </p>
                        <p className="mt-2 whitespace-pre-wrap leading-6">{sent.message ?? message.trim()}</p>
                    </div>
                    <Link className={primary} to={slots}>
                        <BookingIcon name="calendar" />
                        空き枠を見る
                    </Link>
                    <Link
                        className="mt-2 inline-flex min-h-11 items-center font-semibold text-[#815721]"
                        to={base + (params.size ? '?' + params : '')}
                    >
                        プロフィールに戻る
                    </Link>
                </section>
            ) : detailData.is_self_view ? (
                <p className={card}>自分には出張リクエストを送信できません。</p>
            ) : (
                <>
                    <form onSubmit={submit}>
                        <fieldset disabled={busy} className={card + ' min-w-0 space-y-4'}>
                            <div>
                                <h2 className="text-base font-bold">どこで会いたいですか？</h2>
                                <p className="mt-1 text-[13px] leading-5 text-slate-600">
                                    タチキャストに出張先や日時の希望を伝えます。予約の確定や個別の返信はありません。
                                </p>
                            </div>
                            <FormSelect
                                label="希望エリア"
                                options={options}
                                value={prefecture}
                                onChange={(v) => {
                                    setChoice(v);
                                    setError('');
                                }}
                            />
                            <BookingNote
                                required
                                label="希望メッセージ"
                                value={message}
                                onChange={(v) => {
                                    setMessage(v);
                                    setError('');
                                }}
                                limit={1000}
                                placeholder="例　福岡市内で、金曜日の夜に空き枠があるとうれしいです。"
                                hint="詳しい住所や連絡先、SNSのアカウントは書かないでください。"
                            />
                            <div
                                className={
                                    'rounded-xl p-3 text-[13px] leading-5 ' +
                                    (reason ? 'bg-amber-50 text-amber-950' : 'bg-[#fbf6ee] text-[#68461d]')
                                }
                            >
                                <div className="flex items-center gap-2 font-bold">
                                    <BookingIcon name="clock" className="size-4" />
                                    7日間で合計5件まで
                                    {info && !limits.failed && <span className="ml-auto">残り{info.remaining}件</span>}
                                </div>
                                <p className="mt-1">同じタチキャストには、都道府県ごとに7日間で1件まで送れます。</p>
                                {reason && (
                                    <p role="status" className="mt-2 border-t border-amber-200 pt-2 font-semibold">
                                        {reason}
                                        {unlock && (
                                            <span className="block">
                                                {formatJstDateTime(unlock, {
                                                    month: 'long',
                                                    day: 'numeric',
                                                    hour: '2-digit',
                                                    minute: '2-digit',
                                                    second: '2-digit',
                                                })}
                                                以降に送信できます。
                                            </span>
                                        )}
                                    </p>
                                )}
                            </div>
                            {(limits.failed || detail.failed) && (
                                <ListLoadError
                                    retry={() => {
                                        limits.retry();
                                        if (detail.failed) detail.retry();
                                    }}
                                />
                            )}
                            {error && !reason && (
                                <p role="alert" className="text-rose-800">
                                    {error}
                                </p>
                            )}
                            <button className={primary} disabled={!valid} type="submit">
                                <BookingIcon name="go" className="size-4" />
                                {busy
                                    ? '送信中…'
                                    : !info && !limits.failed
                                      ? '送信状況を確認中…'
                                      : '出張リクエストを送る'}
                            </button>
                        </fieldset>
                    </form>
                    <Link className={actionButton + ' gap-2 border border-slate-300 bg-white'} to={slots}>
                        <BookingIcon name="calendar" className="size-4" />
                        空き枠を見る
                    </Link>
                </>
            )}
        </>
    );
}
