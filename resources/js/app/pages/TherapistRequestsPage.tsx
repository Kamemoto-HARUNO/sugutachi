import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { BookingFlowLayout } from '../layouts/BookingFlowLayout';
import { LoadingScreen } from '../components/LoadingScreen';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToastOnMessage } from '../hooks/useToastOnMessage';
import { ApiError, apiRequest, unwrapData } from '../lib/api';
import {
    buildDemandFeeContextItems,
    formatDemandFeeAdjustmentAmount,
    formatDemandFeeRuleCondition,
    formatDemandFeeRuleLabel,
    getDemandFeeAppliedRules,
} from '../lib/bookingPricing';
import {
    buildRoundedJstDateTimeLocalValue,
    parseJstDateTimeLocalInput,
    formatJstDateTimeLocalValue,
} from '../lib/datetime';
import { formatCurrency } from '../lib/discovery';
import { useToast } from '../hooks/useToast';
import {
    danger,
    ProposalComparison,
    requestPanel,
    RequestRow,
    requestTime,
    note,
    warning,
    useDeadline,
} from '../components/booking/RequestSummary';
import { fieldClass, primaryButton, secondaryButton } from '../components/booking/AvailabilityWeek';
import { BookingIcon } from '../components/booking/BookingIcon';
import type {
    ApiEnvelope,
    BookingDetailRecord,
    BookingCounterpartyUserProfile,
    TherapistBookingRequestRecord,
} from '../lib/types';

function requestTypeLabel(value: 'on_demand' | 'scheduled'): string {
    return value === 'scheduled' ? '予定予約' : '今すぐ';
}

function formatRemainingLabel(seconds: number | null): string {
    if (seconds == null) {
        return '期限なし';
    }

    if (seconds <= 0) {
        return '期限切れ';
    }

    const minutes = Math.ceil(seconds / 60);

    if (minutes < 60) {
        return `残り${minutes}分`;
    }

    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;

    if (remainingMinutes === 0) {
        return `残り${hours}時間`;
    }

    return `残り${hours}時間${remainingMinutes}分`;
}

function buildRequestListPath(search: string): string {
    const params = new URLSearchParams(search);
    params.set('group', 'requested');
    params.delete('request_type');

    const query = params.toString();

    return query ? `/therapist/bookings?${query}` : '/therapist/bookings?group=requested';
}

function buildRequestMeetingPlace(address: BookingDetailRecord['service_address']): string {
    if (!address) {
        return '未設定';
    }

    const parts = [address.prefecture, address.city].filter(Boolean);

    return parts.length > 0 ? parts.join(' ') : '市区町村未設定';
}

const ageRangeLabels: Record<string, string> = {
    '18_24': '18-24歳',
    '20s': '20代',
    '30s': '30代',
    '40s': '40代',
    '50s': '50代',
    '60_plus': '60歳以上',
};

const bodyTypeLabels: Record<string, string> = {
    slim: '細身',
    average: '普通',
    muscular: '筋肉質',
    chubby: 'ぽっちゃり',
    large: '大柄',
    other: 'その他',
};

const weightRangeLabels: Record<string, string> = {
    '40_49': '40-49kg',
    '50_59': '50-59kg',
    '60_69': '60-69kg',
    '70_79': '70-79kg',
    '80_89': '80-89kg',
    '90_plus': '90kg以上',
};

const orientationLabels: Record<string, string> = {
    gay: 'ゲイ',
    bi: 'バイ',
    straight: 'ストレート',
    other: 'その他',
    no_answer: '回答しない',
};

const genderIdentityLabels: Record<string, string> = {
    cis_male: 'シス男性',
    trans_male: 'トランス男性',
    other: 'その他',
    no_answer: '回答しない',
};

function formatProfileValue(value: string | null | undefined, labels: Record<string, string>): string | null {
    if (!value) {
        return null;
    }

    return labels[value] ?? value;
}

function formatSharedProfileList(value: string[] | Record<string, string> | null | undefined): string | null {
    if (!value) {
        return null;
    }

    if (Array.isArray(value)) {
        const normalized = value.map((entry) => entry.trim()).filter(Boolean);

        return normalized.length > 0 ? normalized.join(' / ') : null;
    }

    const entries = Object.entries(value)
        .map(([key, entryValue]) => `${key}: ${entryValue}`)
        .filter(Boolean);

    return entries.length > 0 ? entries.join(' / ') : null;
}

