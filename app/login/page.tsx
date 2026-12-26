"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { translatePgError } from "@/lib/translatePgError";

// Đợt 3 bảo mật (2026-08-06) — tài khoản tạo bởi admin (Supabase Dashboard
// hoặc trang Cài đặt), KHÔNG có link đăng ký/quên mật khẩu ở đây.
//
// Làm lại giao diện 2026-12-26 (người dùng: "làm lại giao diện trang login đi,
// xấu quá"): trước đây trang này nằm TRONG khung app (Sidebar vẫn hiện bên
// trái, form là 1 ô nhỏ giữa nền xám). Nay: toàn màn hình (Sidebar tự ẩn ở
// /login — components/Sidebar.tsx), chia 2 nửa — nửa trái dải xanh của app với
// hình khung ODF + dây nhảy, nửa phải là form. Logic đăng nhập GIỮ NGUYÊN.
// Thêm 2 tiện ích nhỏ: hiện/ẩn mật khẩu, nhớ email lần đăng nhập trước (chỉ
// email, KHÔNG lưu mật khẩu — lưu ở localStorage của chính trình duyệt đó).
const EMAIL_KEY = "hskt:last-login-email";

// Hình khung ODF: 4 hàng port, port "đang dùng" sáng, vài dây nhảy cong rủ
// xuống — vẽ tay bằng SVG (không ảnh ngoài), tô theo bảng màu primary.
const ROWS = 4;
const COLS = 12;
const IN_USE = new Set(["0-1", "0-2", "0-5", "0-6", "0-9", "1-0", "1-3", "1-4", "1-8", "1-11", "2-2", "2-6", "2-7", "2-10", "3-1", "3-4", "3-5", "3-9"]);
const JUMPERS: { r: number; c: number; dx: number; color: string }[] = [
  { r: 3, c: 1, dx: -40, color: "#facc15" },
  { r: 3, c: 4, dx: 30, color: "#facc15" },
  { r: 3, c: 5, dx: 70, color: "#38bdf8" },
  { r: 3, c: 9, dx: -20, color: "#facc15" },
  { r: 2, c: 10, dx: 60, color: "#fb923c" },
];

