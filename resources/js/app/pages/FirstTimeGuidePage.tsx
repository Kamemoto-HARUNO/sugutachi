import { useLayoutEffect } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { actionButton, card } from '../components/booking/BookingAction';
import { BookingIcon } from '../components/booking/BookingIcon';
import { BrandMark } from '../components/brand/BrandMark';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { useSupportInfo } from '../hooks/useSupportInfo';
import { formatRoleLabel, getMyPageEntryPath } from '../lib/account';
import { publicNavItems } from '../lib/navigation';
import { modes, registrationAge } from '../lib/registrationModes';
import { userVerificationPath, verificationState } from '../lib/userVerification';

type GuideRole = (typeof modes)[number]['role'];

const sectionCard = card + ' @max-[18rem]:p-[14px]';
const sectionTitle = 'text-lg font-bold @max-[18rem]:text-base @max-[18rem]:text-balance';
const guideRow = 'flex gap-3 @max-[18rem]:grid @max-[18rem]:grid-cols-[auto_1fr] @max-[18rem]:gap-[10px]';
const rowBody = 'leading-6 text-slate-600 @max-[18rem]:col-span-2 @max-[18rem]:mt-0';

const guides = {
    user: {
        selected: 'border-[#815721] bg-[#fcf4e6] text-[#754c1b] ring-1 ring-[#815721]',
        button: 'bg-[#815721] hover:bg-[#684519]',
        badge: 'bg-[#fcf4e6] text-[#754c1b]',
        title: '予約の流れ',
        steps: [
            ['タチキャストを探す', '登録前でも、写真やメニュー、料金、レビューを見比べられます。'],
            [
                '会員登録と本人確認をする',
                '本人確認書類と顔写真を提出します。本人確認と年齢確認が完了すると予約できます。',
            ],
            ['予約をリクエストする', '場所、日時、メニューを選び、総額とキャンセル規定を確認して送信します。'],
            [
                '承諾されたら予約確定',
                '当日は予約詳細で到着や施術の進み具合を確認できます。終了後はレビューを投稿できます。',
            ],
        ],
        options: [
            ['clock', '今すぐ依頼', '現在受付中のタチキャストに依頼します。'],
            ['calendar', '日時を指定', '公開中の空き枠から希望の時間を選びます。'],
            ['pin', '出張リクエスト', '希望のエリアを伝える機能です。送信しても予約は確定しません。'],
        ],
    },
    therapist: {
        selected: 'border-[#21664e] bg-[#eaf6ef] text-[#19553f] ring-1 ring-[#21664e]',
        button: 'bg-[#21664e] hover:bg-[#194e3c]',
        badge: 'bg-[#eaf6ef] text-[#19553f]',
        title: '予約を受けるまでの流れ',
        steps: [
            [
                'タチキャストとして登録する',
                '利用者として登録済みの方は、同じアカウントにタチキャストモードを追加できます。',
            ],
            ['本人確認と年齢確認を済ませる', '本人確認書類と顔写真を提出します。審査中も公開の準備を進められます。'],
            [
                '公開名とメニューを設定する',
                '公開名を入力し、メニューを1件以上有効にします。本人確認の承認後、公開設定がオンならプロフィールが公開されます。',
            ],
            [
                '予約を受け付ける',
                <>
                    <span className="block">
                        マイページで「<strong>今すぐ受付</strong>」をオンにし、現在地の取得を許可します。
                    </span>
                    <span className="my-2 block">
                        <strong>予定予約</strong>は、「空き枠」で拠点を設定し、対応できる日時の枠を公開します。
                    </span>
                    届いた依頼を確認し、承諾すると予約が確定します。
                </>,
            ],
        ],
        options: [
            ['person', 'プロフィール写真', '雰囲気が伝わる写真を選んで公開できます。'],
            ['calendar', '空き枠と料金', '予定予約の空き枠や、時間帯に応じた料金ルールを設定できます。'],
            ['bank', '受取口座', '売上の受け取りには口座登録が必要です。'],
        ],
    },
} as const;

