"use client";

import { Modal } from "@/components/modal";
import { useToast } from "@/components/toast";
import { useClearTransactions } from "@/lib/client/queries";
import { formatNumber } from "@/lib/format";

export function ClearTransactionsModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const mutation = useClearTransactions();
  const pending = mutation.isPending;

  function confirm() {
    mutation.mutate(undefined, {
      onSuccess: (result) => {
        toast("success", `${formatNumber(result.deleted)} تراکنش پاک شد.`);
        onClose();
      },
      onError: (error) => toast("error", error.message),
    });
  }

  return (
    <Modal title="پاک کردن تراکنش‌ها" onClose={onClose} size="sm">
      <p className="text-sm leading-7">
        آیا مطمئن هستید؟ با این کار <span className="font-bold">تمام تراکنش‌های تاریخچه</span> برای همیشه حذف
        می‌شوند. لیست همکاران و حساب‌های کاربری می‌مانند، ولی چون موجودی از تراکنش‌ها حساب می‌شود{" "}
        <span className="font-bold">موجودی همه صفر</span> می‌شود.
      </p>
      <p className="mt-2 rounded-xl bg-danger-soft px-3 py-2 text-xs font-bold text-danger">
        این عملیات قابل بازگشت نیست؛ مبلغ مبنا و تنظیمات دیگر دست‌نخورده می‌مانند.
      </p>

      {mutation.error ? (
        <p role="alert" className="mt-4 rounded-xl bg-danger-soft px-4 py-3 text-xs font-bold text-danger">
          {mutation.error.message}
        </p>
      ) : null}

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <button
          type="button"
          onClick={confirm}
          disabled={pending}
          className="rounded-xl bg-danger px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:brightness-95 disabled:cursor-wait disabled:opacity-70 sm:min-w-44"
        >
          {pending ? "در حال پاک کردن…" : "پاک کردن تراکنش‌ها"}
        </button>
        <button
          type="button"
          onClick={onClose}
          disabled={pending}
          className="rounded-xl bg-canvas px-5 py-3 text-sm font-bold text-muted transition hover:text-ink disabled:opacity-50"
        >
          انصراف
        </button>
      </div>
    </Modal>
  );
}
