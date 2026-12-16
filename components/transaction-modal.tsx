"use client";

import { useEffect, useMemo, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Avatar } from "@/components/avatar";
import { Field, inputClass } from "@/components/field";
import { MinusIcon, PlusIcon } from "@/components/icons";
import { Modal } from "@/components/modal";
import { useToast } from "@/components/toast";
import { useSettings, useTransactionMutation } from "@/lib/client/queries";
import { formatNumber, formatToman } from "@/lib/format";
import { transactionCreateSchema, type TransactionCreateInput } from "@/lib/validation";
import type { EmployeeDto, TransactionType } from "@/lib/dto";

const MIN_TOKENS = -100000;
const MAX_TOKENS = 100000;

export function TransactionModal({
  employee,
  mode,
  onClose,
}: {
  employee: EmployeeDto;
  mode: TransactionType;
  onClose: () => void;
}) {
  const isSpend = mode === "spend";
  const maxTokens = isSpend ? employee.balance : MAX_TOKENS;
  const toast = useToast();
  const mutation = useTransactionMutation();
  const settings = useSettings();
  const tokenValue = settings.data?.tokenValueToman ?? null;
  const [amountEdited, setAmountEdited] = useState(false);

  const schema = useMemo(
    () =>
      transactionCreateSchema.superRefine((value, ctx) => {
        if (!isSpend) return;
        if (Number.isFinite(value.tokens) && value.tokens > employee.balance) {
          ctx.addIssue({
            code: "custom",
            path: ["tokens"],
            message: `موجودی کافی نیست؛ حداکثر ${formatNumber(employee.balance)} توکن.`,
          });
        }
        if (value.amountToman === undefined) {
          ctx.addIssue({ code: "custom", path: ["amountToman"], message: "مبلغ را وارد کنید." });
        }
      }),
    [isSpend, employee.balance],
  );

  const {
    register,
    handleSubmit,
    getValues,
    setValue,
    watch,
    formState: { errors },
  } = useForm<TransactionCreateInput>({
    resolver: zodResolver(schema),
    defaultValues: {
      employeeId: employee.id,
      type: mode,
      tokens: 1,
      amountToman: undefined,
      description: "",
    },
  });

  const tokens = watch("tokens");

  useEffect(() => {
    if (!isSpend || amountEdited || tokenValue === null || !Number.isFinite(tokens)) return;
    setValue("amountToman", Math.trunc(tokens) * tokenValue);
  }, [isSpend, amountEdited, tokenValue, tokens, setValue]);

  function step(delta: number) {
    const current = Number(getValues("tokens"));
    const clamp = (value: number) => Math.min(maxTokens, Math.max(MIN_TOKENS, value));
    const next = clamp((Number.isFinite(current) ? current : 0) + delta);
    setValue("tokens", next === 0 ? clamp(next + delta) : next, { shouldValidate: true, shouldDirty: true });
  }

  const amountField = register("amountToman", { valueAsNumber: true });
  const pending = mutation.isPending;

  const onSubmit = handleSubmit((values) => {
    mutation.mutate(values, {
      onSuccess: (result) => {
        const count = formatNumber(Math.abs(values.tokens));
        const balance = formatNumber(result.balanceAfter);
        const gains = isSpend ? values.tokens < 0 : values.tokens > 0;
        toast(
          "success",
          gains
            ? `${count} توکن به ${employee.fullName} اضافه شد. موجودی جدید: ${balance} توکن`
            : `${count} توکن از موجودی ${employee.fullName} کسر شد. موجودی جدید: ${balance} توکن`,
        );
        onClose();
      },
      onError: (error) => toast("error", error.message),
    });
  });

  return (
    <Modal title={isSpend ? "خرج کردن توکن" : "ثبت توکن"} onClose={onClose}>
      <form onSubmit={onSubmit} noValidate>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="order-1">
            <div className="flex h-full items-center gap-3 rounded-2xl bg-canvas/70 p-3 ring-1 ring-line">
              <Avatar name={employee.fullName} src={employee.avatarUrl} size="lg" />
              <div className="min-w-0">
                <p className="truncate font-bold">{employee.fullName}</p>
                <p className="mt-0.5 text-xs text-muted">
                  موجودی فعلی: <span className="font-bold text-ink">{formatNumber(employee.balance)}</span> توکن
                </p>
              </div>
            </div>
          </div>

          <div className="order-2">
            <Field
              label={isSpend ? `تعداد توکن (حداکثر ${formatNumber(employee.balance)})` : "تعداد توکن"}
              htmlFor="tokens"
              required
              error={errors.tokens?.message}
              hint={isSpend ? undefined : "برای کسر توکن عدد منفی وارد کنید؛ در این حالت موجودی می‌تواند منفی شود."}
            >
              <div className="flex items-stretch gap-2">
                <button
                  type="button"
                  onClick={() => step(1)}
                  aria-label="یک توکن بیشتر"
                  className="grid w-11 shrink-0 place-items-center rounded-xl bg-canvas text-ink transition hover:bg-primary-soft"
                >
                  <PlusIcon className="h-4 w-4" />
                </button>
                <input
                  id="tokens"
                  type="number"
                  inputMode="numeric"
                  min={MIN_TOKENS}
                  max={maxTokens}
                  step={1}
                  aria-invalid={Boolean(errors.tokens)}
                  className={`${inputClass} flex-1 text-center text-base font-bold`}
                  {...register("tokens", { valueAsNumber: true })}
                />
                <button
                  type="button"
                  onClick={() => step(-1)}
                  aria-label="یک توکن کمتر"
                  className="grid w-11 shrink-0 place-items-center rounded-xl bg-canvas text-ink transition hover:bg-primary-soft"
                >
                  <MinusIcon className="h-4 w-4" />
                </button>
              </div>
            </Field>
          </div>

          <div className="order-3">
            <Field
              label="توضیحات تراکنش"
              htmlFor="description"
              required
              error={errors.description?.message}
              hint="حداکثر ۲۰۰ کاراکتر"
            >
              <textarea
                id="description"
                rows={3}
                maxLength={200}
                aria-invalid={Boolean(errors.description)}
                placeholder="مثلاً خرید بستنی در کافه شرکت"
                className={`${inputClass} resize-none`}
                {...register("description")}
              />
            </Field>
          </div>

          <div className="order-4">
            {isSpend ? (
              <Field
                label="مبلغ (تومان)"
                htmlFor="amountToman"
                required
                error={errors.amountToman?.message}
                hint={tokenValue === null ? "در حال خواندن مبلغ مبنا…" : undefined}
              >
                <input
                  {...amountField}
                  id="amountToman"
                  type="number"
                  inputMode="numeric"
                  min={-1000000000}
                  step={1}
                  aria-invalid={Boolean(errors.amountToman)}
                  className={inputClass}
                  onChange={(event) => {
                    setAmountEdited(true);
                    amountField.onChange(event);
                  }}
                />
              </Field>
            ) : (
              <Field label="مبلغ (تومان)" htmlFor="amount-preview">
                <output
                  id="amount-preview"
                  className="block w-full rounded-xl bg-canvas/70 px-4 py-2.5 text-sm font-bold ring-1 ring-line"
                >
                  {tokenValue === null
                    ? "…"
                    : formatToman((Number.isFinite(tokens) ? Math.trunc(tokens) : 0) * tokenValue)}
                </output>
                <p className="mt-1.5 text-xs text-muted">
                  مبلغ بر اساس مبلغ مبنا به‌صورت خودکار محاسبه و ثبت می‌شود.
                </p>
              </Field>
            )}
          </div>
        </div>

        {mutation.error ? (
          <p role="alert" className="mt-4 rounded-xl bg-danger-soft px-4 py-3 text-xs font-bold text-danger">
            {mutation.error.message}
          </p>
        ) : null}

        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button
            type="submit"
            disabled={pending || tokenValue === null}
            className="rounded-xl bg-primary px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-primary-hover disabled:cursor-wait disabled:opacity-70 sm:min-w-44"
          >
            {pending ? "در حال ثبت…" : "ثبت تراکنش"}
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
      </form>
    </Modal>
  );
}
