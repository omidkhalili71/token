"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { Avatar } from "@/components/avatar";
import { Field, inputClass } from "@/components/field";
import { Modal } from "@/components/modal";
import { useToast } from "@/components/toast";
import { useRefreshAll } from "@/lib/client/queries";
import { updateOwnProfile } from "@/lib/client/session";
import { useAuth } from "@/lib/client/use-auth";
import { profileUpdateSchema } from "@/lib/validation";

type ProfileForm = z.input<typeof profileUpdateSchema>;

export function ProfileModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const refreshAll = useRefreshAll();
  const { user } = useAuth();

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ProfileForm>({
    resolver: zodResolver(profileUpdateSchema),
    defaultValues: {
      fullName: user?.fullName ?? "",
      mobile: "",
      avatarUrl: user?.avatarUrl ?? "",
    },
  });

  const [previewName, previewAvatar] = watch(["fullName", "avatarUrl"]);

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = await updateOwnProfile(values);
      refreshAll();
      toast("success", `پروفایل ${saved.fullName} به‌روزرسانی شد.`);
      onClose();
    } catch (error) {
      toast("error", error instanceof Error ? error.message : "ذخیره‌ی پروفایل انجام نشد.");
    }
  });

  return (
    <Modal title="ویرایش پروفایل" onClose={onClose}>
      <form onSubmit={onSubmit} noValidate>
        <div className="flex items-center gap-3 rounded-2xl bg-canvas/70 p-3 ring-1 ring-line">
          <Avatar name={previewName || "همکار"} src={previewAvatar} size="lg" />
          <p className="text-xs text-muted">
            اگر آدرس تصویر وارد نکنید، حروف اول نام به‌جای آواتار نمایش داده می‌شود.
          </p>
        </div>

        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          <Field label="نام و نام خانوادگی" htmlFor="profile-fullName" required error={errors.fullName?.message}>
            <input
              id="profile-fullName"
              autoComplete="name"
              aria-invalid={Boolean(errors.fullName)}
              placeholder="مثلاً علی رضایی"
              className={inputClass}
              {...register("fullName")}
            />
          </Field>

          <Field
            label="شماره موبایل جدید (اختیاری)"
            htmlFor="profile-mobile"
            error={errors.mobile?.message}
            hint={`شناسه‌ی ورود فعلی: ${user?.mobile ?? "—"}؛ اگر خالی بگذارید عوض نمی‌شود. با تغییر آن بقیه‌ی نشست‌های شما باطل می‌شود.`}
          >
            <input
              id="profile-mobile"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              dir="ltr"
              aria-invalid={Boolean(errors.mobile)}
              placeholder="09xxxxxxxxx"
              className={`${inputClass} text-start`}
              {...register("mobile")}
            />
          </Field>

          <div className="sm:col-span-2">
            <Field
              label="آدرس تصویر آواتار (اختیاری)"
              htmlFor="profile-avatarUrl"
              error={errors.avatarUrl?.message}
              hint="اگر خالی بماند و حساب شما به رکورد همکار وصل باشد، عکس همان همکار نمایش داده می‌شود."
            >
              <input
                id="profile-avatarUrl"
                type="url"
                autoComplete="off"
                dir="ltr"
                aria-invalid={Boolean(errors.avatarUrl)}
                placeholder="https://…"
                className={`${inputClass} text-start`}
                {...register("avatarUrl")}
              />
            </Field>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-xl bg-primary px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-primary-hover disabled:cursor-wait disabled:opacity-70 sm:min-w-44"
          >
            {isSubmitting ? "در حال ذخیره…" : "ذخیره‌ی تغییرات"}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-xl bg-canvas px-5 py-3 text-sm font-bold text-muted transition hover:text-ink disabled:opacity-50"
          >
            انصراف
          </button>
        </div>
      </form>
    </Modal>
  );
}
