import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BrandMark } from '../components/brand/BrandMark';
import { BookingIcon } from '../components/booking/BookingIcon';
import { ListLoadError } from '../components/discovery/DashboardListLayout';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { getMyPageEntryPath } from '../lib/account';
import { apiRequest } from '../lib/api';
import { formatJstDate } from '../lib/datetime';
import { legalSections, type LegalDocumentType } from '../lib/legalDocument';
import { publicNavItems } from '../lib/navigation';
import type { ApiEnvelope, LegalDocumentSummary } from '../lib/types';

interface LegalDocumentPageProps {
    documentType: LegalDocumentType;
    title: string;
}

const tabs = [
    ['terms', '利用規約'],
    ['privacy', 'プライバシー'],
    ['commerce', '特商法表記'],
] as const;

const panel = 'rounded-2xl border border-slate-200 bg-white';
const linkStyle = 'inline-flex min-h-11 items-center justify-center gap-1 font-bold hover:underline';

export function LegalDocumentPage({ documentType, title }: LegalDocumentPageProps) {
    const { account, activeRole } = useAuth();
    const { pathname, search, hash } = useLocation();
    const back = '?return_to=' + encodeURIComponent(pathname + search + hash);
    usePageTitle(title);

    return (
        <div className="@container min-h-[calc(100dvh-var(--mode-bar-height,0px))] bg-[#f5f6f7] text-sm text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="border-b border-slate-200 bg-white">
                <div className="mx-auto flex min-h-[60px] max-w-5xl flex-wrap items-center justify-between gap-x-[10px] px-[12px] @max-[18rem]:py-[10px] sm:min-h-17 sm:px-8">
                    <BrandMark compact />
                    {account ? (
                        <Link className={linkStyle} to={getMyPageEntryPath(account, activeRole)}>
                            <BookingIcon name="person" className="size-5 @max-[18rem]:hidden" />
                            {activeRole === 'admin' ? '管理画面' : 'マイページ'}
                        </Link>
                    ) : (
                        <div className="flex flex-wrap gap-x-[14px] @max-[18rem]:w-full @max-[18rem]:justify-evenly">
                            <Link to={'/login' + back} className={linkStyle}>
                                ログイン
                            </Link>
                            <Link to={'/register' + back} className={linkStyle + ' text-[#21664e]'}>
                                会員登録
                            </Link>
                        </div>
                    )}
                </div>
            </header>
            <main className="mx-auto max-w-2xl px-[12px] pt-4 sm:px-6 lg:max-w-5xl lg:px-8 lg:pt-7">
                <nav
                    aria-label="規約・ポリシー"
                    className="mx-auto grid max-w-md grid-cols-3 gap-1 rounded-2xl bg-slate-200/75 p-1 text-center text-xs font-bold @max-[18rem]:grid-cols-1 min-[360px]:text-sm"
                >
                    {tabs.map(([type, label]) => (
                        <Link
                            key={type}
                            to={'/' + type}
                            aria-current={documentType === type ? 'page' : undefined}
                            className="flex min-h-11 items-center justify-center rounded-xl px-1 text-slate-600 hover:text-[#19553f] aria-[current=page]:bg-white aria-[current=page]:text-[#19553f] aria-[current=page]:shadow-sm"
                        >
                            {label}
                        </Link>
                    ))}
                </nav>
                <LegalReader key={documentType} documentType={documentType} title={title} />
                <nav
                    aria-label="お問い合わせ先"
                    className="mx-auto mt-4 flex max-w-md flex-wrap justify-evenly gap-x-3 text-slate-700"
                >
                    <Link className={linkStyle} to="/help">
                        よくある質問
                        <BookingIcon name="arrow" className="size-4" />
                    </Link>
                    <Link className={linkStyle} to="/contact">
                        お問い合わせ
                        <BookingIcon name="arrow" className="size-4" />
                    </Link>
                </nav>
            </main>
            <footer className="mx-auto max-w-2xl px-4 pb-8 pt-3 text-slate-600">
                <nav
                    aria-label="関連ページ"
                    className="flex flex-wrap justify-center gap-x-5 border-t border-slate-200 pt-2 text-xs"
                >
                    {publicNavItems
                        .filter((item) => !tabs.some(([type]) => item.to === '/' + type) && item.to !== '/help')
                        .map((item) => (
                            <Link key={item.to} to={item.to} className="flex min-h-11 items-center hover:underline">
                                {item.label}
                            </Link>
                        ))}
                </nav>
            </footer>
        </div>
    );
}

