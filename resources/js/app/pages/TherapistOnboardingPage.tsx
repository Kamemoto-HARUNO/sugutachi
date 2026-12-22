import { useEffect, useState, type ComponentProps } from 'react';
import { Link } from 'react-router-dom';
import { panelClass, primaryButton, secondaryButton } from '../components/booking/AvailabilityWeek';
import { BookingIcon } from '../components/booking/BookingIcon';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { BookingFlowLayout } from '../layouts/BookingFlowLayout';
import { apiRequest } from '../lib/api';
import {
    formatIdentityVerificationStatus,
    formatRejectionReason,
    formatStripeRequirementField,
    formatStripeStatus,
} from '../lib/therapist';
import type {
    ApiEnvelope,
    MeProfileRecord,
    StripeConnectedAccountStatus,
    TherapistAvailabilitySlotRecord,
    TherapistBookingSettingRecord,
    TherapistPricingRuleRecord,
    TherapistReviewRequirement,
    TherapistReviewStatus,
} from '../lib/types';

const card = panelClass + ' p-4 shadow-sm sm:p-5';
const settings = '/therapist/dashboard#settings-overview';
const identity = '/therapist/identity-verification';

// Load independently so a slow payout or calendar request can't block the publication checklist.
function useStatus<T>(path: string, revision: number) {
    const { token } = useAuth();
    const [data, setData] = useState<T | null>();
    useEffect(() => {
        if (!token) return;
        const controller = new AbortController();
        const { signal } = controller;
        setData(undefined);
        void apiRequest<ApiEnvelope<T>>(path, { token, signal })
            .then((result) => {
                if (!signal.aborted) setData(result.data ?? null);
            })
            .catch(() => {
                if (!signal.aborted) setData(null);
            });
        return () => controller.abort();
    }, [token, path, revision]);
    return data;
}

function stepFor(requirement: TherapistReviewRequirement, review: TherapistReviewStatus) {
    const done = requirement.is_satisfied;
    const status = review.latest_identity_verification_status;
    switch (requirement.key) {
        case 'identity_verification':
            return {
                to: identity,
                title: '本人確認・年齢確認',
                detail: done
                    ? '承認済み'
                    : status === 'pending'
                      ? '審査中です。再提出は不要です'
                      : status === 'rejected'
                        ? '差し戻し理由を確認して再提出してください'
                        : status
                          ? formatIdentityVerificationStatus(status)
                          : '本人確認書類と顔写真を提出',
                action:
                    status === 'rejected' ? '本人確認を再提出する' : status ? '審査状況を確認する' : '本人確認を始める',
            };
        case 'public_name':
            return {
                to: '/therapist/profile?from=onboarding',
                title: '公開名',
                detail: done ? review.profile.public_name : 'プロフィールに表示する名前を入力',
                action: '公開名を入力する',
            };
        case 'active_menu':
            return {
                to: '/therapist/menus?from=onboarding',
                title: 'メニュー',
                detail: done ? '有効なメニュー ' + review.active_menu_count + '件' : '1件以上のメニューを有効にする',
                action: 'メニューを設定する',
            };
        default:
            return {
                to: settings,
                title: requirement.label,
                detail: done ? '設定済み' : '設定を確認してください',
                action: '設定を確認する',
            };
    }
}