function useGuideAction(role: GuideRole) {
    const { account, activeRole, hasRole } = useAuth();
    const name = formatRoleLabel(role);
    const cast = role === 'therapist';
    const start = cast ? '/therapist/onboarding' : '/user/therapists';
    if (!account) {
        return {
            label: name + 'として無料登録',
            to: cast ? '/register?return_to=' + encodeURIComponent(start) : '/register',
        };
    }
    const verification = verificationState(account.latest_identity_verification);
    const verify = !cast && !verification.ready;
    const destination = verify ? userVerificationPath() : start;
    if (activeRole !== role) {
        const adding = !hasRole(role);
        const query = new URLSearchParams({ return_to: destination });
        if (adding) query.set('add_role', role);
        return {
            label: name + (adding ? 'モードを追加' : 'モードを選択'),
            to: '/role-select?' + query.toString(),
        };
    }
    if (cast) return { label: '公開準備状況を見る', to: start };
    if (verify) {
        const status = account.latest_identity_verification?.status;
        if (status === 'rejected') return { label: '本人確認の差し戻し理由を見る', to: destination };
        return { label: status ? '本人確認の審査状況を見る' : verification.action, to: destination };
    }
    return { label: 'タチキャストを探す', to: '/therapists' };
}

function RetryNotice({ subject, retry }: { subject: string; retry: () => void }) {
    return (
        <div role="status" className="mt-3 rounded-xl bg-slate-50 px-3 pt-3 text-slate-700">
            {subject}を取得できませんでした。
            <button type="button" onClick={retry} className="flex min-h-11 items-center gap-2 font-bold underline">
                <BookingIcon name="refresh" className="size-4" />
                <span>
                    <span className="sr-only">{subject}を</span>再読み込み
                </span>
            </button>
        </div>
    );
}

