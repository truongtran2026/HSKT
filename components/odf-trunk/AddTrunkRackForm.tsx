"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { translatePgError } from "@/lib/translatePgError";
import { formatRackCodeDisplay } from "@/lib/rackCode";
import RoleGate from "@/components/ui/RoleGate";

// Thêm ODF TRUNG KẾ mới (yêu cầu người dùng 2026-12-17: "ngày xưa tôi có
// viết tính năng thêm ODF trung kế mà, sao giờ không thấy" — thực ra trước giờ
// CHƯA từng có: chỉ có "Thêm rack" cho ODF/DDF thiết bị (AddDeviceRackForm,
// 2026-07-28 — lúc đó cố ý không làm cho trung kế) + "Thêm port"/"Thêm Block
// ƯC" cho rack trung kế ĐÃ có (RackAdminPanel)). Cùng khuôn với
// AddDeviceRackForm, khác 4 điểm của domain trung kế:
//   - domain='trunk', có Tên tuyến cáp (cable_route_name — tên hiện ở danh
//     sách rack và ở "Cáp quang (tiếp theo)" bên Hồ sơ đấu nối, nên bắt buộc).
//   - fiber_number = port_number mặc định (đúng như RackAdminPanel tạo port
//     trung kế), sửa lại sau bằng nút "Sửa Sợi" ở trang rack (Mục 112).
//   - Loại ODF tự gợi ý theo quy tắc người dùng đã cho (architecture.md mục
//     7, deriveOdfType ở scripts/import-legacy.ts): ODF1/x (trừ 1/14), ODF2/x,
//     ODF6/x là Hàn nối, còn lại Phân phối — vẫn đổi tay được.
//   - Mã rack tự chuẩn hóa về dạng KHÔNG khoảng trắng như toàn bộ rack thật
//     trong DB ("ODF 2/13" / "odf2/13" / "2/13" -> "ODF2/13") — matchTrunkPosition
//     và mọi nơi đối chiếu "ODF x/y (a,b)" dựa vào đúng dạng này.

// Chuẩn hóa mã rack gõ tay về dạng lưu DB. Không nhận diện được dạng
// "ODF a/b" thì giữ nguyên chữ đã gõ (trim) — vd mã đặc biệt.
export function normalizeTrunkRackCode(input: string): string {
  const m = input.trim().match(/^(?:odf)?\s*(\d+)\s*\/\s*(\d+(?:\.\d+)?)\s*(.*)$/i);
  if (!m) return input.trim();
  const rest = m[3].trim();
  return `ODF${m[1]}/${m[2]}${rest ? ` ${rest}` : ""}`;
}

// Cùng quy tắc deriveOdfType() ở scripts/import-legacy.ts (người dùng cung
// cấp trực tiếp, không suy ra được từ dữ liệu).
function suggestOdfType(code: string): "welded" | "distribution" {
  const m = code.match(/^ODF(\d+)\/(\d+)/);
  if (!m) return "distribution";
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 1 && b === 14) return "distribution";
  if (a === 1 || a === 2 || a === 6) return "welded";
  return "distribution";
}