function buildUserProfileItems(profile: BookingCounterpartyUserProfile | null | undefined) {
    if (!profile) {
        return [];
    }

    return [
        { label: '年代', value: formatProfileValue(profile.age_range, ageRangeLabels) },
        { label: '体型', value: formatProfileValue(profile.body_type, bodyTypeLabels) },
        { label: '身長', value: profile.height_cm != null ? `${profile.height_cm}cm` : null },
        { label: '体重帯', value: formatProfileValue(profile.weight_range, weightRangeLabels) },
    ].filter((item): item is { label: string; value: string } => Boolean(item.value));
}

function buildSharedProfileItems(profile: BookingCounterpartyUserProfile | null | undefined) {
    if (!profile || !profile.disclose_sensitive_profile_to_therapist) {
        return [];
    }

    return [
        { label: '希望条件', value: formatSharedProfileList(profile.preferences) },
        { label: 'NG事項', value: formatSharedProfileList(profile.touch_ng) },
        { label: '健康メモ', value: profile.health_notes },
        { label: '指向', value: formatProfileValue(profile.sexual_orientation, orientationLabels) },
        { label: '性自認', value: formatProfileValue(profile.gender_identity, genderIdentityLabels) },
    ].filter((item): item is { label: string; value: string } => Boolean(item.value));
}

type ResponseAction = 'accept' | 'reject' | 'adjustment-proposal';