function PublicationChecklist({ review }: { review: TherapistReviewStatus }) {
    const { profile, requirements, latest_identity_verification_status: status } = review;
    const priority = ['identity_verification', 'public_name', 'active_menu'];
    const steps = [...requirements].sort((a, b) => priority.indexOf(a.key) - priority.indexOf(b.key));
    const completed = steps.filter((item) => item.is_satisfied).length;
    const remaining = steps.length - completed;
    const pending = status === 'pending';
    const suspended = profile.profile_status === 'suspended';
    const published = profile.profile_status === 'approved' && profile.is_listed;
    const next = steps.find((item) => !item.is_satisfied && !(item.key === 'identity_verification' && pending));
    const action = next && stepFor(next, review);
    let title = '公開条件をすべて満たしました';
    let description = published
        ? 'プロフィールは公開中です。マイページで受付状況を確認できます。'
        : 'プロフィールは現在非公開です。公開・受付設定をご確認ください。';
    let link = { to: settings, action: '公開・受付設定を確認する' };
    if (suspended) {
        title = 'プロフィールの公開停止中';
        description = profile.rejected_reason_code
            ? formatRejectionReason(profile.rejected_reason_code)
            : '公開については運営にお問い合わせください。';
        link = { to: '/therapist/messages?tab=support', action: '運営に問い合わせる' };
    } else if (action) {
        title = '公開準備はあと' + remaining + '項目';
        description = pending
            ? '本人確認の審査中も、ほかの項目を設定できます。'
            : profile.is_listed
              ? 'すべての条件を満たすとプロフィールが公開されます。'
              : '準備が整ったら、公開・受付設定で公開をオンにしてください。';
        link = action;
    } else if (remaining && pending) {
        title = '本人確認を審査中です';
        description = profile.is_listed
            ? '承認されるとプロフィールが公開されます。'
            : '承認後、公開・受付設定で公開をオンにできます。';
        link = { to: identity, action: '審査状況を確認する' };
    }
    return (
        <section className={card}>
            <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold">{title}</h2>
                <span className="shrink-0 text-sm font-bold text-[#21664e] tabular-nums">
                    {completed} / {steps.length}
                </span>
            </div>
            <div
                role="progressbar"
                aria-label="プロフィールの公開条件"
                aria-valuenow={completed}
                aria-valuemin={0}
                aria-valuemax={steps.length}
                className="mt-3 flex gap-1.5"
            >
                {steps.map((step, index) => (
                    <span
                        key={step.key}
                        className={'h-2 flex-1 rounded-full ' + (index < completed ? 'bg-[#28815f]' : 'bg-slate-200')}
                    />
                ))}
            </div>
            <p className="mt-3 text-[13px] leading-5 text-slate-600">{description}</p>
            <ul className="mt-1 divide-y divide-slate-100">
                {steps.map((step) => {
                    const { title, detail, to } = stepFor(step, review);
                    const waiting = step.key === 'identity_verification' && pending;
                    const rejected = step.key === 'identity_verification' && status === 'rejected';
                    return (
                        <li key={step.key}>
                            <Link to={to} className="flex min-h-16 items-center gap-3 py-3 hover:bg-slate-50">
                                {step.is_satisfied ? (
                                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[#21664e] text-white">
                                        <BookingIcon name="check" className="size-4" />
                                        <span className="sr-only">完了</span>
                                    </span>
                                ) : waiting ? (
                                    <BookingIcon name="clock" className="size-6 text-amber-700" />
                                ) : (
                                    <span className="size-6 shrink-0 rounded-full border-2 border-slate-300">
                                        <span className="sr-only">未完了</span>
                                    </span>
                                )}
                                <span className="min-w-0 flex-1">
                                    <span className="block font-bold">{title}</span>
                                    <span
                                        className={
                                            'mt-0.5 block text-[13px] leading-5 ' +
                                            (rejected ? 'text-rose-700' : waiting ? 'text-amber-800' : 'text-slate-600')
                                        }
                                    >
                                        {detail}
                                    </span>
                                </span>
                                <BookingIcon name="arrow" className="size-4 text-slate-500" />
                            </Link>
                        </li>
                    );
                })}
            </ul>
            <Link to={link.to} className={primaryButton + ' mt-2 w-full'}>
                {link.action}
                <BookingIcon name="arrow" className="size-4" />
            </Link>
        </section>
    );
}

function Setting({
    to,
    icon,
    title,
    detail,
}: {
    to: string;
    icon: ComponentProps<typeof BookingIcon>['name'];
    title: string;
    detail: string | null | undefined;
}) {
    return (
        <li>
            <Link to={to} className="flex min-h-16 items-center gap-3 py-3 hover:bg-slate-50">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#edf6f1] text-[#21664e]">
                    <BookingIcon name={icon} />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block font-bold">{title}</span>
                    <span className="mt-0.5 block text-[13px] leading-5 text-slate-600">
                        {detail === undefined ? '読み込み中…' : (detail ?? '状況を取得できませんでした')}
                    </span>
                </span>
                <BookingIcon name="arrow" className="size-4 text-slate-500" />
            </Link>
        </li>
    );
}

function photoSummary(me: MeProfileRecord) {
    const photos = (me.photos ?? []).filter((photo) => photo.usage_type === 'therapist_profile');
    if (!photos.length) return '写真を追加する';
    const active = photos.filter((photo) => photo.status === 'approved' || photo.status === 'pending');
    const visible = active.filter((photo) => photo.visibility === 'public').length;
    const pending = active.filter((photo) => photo.status === 'pending').length;
    const rejected = photos.filter((photo) => photo.status === 'rejected').length;
    const counts = ['公開写真 ' + visible + '枚', '非公開写真 ' + (active.length - visible) + '枚'];
    if (pending) counts.push('うち確認中 ' + pending + '枚');
    if (rejected) counts.push('差し戻し ' + rejected + '枚');
    return counts.join('・');
}

function payoutSummary(payout: StripeConnectedAccountStatus) {
    if (payout.is_payout_ready) return '受取設定済み';
    if (!payout.has_account) return '振込先の口座を登録する';
    const due = [...new Set(payout.requirements_currently_due.map(formatStripeRequirementField))];
    return due.length ? '要確認　' + due.slice(0, 4).join('・') : formatStripeStatus(payout.status);
}

function scheduleSummary(setting: TherapistBookingSettingRecord, slots: TherapistAvailabilitySlotRecord[]) {
    const minutes = setting.booking_request_lead_time_minutes;
    const cutoff = minutes % 60 === 0 ? minutes / 60 + '時間' : minutes + '分';
    const published = slots.filter((slot) => slot.status === 'published').length;
    if (!setting.has_scheduled_base_location) return '出動拠点を設定する';
    if (!setting.can_publish_scheduled_bookings) return '受付条件を確認する';
    return '公開枠 ' + published + '件・受付締切は' + cutoff + '前';
}

function ActivitySettings({ revision }: { revision: number }) {
    const me = useStatus<MeProfileRecord>('/me/profile', revision);
    const payout = useStatus<StripeConnectedAccountStatus>('/me/stripe-connect', revision);
    const setting = useStatus<TherapistBookingSettingRecord>('/me/therapist/scheduled-booking-settings', revision);
    const slots = useStatus<TherapistAvailabilitySlotRecord[]>(
        '/me/therapist/availability-slots?status=published',
        revision,
    );
    const rules = useStatus<TherapistPricingRuleRecord[]>('/me/therapist/pricing-rules?is_active=1', revision);
    const schedule =
        setting && slots ? scheduleSummary(setting, slots) : setting === null || slots === null ? null : undefined;
    return (
        <section className={card + ' pb-1 sm:pb-2'}>
            <h2 className="text-base font-bold">活動に向けた設定</h2>
            <p className="mt-1 text-[13px] leading-5 text-slate-600">プロフィールの公開後も設定できます。</p>
            <ul className="mt-2 divide-y divide-slate-100">
                <Setting
                    title="プロフィール写真"
                    icon="person"
                    to="/therapist/profile?from=onboarding#profile-photos"
                    detail={me && photoSummary(me)}
                />
                <Setting
                    title="売上の受取設定"
                    icon="money"
                    to="/therapist/stripe-connect?from=onboarding"
                    detail={payout && payoutSummary(payout)}
                />
                <Setting title="予定予約の空き枠" icon="calendar" to="/therapist/availability" detail={schedule} />
                <Setting
                    title="料金ルール"
                    icon="menu"
                    to="/therapist/pricing"
                    detail={
                        rules && (rules.length ? '有効なルール ' + rules.length + '件' : 'メニューの基本料金を適用')
                    }
                />
            </ul>
        </section>
    );
}

export function TherapistOnboardingPage() {
    usePageTitle('公開準備状況');
    const [revision, setRevision] = useState(0);
    const review = useStatus<TherapistReviewStatus>('/me/therapist-profile/review-status', revision);
    const refresh = () => setRevision((value) => value + 1);
    return (
        <BookingFlowLayout
            title="公開準備状況"
            back="/therapist/dashboard"
            backLabel="マイページへ"
            extra={
                <button
                    type="button"
                    onClick={refresh}
                    disabled={review === undefined}
                    className="flex min-h-11 items-center gap-1 text-[13px] font-bold text-[#21664e] disabled:opacity-60"
                >
                    <BookingIcon name="refresh" className="size-4" />
                    更新
                </button>
            }
        >
            {review === undefined ? (
                <p role="status" className="p-4 text-slate-600">
                    公開準備状況を読み込み中…
                </p>
            ) : review?.requirements.length ? (
                <PublicationChecklist review={review} />
            ) : (
                <div className={card}>
                    <p role="alert">公開条件を取得できませんでした。</p>
                    <button type="button" className={secondaryButton + ' mt-3 w-full'} onClick={refresh}>
                        再読み込み
                    </button>
                </div>
            )}
            <ActivitySettings revision={revision} />
        </BookingFlowLayout>
    );
}
