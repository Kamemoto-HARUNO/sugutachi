import { Link, useSearchParams } from 'react-router-dom';
import { RejectionReason, VerificationDetails, VerificationForm } from '../components/account/IdentityVerification';
import { primaryButton, secondaryButton } from '../components/booking/AvailabilityWeek';
import { BookingIcon } from '../components/booking/BookingIcon';
import { ListLoadError } from '../components/discovery/DashboardListLayout';
import { useAuth } from '../hooks/useAuth';
import { useIdentityVerification } from '../hooks/useIdentityVerification';
import { usePageTitle } from '../hooks/usePageTitle';
import { BookingFlowLayout } from '../layouts/BookingFlowLayout';
import { getMyPageEntryPath } from '../lib/account';
import { accountVerificationPath, verificationTarget } from '../lib/userVerification';

const card = 'space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5';

export function AccountIdentityVerificationPage() {
    usePageTitle('本人確認・年齢確認');
    const { account, activeRole, hasRole } = useAuth();
    const [params] = useSearchParams();
    const { record, setRecord, ready, label, badge, message, pending, rejected, failed, loading, reload, outOfSync } =
        useIdentityVerification();
    const id = params.get('therapist_id');
    const target = id && account ? verificationTarget(account.public_id, id) : null;
    const canSubmit = (activeRole === 'user' || activeRole === 'therapist') && hasRole(activeRole);
    const needsSubmission = !record || rejected;
    const needsSupport = !!record && !ready && !pending && !rejected;
    const home = getMyPageEntryPath(account, activeRole);
    const next = target
        ? { to: target.path, label: 'タチキャスト詳細に戻る' }
        : activeRole === 'therapist'
          ? { to: '/therapist/onboarding', label: '公開準備を確認する' }
          : { to: '/therapists', label: 'タチキャストを探す' };

    return (
        <BookingFlowLayout
            title="本人確認・年齢確認"
            back={target?.path ?? '/profile'}
            backLabel={target ? 'タチキャスト詳細に戻る' : 'アカウント設定に戻る'}
        >
            {loading ? (
                <p role="status" className="py-10 text-center text-slate-600">
                    審査状況を確認しています…
                </p>
            ) : failed ? (
                <ListLoadError retry={reload} />
            ) : (
                <>
                    <section className={card}>
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="grid size-10 place-items-center rounded-full bg-[#eaf5ef] text-[#21664e]">
                                <BookingIcon name={pending ? 'clock' : 'shield'} className="size-6" />
                            </span>
                            <h2 className="grow text-base font-bold">本人確認の状況</h2>
                            <span role="status" className={'rounded-full px-2.5 py-1 text-xs font-bold ' + badge}>
                                {label}
                            </span>
                        </div>
                        {rejected && record && <RejectionReason code={record.rejection_reason_code} />}
                        <p className="leading-6 text-slate-700">
                            {ready
                                ? '本人確認・年齢確認が完了しました。'
                                : !canSubmit && needsSubmission
                                  ? '利用者またはタチキャストのモードで本人確認を進めてください。'
                                  : !record
                                    ? '18歳以上であることを確認します。本人確認書類と顔写真をご用意ください。'
                                    : pending
                                      ? '提出を受け付けました。運営が審査しています。'
                                      : message}
                        </p>
                        <p className="border-t border-slate-100 pt-3 text-[13px] leading-5 text-slate-600">
                            確認結果は利用者・タチキャストで共通です。
                        </p>
                        {pending && (
                            <button className={secondaryButton + ' w-full'} onClick={reload}>
                                <BookingIcon name="refresh" className="size-4" />
                                審査状況を更新
                            </button>
                        )}
                        {!canSubmit ? (
                            <Link
                                to={'/role-select?return_to=' + encodeURIComponent(accountVerificationPath(id))}
                                className={secondaryButton + ' w-full'}
                            >
                                モードを選択・追加する
                            </Link>
                        ) : needsSupport ? (
                            <Link to="/contact" className={secondaryButton + ' w-full'}>
                                運営に問い合わせる
                            </Link>
                        ) : ready || (pending && (target || activeRole === 'therapist')) ? (
                            <Link
                                to={next.to}
                                reloadDocument={outOfSync}
                                className={(ready ? primaryButton : secondaryButton) + ' w-full'}
                            >
                                {next.label}
                                <BookingIcon name="arrow" className="size-4" />
                            </Link>
                        ) : null}
                    </section>
                    {canSubmit && needsSubmission && (
                        <VerificationForm key={record?.id} previous={record} onSubmitted={setRecord} />
                    )}
                    {record && <VerificationDetails record={record} />}
                    <nav
                        aria-label="本人確認の関連リンク"
                        className="flex flex-wrap justify-center gap-x-6 text-[13px] font-semibold text-slate-600"
                    >
                        <Link className="flex min-h-11 items-center hover:underline" to="/profile">
                            アカウント設定
                        </Link>
                        {activeRole && (
                            <Link
                                className="flex min-h-11 items-center hover:underline"
                                to={home}
                                reloadDocument={outOfSync}
                            >
                                {activeRole === 'admin' ? '管理画面' : 'マイページ'}
                            </Link>
                        )}
                        {canSubmit && !needsSupport && (
                            <Link className="flex min-h-11 items-center hover:underline" to="/contact">
                                お問い合わせ
                            </Link>
                        )}
                    </nav>
                </>
            )}
        </BookingFlowLayout>
    );
}