function LegalReader({ documentType, title }: LegalDocumentPageProps) {
    const [data, setData] = useState<LegalDocumentSummary>();
    const [failed, setFailed] = useState(false);
    const [revision, setRevision] = useState(0);
    const { hash } = useLocation();

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        void apiRequest<ApiEnvelope<LegalDocumentSummary>>('/legal-documents/' + documentType, { signal })
            .then(({ data }) => {
                if (
                    data?.document_type !== documentType ||
                    typeof data.body !== 'string' ||
                    !data.body.trim() ||
                    typeof data.version !== 'string' ||
                    !data.version.trim()
                )
                    throw new Error();
                if (!signal.aborted) setData(data);
            })
            .catch(() => {
                if (!signal.aborted) setFailed(true);
            });
        return () => controller.abort();
    }, [documentType, revision]);

    useLayoutEffect(() => {
        if (!data || !/^#(contents|section-\d+)$/.test(hash)) return;
        const target = document.getElementById(hash.slice(1));
        if (hash === '#contents') {
            const menu = target?.querySelector('details');
            if (menu) {
                menu.open = true;
                menu.parentElement?.scrollTo(0, 0);
                menu.querySelector('summary')?.focus({ preventScroll: true });
            }
        } else {
            target?.focus({ preventScroll: true });
        }
        target?.scrollIntoView({ block: 'start' });
    }, [data, hash]);

    const date = formatJstDate(data?.effective_at ?? data?.published_at, {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
    });
    const sections = useMemo(() => (data ? legalSections(documentType, data.body) : []), [data, documentType]);
    const contents = sections.filter((section) => section.heading);
    const commerce = documentType === 'commerce';

    return (
        <>
            <div className="py-5 text-center sm:py-7">
                <h1 className="text-balance text-[22px] font-bold tracking-tight @max-[18rem]:text-base sm:text-[28px]">
                    {title}
                </h1>
                {data && (
                    <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-slate-600 sm:text-sm">
                        {date && (
                            <span>
                                {data.effective_at ? '発効日' : '公開日'}　{date}
                            </span>
                        )}
                        <span>版　{data.version}</span>
                    </div>
                )}
            </div>
            {failed ? (
                <ListLoadError
                    retry={() => {
                        setFailed(false);
                        setRevision((v) => v + 1);
                    }}
                />
            ) : !data ? (
                <p role="status" className={panel + ' p-6 text-center text-slate-600'}>
                    {title}を読み込んでいます…
                </p>
            ) : (
                <div
                    id={contents.length ? 'contents' : undefined}
                    className={
                        contents.length
                            ? 'grid items-start gap-4 @min-[62rem]:grid-cols-[16rem_minmax(0,1fr)] @min-[62rem]:gap-6'
                            : 'mx-auto max-w-2xl'
                    }
                >
                    {contents.length > 0 && (
                        <nav
                            aria-label="目次"
                            className={
                                panel +
                                ' @container/index px-[14px] py-1 @min-[62rem]:sticky @min-[62rem]:top-[calc(var(--mode-bar-height,0px)+1rem)] @min-[62rem]:max-h-[calc(100dvh-var(--mode-bar-height,0px)-2rem)] @min-[62rem]:overflow-auto'
                            }
                        >
                            <details open={contents.length <= 10} className="group">
                                <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 font-bold [&::-webkit-details-marker]:hidden">
                                    <BookingIcon name="menu" className="size-5 text-[#21664e]" />
                                    目次
                                    <span className="text-xs font-medium text-slate-500">{contents.length}項目</span>
                                    <BookingIcon
                                        name="arrow"
                                        className="ml-auto size-4 rotate-90 group-open:-rotate-90"
                                    />
                                </summary>
                                <ol className="grid gap-x-3 border-t border-slate-100 py-1 @min-[18.5rem]/index:grid-cols-2">
                                    {contents.map(({ id, label }, index) => (
                                        <li key={id}>
                                            <a
                                                href={'#' + id}
                                                className="flex min-h-11 items-center gap-[8px] rounded-lg py-1 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 hover:underline @max-[18rem]:text-sm sm:text-sm"
                                            >
                                                <span
                                                    aria-hidden="true"
                                                    className="grid size-6 shrink-0 place-items-center rounded-lg bg-[#eaf6ef] text-xs font-bold text-[#19553f]"
                                                >
                                                    {index + 1}
                                                </span>
                                                <span className="text-balance">{label}</span>
                                            </a>
                                        </li>
                                    ))}
                                </ol>
                            </details>
                        </nav>
                    )}
                    <article
                        aria-label={title}
                        className={
                            panel + ' min-w-0 divide-y divide-slate-200 px-[16px] @max-[18rem]:px-[12px] sm:px-7'
                        }
                    >
                        {sections.map(({ heading, id, body }) => (
                            <section key={id} className={commerce ? 'py-4' : 'py-5 sm:py-6'}>
                                {heading && (
                                    <h2
                                        id={id}
                                        tabIndex={-1}
                                        className={
                                            commerce
                                                ? 'font-bold leading-6 text-[#19553f]'
                                                : 'border-l-[3px] border-[#21664e] pl-[10px] text-base font-bold leading-relaxed sm:text-lg'
                                        }
                                    >
                                        {heading}
                                    </h2>
                                )}
                                <div
                                    className={
                                        'space-y-2.5 text-[0.9375rem] leading-[1.9] text-slate-700 ' +
                                        (heading ? (commerce ? 'mt-1' : 'mt-3') : '')
                                    }
                                >
                                    {body.split(/([\r\n]+)/).map((line, i) =>
                                        !line.trim() ? (
                                            line
                                        ) : (
                                            <p
                                                key={i}
                                                className={
                                                    'whitespace-pre-wrap ' +
                                                    (/^(?:\d+\.|-)\s/.test(line) ? 'pl-[1.35em] -indent-[1.35em]' : '')
                                                }
                                            >
                                                {line}
                                            </p>
                                        ),
                                    )}
                                </div>
                            </section>
                        ))}
                        {contents.length > 0 && (
                            <a className={linkStyle + ' w-full py-3 text-[#21664e]'} href="#contents">
                                <BookingIcon name="arrow" className="size-4 -rotate-90" />
                                目次に戻る
                            </a>
                        )}
                    </article>
                </div>
            )}
        </>
    );
}
