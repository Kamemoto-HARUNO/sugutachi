import { useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LoadingScreen } from '../components/LoadingScreen';
import { RejectionReason, VerificationDetails, VerificationForm } from '../components/account/IdentityVerification';
import { BookingIcon } from '../components/booking/BookingIcon';
import { primaryButton, secondaryButton } from '../components/booking/AvailabilityWeek';
import { useAuth } from '../hooks/useAuth';
import { useIdentityVerification } from '../hooks/useIdentityVerification';
import { usePageTitle } from '../hooks/usePageTitle';
import { BookingFlowLayout } from '../layouts/BookingFlowLayout';
import { verificationTarget } from '../lib/userVerification';

const panel = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5';

export function IdentityVerificationPage({ role }: { role: 'user' | 'therapist' }) {
    const isCast = role === 'therapist';
    const { account } = useAuth();
    const [params] = useSearchParams();
    const {
        record,
        setRecord,
        loading,
        failed,
        reload,
        ready: approved,
        pending,
        rejected,
        outOfSync,
        message,
    } = useIdentityVerification();
    const id = params.get('therapist_id');
    const accountId = account?.public_id;
    const target = useMemo(
        () => (!isCast && accountId ? verificationTarget(accountId, id) : null),
        [isCast, accountId, id],
    );
    const backToSetup = isCast && params.get('from') !== 'profile';
    const back = backToSetup ? '/therapist/onboarding' : id && target ? target.path : `/${role}/profile`;
    const backLabel = backToSetup ? '公開準備へ戻る' : id && target ? 'キャストに戻る' : 'プロフィールへ戻る';
    usePageTitle('本人確認・年齢確認');

    useEffect(() => {
        target?.remember();
    }, [target]);

    const initialTitle = isCast ? '公開前の本人確認' : '予約前の本人確認';
    if (loading) return <LoadingScreen title="本人確認" message="審査状況を確認しています。" />;
    return (
        <BookingFlowLayout title="本人確認・年齢確認" back={back} backLabel={backLabel}>
            {failed ? (
                <section className={panel}>
                    <p role="alert">審査状況を取得できませんでした。</p>
                    <button className={secondaryButton + ' mt-3 w-full'} onClick={reload}>
                        再読み込み
                    </button>
                </section>
            ) : (
                <>
                    <section className={panel + ' space-y-2'}>
                        <h2 className="flex items-center gap-2 text-base font-bold">
                            <BookingIcon
                                name={pending ? 'clock' : 'shield'}
                                className={rejected ? 'size-6 text-amber-700' : 'size-6 text-[#21664e]'}
                            />
                            {approved
                                ? '本人確認が完了しました'
                                : pending
                                  ? '審査中です'
                                  : rejected
                                    ? '再提出が必要です'
                                    : record
                                      ? '審査状況の確認'
                                      : initialTitle}
                        </h2>
                        {rejected && record && <RejectionReason code={record.rejection_reason_code} />}
                        <p className="leading-6 text-slate-700">
                            {isCast && !record
                                ? 'プロフィールの公開には18歳以上の確認が必要です。本人確認書類と顔写真をご用意ください。'
                                : isCast && approved
                                  ? '公開名とメニューの設定状況を確認しましょう。'
                                  : message}
                        </p>
                        {isCast && (pending || approved) && (
                            <Link
                                className={primaryButton + ' mt-2 w-full'}
                                to="/therapist/onboarding"
                                reloadDocument={outOfSync}
                            >
                                {pending ? '審査中に公開準備を進める' : '公開準備を確認する'}
                                <BookingIcon name="arrow" className="size-4" />
                            </Link>
                        )}
                        {!isCast && approved && (
                            <Link
                                className={primaryButton + ' mt-2 w-full'}
                                to={target?.path ?? '/user/therapists'}
                                reloadDocument={outOfSync}
                                onClick={target?.clear}
                            >
                                {target ? '見ていたキャストの受付状況を見る' : 'タチキャストを探す'}
                                <BookingIcon name="arrow" className="size-4" />
                            </Link>
                        )}
                        {pending && (
                            <button className={secondaryButton + ' w-full'} onClick={reload}>
                                <BookingIcon name="refresh" className="size-4" />
                                審査状況を更新
                            </button>
                        )}
                        {record && !approved && !pending && !rejected && (
                            <Link className={secondaryButton} to={`/${role}/messages?tab=support`}>
                                運営に問い合わせる
                            </Link>
                        )}
                    </section>
                    {(!record || rejected) && (
                        <VerificationForm key={record?.id} previous={record} onSubmitted={setRecord} />
                    )}
                    {record && <VerificationDetails record={record} />}
                    <div className="flex flex-wrap justify-center gap-x-6 font-semibold text-slate-600">
                        <Link className="py-3" to={`/${role}/profile`}>
                            プロフィールへ
                        </Link>
                        <Link className="py-3" to={isCast ? '/therapist/menus' : '/user/bookings'}>
                            {isCast ? 'メニュー設定へ' : '予約一覧へ'}
                        </Link>
                    </div>
                </>
            )}
        </BookingFlowLayout>
    );
}
