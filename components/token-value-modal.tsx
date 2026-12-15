"use client";

import { useEffect, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Field, inputClass } from "@/components/field";
import { Modal } from "@/components/modal";
import { useToast } from "@/components/toast";
import { useSettings, useSettingsMutation } from "@/lib/client/queries";
import { formatToman } from "@/lib/format";
import { settingsUpdateSchema } from "@/lib/validation";

type SettingsForm = { tokenValueToman: number };

export function TokenValueModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const settings = useSettings();
  const mutation = useSettingsMutation();
  const seeded = useRef(false);
  const [current, setCurrent] = useState<number | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<SettingsForm>({
    resolver: zodResolver(settingsUpdateSchema),
    defaultValues: { tokenValueToman: 0 },
  });

  useEffect(() => {
    if (seeded.current || !settings.data) return;
    seeded.current = true;
    setCurrent(settings.data.tokenValueToman);
    reset({ tokenValueToman: settings.data.tokenValueToman });
  }, [reset, settings.data]);

  const pending = mutation.isPending;
  const amount = watch("tokenValueToman");

  const onSubmit = handleSubmit((values) => {
    mutation.mutate(values, {
      onSuccess: (saved) => {
        toast("success", `مبلغ مبنا روی ${formatToman(saved.tokenValueToman)} تومان ثبت شد.`);
        onClose();
      },
      onError: (error) => toast("error", error.message),
    });
  });

  return (
    <Modal title="مبلغ مبنا" onClose={onClose} size="sm">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <p className="text-sm leading-7 text-muted">
          مبلغی که به‌ازای هر توکن محاسبه می‌شود. همین عدد در «ثبت توکن» و «خرج توکن» به‌کار می‌آید
          {current === null ? "" : `؛ مبلغ مبنا فعلی: ${formatToman(current)} تومان`}.
        </p>

        <Field
          label="مبلغ هر توکن (تومان)"
          htmlFor="tokenValueToman"
          required
          error={errors.tokenValueToman?.message}
          hint={
            Number.isFinite(amount) && amount > 0
              ? `یک همکار با ۱۰ توکن، ${formatToman(10 * amount)} تومان می‌گیرد.`
              : undefined
          }
        >
          <input
            id="tokenValueToman"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            dir="ltr"
            aria-invalid={Boolean(errors.tokenValueToman)}
            className={inputClass}
            {...register("tokenValueToman", { valueAsNumber: true })}
          />
        </Field>

        <div className="flex flex-col gap-2 pt-1 sm:flex-row-reverse">
          <button
            type="submit"
            disabled={pending || settings.isPending}
            className="rounded-xl bg-primary px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-primary-hover disabled:cursor-wait disabled:opacity-70 sm:min-w-44"
          >
            {pending ? "در حال ثبت…" : "ثبت مبلغ مبنا"}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="rounded-xl bg-canvas px-6 py-3 text-sm font-bold text-ink transition hover:bg-line/60 disabled:opacity-50"
          >
            انصراف
          </button>
        </div>
      </form>
    </Modal>
  );
}
