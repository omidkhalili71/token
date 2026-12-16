import { describe, expect, it } from "vitest";
import { formatNumber, formatToman } from "@/lib/format";

const LRI = "\u2066";
const PDI = "\u2069";

describe("علامت منفی در اعداد", () => {
  it("عدد منفی داخل ایزوله‌ی LTR می‌آید تا منفی سمت چپ عدد دیده شود", () => {
    expect(formatNumber(-4)).toBe(`${LRI}-۴${PDI}`);
    expect(formatToman(-400000)).toBe(`${LRI}-۴۰۰٬۰۰۰${PDI}`);
    expect([...formatNumber(-4)].map((c) => c.codePointAt(0))).toEqual([0x2066, 0x2d, 0x6f4, 0x2069]);
  });

  it("اعداد مثبت و صفر هیچ کاراکتر جهت‌دار اضافه‌ای ندارند", () => {
    expect(formatNumber(400000)).toBe("۴۰۰٬۰۰۰");
    expect(formatNumber(0)).toBe("۰");
    expect(formatNumber(-0)).toBe("۰");
    expect(formatToman(15000)).toBe("۱۵٬۰۰۰");
  });
});