function OdfIllustration() {
  const x0 = 40;
  const y0 = 40;
  const pitch = 30;
  const rowGap = 54;
  const portX = (c: number) => x0 + 24 + c * pitch;
  const portY = (r: number) => y0 + 34 + r * rowGap;
  return (
    <svg viewBox="0 0 460 420" className="h-auto w-full max-w-[560px]" role="img" aria-label="Khung ODF với các port quang và dây nhảy">
      {/* khung tủ */}
      <rect x={x0} y={y0} width={400} height={ROWS * rowGap + 20} rx={10} fill="#1e3a8a" stroke="#93c5fd" strokeOpacity={0.35} />
      {Array.from({ length: ROWS }, (_, r) => (
        <g key={r}>
          <rect x={x0 + 10} y={portY(r) - 16} width={380} height={32} rx={5} fill="#172554" />
          <text x={x0 + 14} y={portY(r) - 20} fontSize={9} fill="#93c5fd" opacity={0.7}>
            {`ODF 1/${r + 1}`}
          </text>
          {Array.from({ length: COLS }, (_, c) => {
            const on = IN_USE.has(`${r}-${c}`);
            return (
              <g key={c}>
                <rect x={portX(c) - 9} y={portY(r) - 9} width={18} height={18} rx={4} fill={on ? "#dbeafe" : "#1e40af"} stroke="#60a5fa" strokeOpacity={0.6} />
                <circle cx={portX(c)} cy={portY(r)} r={3.2} fill={on ? "#2563eb" : "#172554"} />
              </g>
            );
          })}
        </g>
      ))}
      {/* dây nhảy quang rủ xuống từ các port */}
      {JUMPERS.map((j, i) => {
        const sx = portX(j.c);
        const sy = portY(j.r) + 9;
        const ex = sx + j.dx;
        return (
          <path
            key={i}
            d={`M${sx},${sy} C${sx},${sy + 90} ${ex},${sy + 60} ${ex},420`}
            fill="none"
            stroke={j.color}
            strokeWidth={4}
            strokeLinecap="round"
            opacity={0.9}
          />
        );
      })}
    </svg>
  );
}

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(EMAIL_KEY);
      if (saved) setEmail(saved);
    } catch {
      /* localStorage bị chặn — bỏ qua, chỉ là tiện ích */
    }
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error: signInErr } = await supabase.auth.signInWithPassword({ email, password });
    if (signInErr) {
      setError(signInErr.message === "Invalid login credentials" ? "Sai email hoặc mật khẩu." : translatePgError(signInErr.message));
      setBusy(false);
      return;
    }
    try {
      window.localStorage.setItem(EMAIL_KEY, email.trim());
    } catch {
      /* bỏ qua */
    }
    // Tải lại TOÀN TRANG (không dùng router.refresh()+router.push() kiểu
    // client-side) — phát hiện 2026-08-07: Sidebar (app/layout.tsx, đọc user
    // qua createSupabaseServerClient()) đôi khi vẫn hiện "—" thay vì email vì
    // layout gốc chưa kịp render lại với cookie phiên MỚI. Tải lại toàn trang
    // thì chắc chắn: request mới, cookie vừa set đã có sẵn.
    window.location.href = "/";
  }

  return (
    // fixed inset-0: phủ toàn màn hình, bỏ qua khung <main className="p-8"> của layout gốc.
    <div className="fixed inset-0 z-40 flex flex-col overflow-y-auto bg-white lg:flex-row">
      {/* Nửa trái: dải màu thương hiệu + hình */}
      <section className="relative flex shrink-0 flex-col justify-between overflow-hidden bg-primary-700 px-8 pb-8 pt-8 text-white lg:w-[52%] lg:px-14 lg:pb-0 lg:pt-14">
        <div>
          <p className="text-sm font-medium tracking-wide text-primary-200">VNPT · Trạm viễn thông ADN1</p>
          <h1 className="mt-3 text-4xl font-bold leading-[1.05] lg:text-5xl">Hồ sơ kỹ thuật ODF</h1>
          <p className="mt-4 max-w-md text-base text-primary-100 lg:text-lg">
            ODF trung kế, ODF/DDF thiết bị và liên kết đấu nối giữa chúng — tra cứu, cập nhật trên cùng một nơi.
          </p>
        </div>
        <div className="mt-8 hidden justify-center lg:flex lg:mt-0">
          <OdfIllustration />
        </div>
      </section>

      {/* Nửa phải: form */}
      <section className="flex flex-1 items-center justify-center px-6 py-10 lg:px-16">
        <form onSubmit={submit} className="w-full max-w-sm">
          <h2 className="text-2xl font-semibold text-slate-900">Đăng nhập</h2>
          <p className="mt-1 text-sm text-slate-500">Dùng tài khoản được cấp để vào hệ thống.</p>

          {error && (
            <div role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          <label className="mt-6 block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Email</span>
            <input
              id="login-email"
              type="email"
              autoComplete="username"
              className="block w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-base text-slate-900 outline-none transition focus:border-primary-500 focus:ring-4 focus:ring-primary-100"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoFocus={!email}
              required
            />
          </label>

          <label className="mt-4 block">
            <span className="mb-1.5 block text-sm font-medium text-slate-700">Mật khẩu</span>
            <span className="relative block">
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                className="block w-full rounded-lg border border-slate-300 py-2.5 pl-3.5 pr-20 text-base text-slate-900 outline-none transition focus:border-primary-500 focus:ring-4 focus:ring-primary-100"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus={!!email}
                required
              />
              <button
                type="button"
                className="absolute inset-y-0 right-0 flex min-w-[64px] items-center justify-center rounded-r-lg px-3 text-sm font-medium text-primary-700 hover:bg-primary-50"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
              >
                {showPassword ? "Ẩn" : "Hiện"}
              </button>
            </span>
          </label>

          <button
            type="submit"
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-primary-600 px-4 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-primary-700 focus:outline-none focus:ring-4 focus:ring-primary-200 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={busy}
          >
            {busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white motion-reduce:animate-none" aria-hidden />}
            {busy ? "Đang đăng nhập..." : "Đăng nhập"}
          </button>

          <p className="mt-6 text-xs text-slate-400">Chưa có tài khoản hoặc quên mật khẩu? Liên hệ quản trị viên hệ thống.</p>
        </form>
      </section>
    </div>
  );
}