export function TherapistRequestsPage() {
    const { publicId } = useParams<{ publicId: string }>();
    return <RequestDetail key={publicId} publicId={publicId} />;
}
function RequestDetail({ publicId }: { publicId?: string }) {
    const { token } = useAuth();
    const { showSuccess } = useToast();
    const location = useLocation();
    const list = buildRequestListPath(location.search);
    const navigate = useNavigate();
    const [selectedBooking, setSelectedBooking] = useState<BookingDetailRecord | null>(null);
    const [bufferBeforeMinutes, setBufferBeforeMinutes] = useState('60');
    const [bufferAfterMinutes, setBufferAfterMinutes] = useState('60');
    const [proposedStartAt, setProposedStartAt] = useState('');
    const [proposedEndAt, setProposedEndAt] = useState('');
    const [isAdjustmentFormOpen, setIsAdjustmentFormOpen] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const editor = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (isAdjustmentFormOpen) editor.current?.scrollIntoView({ block: 'start' });
    }, [isAdjustmentFormOpen]);
    const [busy, setBusy] = useState<ResponseAction | null>(null);
    const [reload, setReload] = useState(0);
    const seconds = useDeadline(selectedBooking?.request_expires_at);
    const expired = seconds !== null && seconds <= 0;
    usePageTitle('予約依頼の確認');
    useToastOnMessage(error, 'error');
    function resetForm(nextBooking: BookingDetailRecord) {
        const pendingAdjustment = nextBooking.pending_adjustment_proposal ?? null;
        const nextBufferBeforeMinutes =
            pendingAdjustment?.buffer_before_minutes ??
            nextBooking.buffer_before_minutes ??
            (nextBooking.request_type === 'scheduled' ? 60 : 0);
        const nextBufferAfterMinutes =
            pendingAdjustment?.buffer_after_minutes ??
            nextBooking.buffer_after_minutes ??
            (nextBooking.request_type === 'scheduled' ? 60 : 0);

        setBufferBeforeMinutes(String(nextBufferBeforeMinutes));
        setBufferAfterMinutes(String(nextBufferAfterMinutes));
        setProposedStartAt(
            formatJstDateTimeLocalValue(
                pendingAdjustment?.scheduled_start_at ??
                    nextBooking.scheduled_start_at ??
                    nextBooking.requested_start_at,
            ),
        );
        setProposedEndAt(
            formatJstDateTimeLocalValue(pendingAdjustment?.scheduled_end_at ?? nextBooking.scheduled_end_at),
        );
        setIsAdjustmentFormOpen(false);
    }
    useEffect(() => {
        let active = true;
        async function load() {
            setIsLoading(true);
            setError(null);
            setSelectedBooking(null);
            try {
                if (!token || !publicId) return;
                const requests = unwrapData(
                    await apiRequest<ApiEnvelope<TherapistBookingRequestRecord[]>>('/me/therapist/booking-requests', {
                        token,
                    }),
                );
                if (!active || !requests.some((item) => item.public_id === publicId)) return;
                const current = unwrapData(
                    await apiRequest<ApiEnvelope<BookingDetailRecord>>('/bookings/' + publicId, { token }),
                );
                if (!active || current.public_id !== publicId || current.status !== 'requested') return;
                setSelectedBooking(current);
                resetForm(current);
            } catch (e) {
                if (active) setError(e instanceof ApiError ? e.message : '依頼を取得できませんでした。');
            } finally {
                if (active) setIsLoading(false);
            }
        }
        void load();
        return () => {
            active = false;
        };
    }, [publicId, token, reload]);

    if (isLoading) return <LoadingScreen title="予約依頼を確認中" message="最新の依頼内容を読み込んでいます。" />;
    if (!selectedBooking)
        return (
            <BookingFlowLayout title="予約依頼" back={list} backLabel="依頼一覧へ">
                <section className={requestPanel}>
                    <h2 className="text-base font-bold">
                        {error ? '依頼を開けませんでした' : 'この依頼への返答は終了しました'}
                    </h2>
                    <p className={note}>
                        {error ?? '取り下げ、期限切れ、または返答済みの可能性があります。依頼一覧をご確認ください。'}
                    </p>
                    {error && (
                        <button className={secondaryButton + ' w-full'} onClick={() => setReload((n) => n + 1)}>
                            再読み込み
                        </button>
                    )}
                    <Link to={list} className={primaryButton + ' w-full'}>
                        依頼一覧へ
                    </Link>
                </section>
            </BookingFlowLayout>
        );

    const counterpartyUserProfile = selectedBooking?.counterparty?.user_profile ?? null;
    const basicUserProfileItems = buildUserProfileItems(counterpartyUserProfile);
    const sharedUserProfileItems = buildSharedProfileItems(counterpartyUserProfile);
    const selectedQuote = selectedBooking?.current_quote ?? null;
    const selectedDemandFeeAmount = selectedQuote?.amounts.demand_fee_amount ?? 0;
    const selectedDemandFeeContextItems = buildDemandFeeContextItems(selectedQuote);
    const selectedDemandFeeRules = getDemandFeeAppliedRules(selectedQuote);
    const booking = selectedBooking;
    const name = booking.counterparty?.display_name ?? '利用者';
    const proposal = booking.pending_adjustment_proposal;
    const scheduled = booking.request_type === 'scheduled';
    const time = scheduled
        ? requestTime(booking.scheduled_start_at ?? booking.requested_start_at, booking.scheduled_end_at)
        : '今すぐ';
    const editing = isAdjustmentFormOpen;
    const invalidBuffer =
        scheduled &&
        [bufferBeforeMinutes, bufferAfterMinutes].some((value) => !/^\d+$/.test(value) || Number(value) > 360);
    const start = parseJstDateTimeLocalInput(proposedStartAt);
    const end = parseJstDateTimeLocalInput(proposedEndAt);
    const minutes = start && end ? (end.getTime() - start.getTime()) / 60000 : 0;
    const unchanged =
        proposedStartAt ===
            formatJstDateTimeLocalValue(
                proposal?.scheduled_start_at ?? booking.scheduled_start_at ?? booking.requested_start_at,
            ) &&
        proposedEndAt === formatJstDateTimeLocalValue(proposal?.scheduled_end_at ?? booking.scheduled_end_at) &&
        (!proposal ||
            (Number(bufferBeforeMinutes) === proposal.buffer_before_minutes &&
                Number(bufferAfterMinutes) === proposal.buffer_after_minutes));
    const timeError = !editing
        ? null
        : !start || !end
          ? '開始と終了を入力してください。'
          : start.getTime() < Date.now()
            ? '開始は現在より後の日時を選んでください。'
            : minutes <= 0
              ? '終了は開始より後にしてください。'
              : start.getUTCMinutes() % 15 || end.getUTCMinutes() % 15
                ? '時刻は15分単位で設定してください。'
                : minutes > booking.duration_minutes + 60
                  ? '元の利用時間から延長できるのは60分までです。'
                  : unchanged
                    ? '変更したい日時を選んでください。'
                    : null;

    async function submit(action: ResponseAction) {
        const propose = action === 'adjustment-proposal';
        const decline = action === 'reject';
        if (
            !token ||
            busy ||
            expired ||
            (!decline && (invalidBuffer || timeError)) ||
            (action === 'accept' && proposal)
        )
            return;
        if (booking.request_expires_at && Date.parse(booking.request_expires_at) <= Date.now()) {
            setError('返答期限が過ぎました。依頼一覧で最新の状況をご確認ください。');
            return;
        }
        const confirmTime = propose && start && end ? requestTime(start.toISOString(), end.toISOString()) : time;
        const question = decline
            ? 'この依頼を辞退しますか？'
            : propose
              ? 'この時間で提案を送りますか？ 利用者が承諾すると予約が確定します。'
              : 'この依頼を承諾し、予約を確定しますか？';
        if (!window.confirm(name + ' さん　' + confirmTime + '\n' + question)) return;
        setBusy(action);
        setError(null);
        try {
            const buffers = {
                buffer_before_minutes: Number(bufferBeforeMinutes),
                buffer_after_minutes: Number(bufferAfterMinutes),
            };
            const payload = await apiRequest<ApiEnvelope<BookingDetailRecord>>(
                '/bookings/' + booking.public_id + '/' + action,
                {
                    method: 'POST',
                    token,
                    body: decline
                        ? undefined
                        : propose
                          ? { scheduled_start_at: proposedStartAt, scheduled_end_at: proposedEndAt, ...buffers }
                          : scheduled
                            ? buffers
                            : {},
                },
            );
            if (propose) {
                const next = unwrapData(payload);
                if (next.public_id !== booking.public_id || next.status !== 'requested') {
                    setReload((n) => n + 1);
                    return;
                }
                setReload((n) => n + 1);
                showSuccess('時間変更を提案しました。利用者の返答をお待ちください。');
                window.scrollTo(0, 0);
            } else {
                showSuccess(decline ? '予約依頼を辞退しました。' : '予約が確定しました。');
                navigate(decline ? list : '/therapist/bookings/' + booking.public_id, {
                    replace: true,
                    state: { bookingListSearch: location.search },
                });
            }
        } catch (e) {
            setError(e instanceof ApiError ? e.message : '送信できませんでした。最新の依頼内容をご確認ください。');
        } finally {
            setBusy(null);
        }
    }
    const editButton = (
        <button
            disabled={!!busy}
            className={secondaryButton + ' w-full'}
            onClick={() => {
                setIsAdjustmentFormOpen(true);
                setError(null);
            }}
        >
            {proposal ? '変更案を修正する' : '時間変更を提案する'}
        </button>
    );
    const actions = expired ? (
        <Link className={primaryButton + ' w-full'} to={list}>
            依頼一覧へ戻る
        </Link>
    ) : editing ? (
        <div className="flex gap-2">
            <button
                className={secondaryButton}
                disabled={!!busy}
                onClick={() => {
                    resetForm(booking);
                    setError(null);
                }}
            >
                編集をやめる
            </button>
            <button
                className={primaryButton + ' flex-1'}
                disabled={!!busy || invalidBuffer || !!timeError}
                onClick={() => submit('adjustment-proposal')}
            >
                {busy ? '送信中…' : '変更案を送る'}
            </button>
        </div>
    ) : (
        <div className="flex gap-2">
            <button className={danger + ' min-w-20'} disabled={!!busy} onClick={() => submit('reject')}>
                辞退
            </button>
            {proposal ? (
                <Link to={list} className={secondaryButton + ' flex-1'}>
                    依頼一覧へ戻る
                </Link>
            ) : (
                <button
                    className={primaryButton + ' flex-1'}
                    disabled={!!busy || invalidBuffer}
                    onClick={() => submit('accept')}
                >
                    {busy === 'accept' ? '承諾中…' : '承諾して予約を確定'}
                </button>
            )}
        </div>
    );
    return (
        <BookingFlowLayout
            title="予約依頼の確認"
            back={list}
            backLabel="依頼一覧へ"
            extra={
                <Link className="py-3 font-semibold text-[#21664e]" to={list}>
                    依頼一覧
                </Link>
            }
            actions={actions}
        >
            {error && (
                <p className={warning} role="alert">
                    {error}
                </p>
            )}
            <section className={requestPanel}>
                <div
                    className={
                        'flex flex-wrap items-center justify-between gap-1 rounded-xl px-3 py-2.5 text-[13px] font-semibold ' +
                        (expired
                            ? 'bg-red-50 text-red-800'
                            : proposal
                              ? 'bg-[#eaf5ef] text-[#174d39]'
                              : 'bg-[#fff5e3] text-[#794612]')
                    }
                >
                    <span className="flex items-center gap-1.5">
                        <BookingIcon name="clock" className="size-4" />
                        {expired
                            ? '返答期限を過ぎました'
                            : proposal
                              ? '利用者の返答待ち'
                              : formatRemainingLabel(seconds)}
                    </span>
                    {booking.request_expires_at && <span>期限 {requestTime(booking.request_expires_at)}</span>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold">{name} さん</h2>
                    <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold">
                        {requestTypeLabel(booking.request_type)}
                    </span>
                    {booking.message_thread?.blocked_by_me && <span className={note}>ブロック済み</span>}
                </div>
                <p className="font-medium">
                    {booking.therapist_menu?.name ?? 'メニュー未設定'}
                    {!proposal && ' · ' + booking.duration_minutes + '分'}
                </p>
                {proposal ? (
                    <ProposalComparison booking={booking} cast />
                ) : (
                    <p className="flex items-center gap-2 text-base font-bold">
                        <BookingIcon name="calendar" className="size-4 shrink-0 text-[#21664e]" />
                        {time}
                    </p>
                )}
                <div className="flex items-start gap-2">
                    <BookingIcon name="pin" className="mt-0.5 size-4 shrink-0 text-[#21664e]" />
                    <div>
                        <strong>{buildRequestMeetingPlace(booking.service_address)}</strong>
                        <p className={note}>詳しい住所と地図は予約確定後に表示されます。</p>
                    </div>
                </div>
                {!proposal && (
                    <div className="flex flex-wrap items-baseline justify-between gap-1 border-t border-slate-100 pt-3">
                        <span className="font-semibold">
                            受取予定
                            <strong className="ml-2 text-xl text-[#21664e]">
                                {formatCurrency(booking.therapist_net_amount)}
                            </strong>
                        </span>
                        <span className={note}>合計 {formatCurrency(booking.total_amount)}</span>
                    </div>
                )}
                {selectedQuote && (selectedDemandFeeAmount !== 0 || selectedDemandFeeRules.length > 0) && (
                    <details>
                        <summary className="cursor-pointer py-2 font-semibold text-[#21664e]">
                            需要加算　{formatCurrency(selectedDemandFeeAmount)}
                        </summary>
                        <div className="space-y-2">
                            {selectedDemandFeeContextItems.map((item) => (
                                <RequestRow key={item.label} label={item.label}>
                                    {item.value}
                                </RequestRow>
                            ))}
                            {selectedDemandFeeRules.map((rule, i) => (
                                <div key={i} className="rounded-lg bg-slate-50 p-3">
                                    <RequestRow label={formatDemandFeeRuleLabel(rule)}>
                                        {formatDemandFeeAdjustmentAmount(rule.applied_adjustment_amount)}
                                    </RequestRow>
                                    <p className={note}>{formatDemandFeeRuleCondition(rule)}</p>
                                </div>
                            ))}
                            {!selectedDemandFeeRules.length && (
                                <p className={note}>
                                    {selectedDemandFeeAmount
                                        ? '適用条件の詳細は保存されていません。'
                                        : '需要加算はありません。'}
                                </p>
                            )}
                        </div>
                    </details>
                )}
                {booking.message_thread?.can_view && (
                    <Link
                        className={secondaryButton + ' w-full'}
                        to={'/therapist/bookings/' + booking.public_id + '/messages'}
                    >
                        <BookingIcon name="message" className="size-4" />
                        予約の連絡
                    </Link>
                )}
            </section>
            {scheduled && !expired && (
                <section className={requestPanel}>
                    {(!proposal || editing) && (
                        <>
                            <h2 className="text-base font-bold">移動・準備時間</h2>
                            <p className={note}>予約の前後に確保する時間です。利用時間には含まれません。</p>
                            <div className="grid grid-cols-2 gap-3">
                                <label className="font-semibold">
                                    予約前（分）
                                    <input
                                        type="number"
                                        inputMode="numeric"
                                        min={0}
                                        max={360}
                                        className={fieldClass}
                                        value={bufferBeforeMinutes}
                                        onChange={(e) => setBufferBeforeMinutes(e.target.value)}
                                    />
                                </label>
                                <label className="font-semibold">
                                    予約後（分）
                                    <input
                                        type="number"
                                        inputMode="numeric"
                                        min={0}
                                        max={360}
                                        className={fieldClass}
                                        value={bufferAfterMinutes}
                                        onChange={(e) => setBufferAfterMinutes(e.target.value)}
                                    />
                                </label>
                            </div>
                            {invalidBuffer && <p className={warning}>前後それぞれ0〜360分の整数で入力してください。</p>}
                        </>
                    )}
                    {proposal && !editing && (
                        <>
                            <h2 className="font-bold">時間変更を提案中</h2>
                            <p className={note}>利用者が変更案を承諾すると予約が確定します。</p>
                            <RequestRow label="移動・準備時間">
                                前 {bufferBeforeMinutes}分 · 後 {bufferAfterMinutes}分
                            </RequestRow>
                        </>
                    )}
                    {editing ? (
                        <div ref={editor} className="scroll-mt-32 space-y-3 border-t border-slate-100 pt-3">
                            <h2 className="text-base font-bold">時間変更の提案</h2>
                            <p className={note}>
                                空き枠の中で15分単位で指定してください。料金は提案時間に合わせて再計算され、利用者の承諾で予約が確定します。
                            </p>
                            <label className="block min-w-0 font-semibold">
                                開始日時
                                <input
                                    className={fieldClass + ' appearance-none'}
                                    type="datetime-local"
                                    min={buildRoundedJstDateTimeLocalValue()}
                                    step={900}
                                    value={proposedStartAt}
                                    onChange={(e) => setProposedStartAt(e.target.value)}
                                />
                            </label>
                            <label className="block min-w-0 font-semibold">
                                終了日時
                                <input
                                    className={fieldClass + ' appearance-none'}
                                    type="datetime-local"
                                    min={proposedStartAt}
                                    step={900}
                                    value={proposedEndAt}
                                    onChange={(e) => setProposedEndAt(e.target.value)}
                                />
                            </label>
                            {timeError ? (
                                <p role="alert" className={warning}>
                                    {timeError}
                                </p>
                            ) : (
                                <RequestRow label="変更後の利用時間">{minutes}分</RequestRow>
                            )}
                        </div>
                    ) : (
                        editButton
                    )}
                </section>
            )}
            <section className={requestPanel}>
                <h2 className="text-base font-bold">利用者プロフィール</h2>
                <p className={note}>
                    {counterpartyUserProfile
                        ? '本人確認 ' +
                          (counterpartyUserProfile.identity_verified ? '済み' : '未完了') +
                          '　年齢確認 ' +
                          (counterpartyUserProfile.age_verified ? '済み' : '未完了')
                        : '共有されているプロフィールはありません。'}
                </p>
                {basicUserProfileItems.map((item) => (
                    <RequestRow key={item.label} label={item.label}>
                        {item.value}
                    </RequestRow>
                ))}
                {sharedUserProfileItems.length > 0 && (
                    <div className="space-y-3 border-t border-slate-100 pt-3">
                        <h3 className="font-semibold">利用者からの共有事項</h3>
                        {sharedUserProfileItems.map((item) => (
                            <div key={item.label}>
                                <p className={note}>{item.label}</p>
                                <p className="whitespace-pre-line">{item.value}</p>
                            </div>
                        ))}
                    </div>
                )}
            </section>
        </BookingFlowLayout>
    );
}
