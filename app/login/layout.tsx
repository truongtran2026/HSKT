import type { Metadata } from "next";
import { Be_Vietnam_Pro } from "next/font/google";

// app/login/page.tsx là Client Component ("use client") — không tự export
// `metadata` được (chỉ Server Component mới export được), nên tách riêng 1
// layout Server Component chỉ để khai báo tiêu đề tab (yêu cầu người dùng
// 2026-08-08 — xem giải thích đầy đủ ở app/dashboard/page.tsx).
export const metadata: Metadata = { title: "Đăng nhập" };

// Font có đủ dấu tiếng Việt cho riêng trang đăng nhập (làm lại giao diện
// 2026-12-26). next/font tải về lúc build và tự phục vụ từ chính web, không
// gọi Google lúc người dùng mở trang.
const font = Be_Vietnam_Pro({ subsets: ["latin", "vietnamese"], weight: ["400", "500", "600", "700"], display: "swap" });

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return <div className={font.className}>{children}</div>;
}
