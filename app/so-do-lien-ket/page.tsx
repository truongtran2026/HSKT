import type { Metadata } from "next";

export const metadata: Metadata = { title: "Sơ đồ liên kết dữ liệu" };

// Sơ đồ "sửa ô nào thì cái gì đổi theo" (yêu cầu người dùng 2026-12-26, xem
// architecture.md mục 122) — trước đây chỉ có bản xem trên claude.ai, người
// dùng hỏi "trên website ko thấy phần liên kết dữ liệu à". Trang sơ đồ là 1
// file HTML tự chứa (public/so-do-lien-ket.html — có hình vẽ + bảng tra tương
// tác bằng JS thuần) nên nhúng nguyên bằng iframe thay vì viết lại thành
// component React: chỉ còn ĐÚNG 1 bản gốc để cập nhật. File public vẫn đi qua
// proxy.ts nên chỉ mở được khi đã đăng nhập.
export default function SoDoLienKetPage() {
  return (
    <div className="-m-8">
      <iframe src="/so-do-lien-ket.html" title="Sơ đồ liên kết dữ liệu" className="block h-screen w-full border-0" />
    </div>
  );
}
