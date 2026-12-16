"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ActionMenu } from "@/components/action-menu";
import { Avatar } from "@/components/avatar";
import { ChangePasswordModal } from "@/components/change-password-modal";
import { ChevronDownIcon } from "@/components/icons";
import { ClearTransactionsModal } from "@/components/clear-transactions-modal";
import { ProfileModal } from "@/components/profile-modal";
import { TokenValueModal } from "@/components/token-value-modal";
import { useToast } from "@/components/toast";
import { Badge } from "@/components/ui";
import { signOut } from "@/lib/client/session";
import { useAuth, useCan } from "@/lib/client/use-auth";
import { ROLE_LABELS } from "@/lib/permissions";

export function DashboardHeader() {
  const router = useRouter();
  const toast = useToast();
  const { user } = useAuth();
  const canEditSettings = useCan("settings:write");
  const canReset = useCan("data:reset");
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [tokenValueOpen, setTokenValueOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const name = user?.fullName ?? "همکار";
  const roleLabel = user ? ROLE_LABELS[user.role] : null;

  async function onSignOut() {
    await signOut();
    toast("success", "از حساب کاربری خارج شدید.");
    router.replace("/login");
    router.refresh();
  }

  return (
    <header className="mx-auto flex w-full max-w-6xl items-start justify-between gap-4 px-4 pt-6 sm:px-6 sm:pt-8">
      <div className="min-w-0">
        <h1 className="text-2xl font-extrabold leading-tight sm:text-3xl">مدیریت توکن‌های پرسنل</h1>
        <p className="mt-1.5 text-sm text-muted sm:text-[15px]">
          مدیریت آسان توکن‌ها، ثبت تراکنش‌ها و مشاهده تاریخچه
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-3 pt-1">
        {roleLabel ? <Badge variant="neutral">{roleLabel}</Badge> : null}

        <Avatar name={name} src={user?.avatarUrl} size="md" />

        <ActionMenu
          label="منوی کاربر"
          icon={<ChevronDownIcon className="h-5 w-5" />}
          triggerClassName="rounded-full p-1.5 text-muted transition hover:bg-white/70"
          panelClassName="w-48"
          entries={[
            { label: "ویرایش پروفایل", run: () => setProfileOpen(true) },
            { label: "تغییر رمز عبور", run: () => setPasswordOpen(true) },
            ...(canEditSettings ? [{ label: "مبلغ مبنا", run: () => setTokenValueOpen(true) }] : []),
            ...(canReset ? [{ label: "پاک کردن تراکنش‌ها", danger: true, run: () => setResetOpen(true) }] : []),
            { label: "خروج", danger: true, run: () => void onSignOut() },
          ]}
        />

        {passwordOpen ? <ChangePasswordModal onClose={() => setPasswordOpen(false)} /> : null}
        {profileOpen ? <ProfileModal onClose={() => setProfileOpen(false)} /> : null}
        {tokenValueOpen ? <TokenValueModal onClose={() => setTokenValueOpen(false)} /> : null}
        {resetOpen ? <ClearTransactionsModal onClose={() => setResetOpen(false)} /> : null}
      </div>
    </header>
  );
}