export function FirstTimeGuidePage() {
    usePageTitle('はじめての方へ');
    const { account, activeRole } = useAuth();
    const [params, setParams] = useSearchParams();
    const { hash } = useLocation();
    // On a fresh load the browser can look for the fragment before the session is ready.
    useLayoutEffect(() => {
        if (!['#pricing', '#safety', '#flow', '#can-do'].includes(hash)) return;
        const frame = requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView());
        return () => cancelAnimationFrame(frame);
    }, [hash]);
    const requested = params.get('role');
    const role =
        requested === 'user' || requested === 'therapist'
            ? requested
            : activeRole === 'therapist'
              ? 'therapist'
              : 'user';
    const guide = guides[role];
    const cast = role === 'therapist';
    const { label, to } = useGuideAction(role);
    const { data, failed, retry } = useSupportInfo('/service-meta');
    const minimumAge = data?.booking?.minimum_age;
    const validAge = minimumAge != null && Number.isInteger(minimumAge) && minimumAge >= registrationAge;
    const age = validAge ? minimumAge : registrationAge;
    const ageFailed = failed || (data && !validAge);
    const pricingTitle = cast ? '売上と出金' : '料金と支払い';
    const amount = cast ? data?.fees?.platform_fee_rate : data?.fees?.matching_fee_amount;
    const validFee =
        amount != null && Number.isFinite(amount) && amount >= 0 && (cast ? amount <= 1 : Number.isInteger(amount));
    const feeFailed = failed || (data && !validFee);
    const feeText = !validFee
        ? '確認中…'
        : cast
          ? amount.toLocaleString('ja-JP', { style: 'percent', maximumFractionDigits: 2 })
          : amount.toLocaleString('ja-JP') + '円';
    const action = (
        <Link to={to} className={actionButton + ' gap-1.5 py-2 text-center text-white ' + guide.button}>
            {label}
            <BookingIcon name="arrow" className="size-4" />
        </Link>
    );

    return (
        <div className="@container min-h-[calc(100dvh-var(--mode-bar-height,0px))] bg-[#f5f6f7] text-sm text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="border-b border-slate-200 bg-white">
                <div className="mx-auto flex min-h-[60px] max-w-5xl flex-wrap items-center justify-between gap-[8px] px-[16px] @max-[18rem]:px-[12px] sm:min-h-17 sm:px-8">
                    <BrandMark compact />
                    <Link
                        to={
                            account
                                ? getMyPageEntryPath(account, activeRole)
                                : '/login?return_to=' + encodeURIComponent('/first-time?role=' + role)
                        }
                        className="flex min-h-11 items-center gap-1 font-bold whitespace-nowrap text-slate-700 hover:underline"
                    >
                        <BookingIcon name="person" className="size-5 @max-[18rem]:hidden" />
                        {account ? (activeRole === 'admin' ? '管理画面' : 'マイページ') : 'ログイン'}
                    </Link>
                </div>
            </header>
            <main className="mx-auto max-w-2xl space-y-4 px-[12px] pt-5 sm:px-6 sm:pt-8">
                <div className="px-1 text-center mb-1">
                    <h1 className="text-[24px] font-bold tracking-tight @max-[18rem]:text-base sm:text-[28px]">
                        はじめての方へ
                    </h1>
                    <p className="mt-2 text-balance leading-6 text-slate-600">
                        すぐタチは、リラクゼーションやボディケアを受けたい方とタチキャストをつなぐ予約サービスです。
                    </p>
                    <nav
                        aria-label="ご利用前の確認"
                        className="mt-1 flex flex-wrap items-center justify-center gap-x-5 text-xs font-bold text-slate-700 sm:text-sm"
                    >
                        <a href="#safety" className="inline-flex min-h-11 items-center gap-1 hover:underline">
                            <BookingIcon name="shield" className="size-4" />
                            {age}歳以上・本人確認あり
                        </a>
                        <a href="#pricing" className="inline-flex min-h-11 items-center gap-1 hover:underline">
                            <BookingIcon name="money" className="size-4" />
                            {pricingTitle}
                        </a>
                    </nav>
                </div>
                <div
                    role="group"
                    aria-label="読みたいガイドを選択"
                    className="grid grid-cols-2 gap-3 px-px @max-[18rem]:grid-cols-1"
                >
                    {modes.map((mode) => {
                        const selected = role === mode.role;
                        return (
                            <button
                                key={mode.role}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => {
                                    const next = new URLSearchParams(params);
                                    next.set('role', mode.role);
                                    setParams(next, { replace: true });
                                }}
                                className={
                                    'relative overflow-hidden rounded-2xl border pb-3 text-center focus-visible:outline-2 focus-visible:outline-offset-4 ' +
                                    (selected ? guide.selected : 'border-slate-300 bg-white hover:border-slate-500')
                                }
                            >
                                <img
                                    src={mode.image}
                                    alt=""
                                    width={640}
                                    height={640}
                                    className="mx-auto block aspect-[3/2] max-h-[144px] w-full max-w-[216px] object-cover object-top mix-blend-multiply"
                                />
                                <span
                                    className={
                                        'absolute right-2.5 top-2.5 grid size-5 place-items-center rounded-full ring-2 ring-white ' +
                                        (selected ? guide.button + ' text-white' : 'border border-slate-300 bg-white')
                                    }
                                >
                                    {selected && <BookingIcon name="check" className="size-3.5 stroke-[3]" />}
                                </span>
                                <span className="mt-2 block text-base font-bold">{formatRoleLabel(mode.role)}</span>
                                <span className="mt-0.5 block text-xs">{mode.description}</span>
                            </button>
                        );
                    })}
                </div>
                <div className="text-center" aria-live="polite">
                    {action}
                    {!cast && to !== '/therapists' && (
                        <Link
                            to="/therapists"
                            className="inline-flex min-h-11 items-center gap-1 font-semibold text-slate-700 hover:underline"
                        >
                            <BookingIcon name="search" className="size-4" />
                            {account ? 'タチキャストを探す' : '登録せずにタチキャストを見る'}
                        </Link>
                    )}
                </div>
                <section id="flow" className={sectionCard}>
                    <h2 className={sectionTitle}>{guide.title}</h2>
                    <ol className="mt-4">
                        {guide.steps.map(([title, body], index) => (
                            <li key={title} className={guideRow + ' relative pb-5 last:pb-0'}>
                                {index < guide.steps.length - 1 && (
                                    <span
                                        aria-hidden="true"
                                        className="absolute bottom-0 left-[15px] top-[32px] border-l border-slate-200 @max-[18rem]:hidden"
                                    />
                                )}
                                <span
                                    aria-hidden="true"
                                    className={
                                        'grid size-[32px] shrink-0 place-items-center rounded-full font-bold @max-[18rem]:size-7 ' +
                                        guide.badge
                                    }
                                >
                                    {index + 1}
                                </span>
                                <div className="pt-1 @max-[18rem]:contents">
                                    <h3 className="font-bold leading-6 @max-[18rem]:text-balance sm:text-base">
                                        {title}
                                    </h3>
                                    <p className={rowBody + ' mt-1'}>{body}</p>
                                </div>
                            </li>
                        ))}
                    </ol>
                </section>
                <section id="can-do" className={sectionCard}>
                    <h2 className={sectionTitle}>{cast ? '公開後でも設定できること' : '予約方法と出張リクエスト'}</h2>
                    <ul className="mt-1 divide-y divide-slate-100">
                        {guide.options.map(([icon, title, body]) => (
                            <li className={guideRow + ' py-3.5 last:pb-0'} key={icon}>
                                <span
                                    className={
                                        'grid size-9 shrink-0 place-items-center rounded-xl @max-[18rem]:size-7 @max-[12rem]:hidden ' +
                                        guide.badge
                                    }
                                >
                                    <BookingIcon name={icon} />
                                </span>
                                <div className="@max-[18rem]:contents">
                                    <h3 className="font-bold leading-6 @max-[12rem]:col-span-2">{title}</h3>
                                    <p className={rowBody + ' mt-0.5'}>{body}</p>
                                </div>
                            </li>
                        ))}
                    </ul>
                </section>
                <section id="pricing" className={sectionCard}>
                    <h2 className={sectionTitle}>{pricingTitle}</h2>
                    {feeFailed ? (
                        <RetryNotice subject="手数料" retry={retry} />
                    ) : (
                        <p
                            className={
                                'mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 font-bold ' +
                                guide.badge
                            }
                        >
                            {cast ? 'プラットフォーム料金' : 'マッチング手数料'}
                            <span className="text-base">{feeText}</span>
                        </p>
                    )}
                    <div className="mt-3 space-y-3 leading-6 text-slate-600">
                        {cast ? (
                            <>
                                <p>
                                    有料予約では、施術料や交通費、深夜料金などの合計からプラットフォーム料金を引いた金額が売上になります。
                                </p>
                                <p>
                                    予約が完了し、確認期間が終わると、「売上と出金」から登録口座への出金を申請できます。
                                </p>
                            </>
                        ) : (
                            <>
                                <p>有料予約では施術料と手数料のほか、交通費や深夜料金などがかかる場合があります。</p>
                                <p>
                                    依頼の送信時に、予約料金と60分の延長料金をクレジットカードで仮押さえします。施術後、実際の利用時間に応じて料金が決まります。
                                </p>
                                <p>無料メニューは手数料もカード入力も不要です。</p>
                                <p>承諾前のキャンセルは無料です。承諾後はキャンセル料がかかる場合があります。</p>
                            </>
                        )}
                    </div>
                </section>
                <section id="safety" className={sectionCard}>
                    <h2 className={sectionTitle + ' flex items-center gap-2'}>
                        <BookingIcon name="shield" className="size-6 text-[#21664e] @max-[18rem]:hidden" />
                        安心して利用するために
                    </h2>
                    <ul className="mt-3 list-disc space-y-2 pl-5 @max-[18rem]:pl-[22px] leading-6 text-slate-600 marker:text-slate-400">
                        <li>
                            {!validAge
                                ? '会員登録には' + registrationAge + '歳以上であることの確認が必要です。'
                                : 'ご利用は' + age + '歳以上の方に限ります。'}
                            性的サービスや医療・治療を目的とした利用は禁止です。
                        </li>
                        <li>公開プロフィールに正確な待機場所は表示されません。</li>
                        <li>
                            連絡や決済はアプリ内で行ってください。外部の連絡先の交換、現金払いや直接振込は禁止です。
                        </li>
                        <li>
                            困ったときは通報やブロックができます。身の危険や体調の急変があるときは、警察や救急への連絡を優先してください。
                        </li>
                    </ul>
                    {ageFailed && <RetryNotice subject="最新の対象年齢" retry={retry} />}
                    <div className="mt-4 flex flex-wrap justify-around gap-x-3 border-t border-slate-200 pt-2 font-bold">
                        <Link className="flex min-h-11 items-center gap-1 hover:underline" to="/help">
                            よくある質問
                            <BookingIcon name="arrow" className="size-4" />
                        </Link>
                        <Link className="flex min-h-11 items-center gap-1 hover:underline" to="/contact">
                            お問い合わせ
                            <BookingIcon name="arrow" className="size-4" />
                        </Link>
                    </div>
                </section>
                {action}
            </main>
            <footer className="mx-auto max-w-2xl px-4 pb-8 pt-4 text-slate-600">
                <nav
                    aria-label="関連ページ"
                    className="mx-auto grid max-w-xs grid-cols-3 text-center text-xs @max-[18rem]:grid-cols-2 sm:flex sm:max-w-none sm:justify-center sm:gap-x-5"
                >
                    {publicNavItems
                        .filter((item) => item.to !== '/first-time')
                        .map((item) => (
                            <Link
                                key={item.to}
                                to={item.to}
                                className="flex min-h-11 items-center justify-center hover:underline"
                            >
                                {item.label}
                            </Link>
                        ))}
                </nav>
            </footer>
        </div>
    );
}
