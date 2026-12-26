// "Không đổi gì thì không lưu" cho form Sửa luồng (yêu cầu người dùng
// 2026-12-26: "có khi edit nhưng chả đổi gì sau đó save lại thì cũng cảnh báo
// đã có luồng trong khi chả có gì đổi cả"). Bấm Lưu ở form Sửa luôn chạy cả
// chuỗi bước phụ sau khi ghi (tự tạo/liên kết đầu xa, làm giàu thư viện, đồng
// bộ tên sang luồng liên kết...) — các bước này có thể hỏi confirm(). Khi người
// dùng KHÔNG sửa ô nào, không có lý do gì để chạy lại chúng.
//
// Cách làm: chụp lại giá trị các ô ngay lúc MỞ form Sửa (snapshot), lúc bấm
// Lưu so lại với giá trị hiện tại. So theo giá trị đã cắt khoảng trắng 2 đầu —
// đúng như cách saveEdit() ghi xuống CSDL (`.trim() || null`), nên thêm/bớt
// khoảng trắng thừa không bị coi là "có thay đổi".

type FieldValue = string | number | boolean | null | undefined;

function normalizeValue(v: FieldValue): string | number | boolean | null {
  if (v === undefined || v === null) return null;
  if (typeof v === "string") {
    const t = v.trim();
    return t === "" ? null : t;
  }
  return v;
}

/** Chụp giá trị các ô `keys` của form thành 1 chuỗi để so sau. */
export function takeEditSnapshot<T extends object>(values: T, keys: readonly (keyof T)[]): string {
  return JSON.stringify(keys.map((k) => normalizeValue(values[k] as FieldValue)));
}

/** true = các ô `keys` giống hệt lúc chụp snapshot (không có gì để lưu).
 *  snapshot null (vd form được khôi phục từ sessionStorage sau F5, không có
 *  bản chụp lúc mở) -> luôn coi là CÓ thay đổi, để lưu như bình thường. */
export function isUnchangedSinceSnapshot<T extends object>(
  snapshot: string | null,
  values: T,
  keys: readonly (keyof T)[]
): boolean {
  if (snapshot === null) return false;
  return takeEditSnapshot(values, keys) === snapshot;
}
