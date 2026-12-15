/**
 * Next خودش `.env.local` را هنگام اجرا می‌خواند، اما اسکریپت‌هایی که مستقیم با `tsx` اجرا می‌شوند
 * این کار را نمی‌کنند؛ پس متغیرهای Turso را دستی بارگذاری می‌کنیم.
 * متغیری که از بیرون ست شده باشد بازنویسی نمی‌شود، بنابراین `.env.local` بر `.env` اولویت دارد.
 */
export function loadEnvFiles(): void {
  for (const file of [".env.local", ".env"]) {
    try {
      process.loadEnvFile(file);
    } catch {
      // فایل وجود ندارد؛ نبودِ آن بعداً با خطای TURSO_DATABASE_URL خودش را نشان می‌دهد.
    }
  }
}