export default function AddTrunkRackForm({ stationId }: { stationId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [cableRouteName, setCableRouteName] = useState("");
  // null = đang theo gợi ý tự động từ mã rack; người dùng chọn tay thì giữ.
  const [odfTypeManual, setOdfTypeManual] = useState<"welded" | "distribution" | null>(null);
  const [portCount, setPortCount] = useState("48");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalizedCode = normalizeTrunkRackCode(code);
  const odfType = odfTypeManual ?? suggestOdfType(normalizedCode);

  function openForm() {
    setOpen(true);
    setCode("");
    setCableRouteName("");
    setOdfTypeManual(null);
    setPortCount("48");
    setError(null);
  }

  async function submit() {
    const count = Number(portCount);
    if (!normalizedCode) {
      setError("Nhập mã ODF (vd: ODF2/13).");
      return;
    }
    if (!cableRouteName.trim()) {
      setError("Nhập tên tuyến cáp (vd: 48FO#4 ADN1 - 2T9).");
      return;
    }
    if (!Number.isInteger(count) || count <= 0) {
      setError("Số port phải là số nguyên dương.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // Kiểm tra trùng mã TRƯỚC khi insert — cùng lý do AddDeviceRackForm:
      // schema chưa có UNIQUE (station_id, code), mà matchTrunkPosition() giả
      // định "1 mã rack = 1 rack". Kiểm tra trùng với CẢ rack thiết bị.
      const { data: existing, error: checkErr } = await supabase
        .from("racks")
        .select("id, code, domain")
        .eq("station_id", stationId)
        .eq("code", normalizedCode)
        .maybeSingle();
      if (checkErr) throw checkErr;
      if (existing) {
        setError(
          `Đã có rack mã "${normalizedCode}" (${
            existing.domain === "trunk" ? "ODF trung kế" : "ODF/DDF thiết bị"
          }). Mã rack phải là duy nhất — chọn mã khác hoặc mở rack đã có để sửa.`
        );
        setBusy(false);
        return;
      }
      if (
        !confirm(
          `Tạo ODF trung kế "${formatRackCodeDisplay(normalizedCode)}" — tuyến cáp "${cableRouteName.trim()}", ${count} port (${
            odfType === "welded" ? "Hàn nối" : "Phân phối"
          })?`
        )
      ) {
        setBusy(false);
        return;
      }
      const { data: newRack, error: rackErr } = await supabase
        .from("racks")
        .insert({
          station_id: stationId,
          code: normalizedCode,
          domain: "trunk",
          odf_type: odfType,
          port_count: count,
          cable_route_name: cableRouteName.trim(),
        })
        .select("id")
        .single();
      if (rackErr) throw rackErr;
      const newRackId = newRack.id as string;
      const rows = Array.from({ length: count }, (_, i) => ({
        rack_id: newRackId,
        port_number: i + 1,
        fiber_number: i + 1,
        medium: "fiber" as const,
        status: "unused" as const,
      }));
      const { error: portErr } = await supabase.from("ports").insert(rows);
      if (portErr) {
        // Tạo port lỗi -> xóa luôn rack rỗng vừa tạo, tránh để lại 1 rack
        // "port_count=N" mà không có port nào (các bảng đếm/đối chiếu sẽ sai).
        // Lưu ý: RLS chỉ cho admin xóa racks — tài khoản operator thì lệnh
        // xóa này không có tác dụng, admin phải xóa tay rack rỗng đó.
        await supabase.from("racks").delete().eq("id", newRackId);
        throw portErr;
      }
      router.push(`/odf-trunk/${newRackId}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(
        msg.includes("23505") || msg.toLowerCase().includes("duplicate key")
          ? `Mã rack "${normalizedCode}" đã tồn tại — mã rack phải là duy nhất.`
          : translatePgError(msg)
      );
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <RoleGate allow={["operator", "admin"]}>
        <button type="button" className="btn-secondary" onClick={openForm}>
          + Thêm ODF trung kế
        </button>
      </RoleGate>
    );
  }

  return (
    <div className="rounded-lg border border-primary-200 bg-primary-50/40 p-4">
      <p className="mb-3 text-sm font-medium text-primary-800">Thêm ODF trung kế mới</p>
      {error && <p className="mb-2 text-sm text-red-600">Lỗi: {error}</p>}
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs text-slate-500">
          <span className="mb-1 block">Mã ODF</span>
          <input className="input w-40" placeholder="VD: ODF2/13" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
        </label>
        <label className="text-xs text-slate-500">
          <span className="mb-1 block">Tên tuyến cáp</span>
          <input
            className="input w-72"
            placeholder="VD: 48FO#4 ADN1 - 2T9"
            value={cableRouteName}
            onChange={(e) => setCableRouteName(e.target.value)}
          />
        </label>
        <label className="text-xs text-slate-500">
          <span className="mb-1 block">Loại ODF {odfTypeManual === null && code.trim() ? "(tự gợi ý)" : ""}</span>
          <select className="input w-auto" value={odfType} onChange={(e) => setOdfTypeManual(e.target.value as "welded" | "distribution")}>
            <option value="welded">Hàn nối</option>
            <option value="distribution">Phân phối</option>
          </select>
        </label>
        <label className="text-xs text-slate-500">
          <span className="mb-1 block">Số port</span>
          <input type="number" className="input w-24" min={1} value={portCount} onChange={(e) => setPortCount(e.target.value)} />
        </label>
        <button className="btn-primary" onClick={submit} disabled={busy}>
          {busy ? "Đang tạo..." : "Tạo ODF"}
        </button>
        <button className="btn-secondary" onClick={() => setOpen(false)} disabled={busy}>
          Hủy
        </button>
      </div>
      {code.trim() && normalizedCode !== code.trim() && (
        <p className="mt-2 text-xs text-slate-500">
          Sẽ lưu mã: <b>{normalizedCode}</b> (hiển thị &quot;{formatRackCodeDisplay(normalizedCode)}&quot;)
        </p>
      )}
      <p className="mt-2 text-xs text-slate-500">
        Sợi mặc định = số port (sửa lại bằng nút &quot;Sửa Sợi&quot; ở trang ODF nếu khác). Thêm port/Block ƯC sau ở trang chi tiết ODF.
      </p>
    </div>
  );
}
