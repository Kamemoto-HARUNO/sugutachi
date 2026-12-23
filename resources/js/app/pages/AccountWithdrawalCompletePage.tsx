import { Link } from 'react-router-dom';
import { BrandMark } from '../components/brand/BrandMark';
import { actionButton } from '../components/booking/BookingAction';
import { BookingIcon } from '../components/booking/BookingIcon';
import { usePageTitle } from '../hooks/usePageTitle';

export function AccountWithdrawalCompletePage() {
    usePageTitle('退会完了');
    return (
        <main className="flex min-h-dvh items-center justify-center bg-[#f5f6f7] px-4 py-10 text-center text-sm text-[#17202b]">
            <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white px-5 py-8 sm:p-8">
                <BrandMark compact />
                <span className="mx-auto mt-6 grid size-12 place-items-center rounded-full bg-emerald-50 text-emerald-800">
                    <BookingIcon name="check" className="size-7" />
                </span>
                <h1 className="mt-4 text-xl font-bold">退会が完了しました</h1>
                <p className="mt-3 leading-6 text-slate-600">ご利用ありがとうございました。</p>
                <p className="mt-5 rounded-xl bg-slate-50 p-3 text-left text-[13px] leading-6 text-slate-700">
                    再登録には別のメールアドレスが必要です。以前の電話番号は使えません。電話番号は空欄でも登録できます。
                </p>
                <Link className={actionButton + ' mt-6 bg-[#815721] text-white'} to="/">
                    トップに戻る
                </Link>
            </section>
        </main>
    );
}
