const PERSIAN_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];

export function toPersianDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

export function toLatinDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
}

/**
 * در پاراگراف RTL، خنثی‌های کنار ارقام فارسی (class AN) جهت پاراگراف را می‌گیرند، پس «-۴۰۰»
 * با منفی در سمت راست عدد دیده می‌شود. ایزوله‌ی LTR (U+2066…U+2069) همان رشته را به چپ می‌برد.
 */
function formatSigned(value: number): string {
  const digits = toPersianDigits(Math.abs(value).toLocaleString("en-US")).replace(/,/g, "٬");
  return value < 0 ? "\u2066-" + digits + "\u2069" : digits;
}

export function formatToman(amount: number): string {
  return formatSigned(amount);
}

export function formatNumber(value: number): string {
  return formatSigned(value);
}

export function initialsOf(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "؟";
  if (parts.length === 1) return parts[0].slice(0, 2);
  return `${parts[0][0]}‌${parts[parts.length - 1][0]}`;
}
