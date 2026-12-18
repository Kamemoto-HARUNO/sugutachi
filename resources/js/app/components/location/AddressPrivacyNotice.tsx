import { useEffect, useRef } from 'react';
import { BookingIcon } from '../booking/BookingIcon';

export function AddressPrivacyNotice({ cancel, proceed }: { cancel: () => void; proceed: () => void }) {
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
