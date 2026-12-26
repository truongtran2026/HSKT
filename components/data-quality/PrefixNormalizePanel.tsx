"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { translatePgError } from "@/lib/translatePgError";
import RoleGate from "@/components/ui/RoleGate";
import { fetchDeviceCircuits } from "@/lib/deviceCircuits";
import { fetchAllOdfPorts } from "@/lib/trunkPorts";
import { fetchDevicePositionMap } from "@/lib/devicePositionMap";
import { fetchDevices } from "@/lib/devices";
import { fetchDeviceAliases } from "@/lib/deviceAliases";
import { planPrefixNormalization, applyPrefixNormalization, type PrefixPlan, type TextFix } from "@/lib/devicePrefixNormalize";

// Khung "Chuẩn hóa tên thiết bị theo Danh mục (đủ tiền tố ADN1.)" — yêu cầu
// người dùng 2026-12-26, quy tắc ở lib/devicePrefixNormalize.ts. Dữ liệu CHỈ
// tải khi bấm "Kiểm tra" (không tải sẵn lúc mở trang — giữ trang nhanh, đúng
// yêu cầu tốc độ ở CLAUDE.md). Luôn xem trước đủ danh sách rồi mới ghi.
function FixList({ title, items }: { title: string; items: TextFix[] }) {
  if (items.length === 0) return null;
  return (
    <details className="mt-1">
      <summary className="cursor-pointer">
        {title}: <b>{items.length}</b> chỗ
      </summary>
      <ul className="ml-4 mt-1 max-h-64 list-disc overflow-y-auto text-slate-600">
        {items.map((f) => (
          <li key={f.id}>
            <span className="text-slate-400">{f.where}: </span>
            &quot;{f.from}&quot; → &quot;<b>{f.to}</b>&quot;
          </li>
        ))}
      </ul>
    </details>
  );
}

export default function PrefixNormalizePanel() {
  const router = useRouter();
  const [phase, setPhase] = useState<"idle" | "loading" | "preview" | "running" | "done">("idle");
  const [plan, setPlan] = useState<PrefixPlan | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState<{ done: number; failed: { where: string; message: string }[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function check() {
    setError(null);
    setPhase("loading");
    try {
      const [deviceCircuits, trunkPorts, library, devices, aliases] = await Promise.all([
        fetchDeviceCircuits(supabase),
        fetchAllOdfPorts(supabase),
        fetchDevicePositionMap(supabase),
        fetchDevices(supabase),
        fetchDeviceAliases(supabase),
      ]);
      setPlan(planPrefixNormalization({ deviceCircuits, trunkPorts, library, devices, aliases }));
      setPhase("preview");
    } catch (e) {
      setError(e instanceof Error ? translatePgError(e.message) : String(e));
      setPhase("idle");
    }
  }

  async function run() {
    if (!plan) return;
    setPhase("running");
    try {
      const r = await applyPrefixNormalization(supabase, plan, (done, total) => setProgress({ done, total }));
      setResult({ done: r.done, failed: r.failed.map((f) => ({ ...f, message: translatePgError(f.message) })) });
      setPhase("done");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? translatePgError(e.message) : String(e));
      setPhase("preview");
    }
  }

  const total = plan ? plan.next.length + plan.transit.length + plan.libraryRename.length + plan.libraryRemove.length + plan.names.length : 0;

  return (
    <RoleGate allow={["operator", "admin"]}>
      <div className="mb-4 rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-900">
        <p className="font-medium">Chuẩn hóa tên thiết bị (đủ tiền tố &quot;ADN1.&quot;) và tọa độ ODF trong Chuyển tiếp</p>
        <p className="mt-0.5 text-xs text-indigo-800">
          Dữ liệu cũ ghi tên thiết bị thiếu tiền tố (vd &quot;IDC#2&quot;) hoặc ghi khác cách (&quot;AĐN1.NIX#2&quot;). Sửa cho đúng tên Danh mục ở Vị trí
          ODF (tiếp theo), Chuyển tiếp, Thư viện vị trí thiết bị; tên luồng chỉ thêm tiền tố chỗ đang thiếu. Tên khớp nhiều thiết bị (vd &quot;PE#2&quot;)
          hoặc không có trong Danh mục thì không đụng. Chuyển tiếp bên ODF trung kế ghi về đúng 1 dạng &quot;ODF 7/15 (01,02) - thiết bị
          (Trib)&quot; (thay cho &quot;ODF7/15/1,2&quot;, thiếu dấu cách, ghi ngược thứ tự).
        </p>
        {error && <p className="mt-1 text-xs text-red-600">Lỗi: {error}</p>}
        {(phase === "idle" || phase === "loading") && (
          <button type="button" className="btn-secondary mt-2 px-3 py-1 text-sm" onClick={check} disabled={phase === "loading"}>
            {phase === "loading" ? "Đang kiểm tra..." : "Kiểm tra"}
          </button>
        )}
        {phase === "preview" && plan && (
          <div className="mt-2 text-xs">
            {total === 0 ? (
              <p>Không còn chỗ nào cần chuẩn hóa.</p>
            ) : (
              <>
                <FixList title="Vị trí ODF (tiếp theo)" items={plan.next} />
                <FixList title="Chuyển tiếp (ODF trung kế) — tọa độ ODF + tên thiết bị" items={plan.transit} />
                <FixList title="Thư viện vị trí thiết bị — đổi tên" items={plan.libraryRename} />
                {plan.libraryRemove.length > 0 && (
                  <details className="mt-1">
                    <summary className="cursor-pointer">
                      Thư viện — xóa dòng trùng (cùng thiết bị, Trib, ODF): <b>{plan.libraryRemove.length}</b> dòng
                    </summary>
                    <ul className="ml-4 mt-1 list-disc text-slate-600">
                      {plan.libraryRemove.map((r) => (
                        <li key={r.id}>{r.label}</li>
                      ))}
                    </ul>
                  </details>
                )}
                <FixList title="Tên luồng" items={plan.names} />
                {plan.libraryConflicts.length > 0 && (
                  <div className="mt-1 text-amber-800">
                    Thư viện mâu thuẫn — KHÔNG sửa, cần kiểm tra thực tế ({plan.libraryConflicts.length}):
                    <ul className="ml-4 list-disc">
                      {plan.libraryConflicts.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <p className="mt-2 text-slate-600">
                  Lưu ý: các luồng được sửa sẽ hiện là &quot;cập nhật hôm nay&quot; ở Hồ sơ đấu nối.
                </p>
                <div className="mt-2 flex gap-2">
                  <button type="button" className="btn-primary px-3 py-1 text-sm" onClick={run}>
                    Xác nhận cập nhật {total} chỗ
                  </button>
                  <button type="button" className="btn-secondary px-3 py-1 text-sm" onClick={() => setPhase("idle")}>
                    Hủy
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        {phase === "running" && (
          <p className="mt-2 text-xs">
            Đang cập nhật {progress.done}/{progress.total}...
          </p>
        )}
        {phase === "done" && result && (
          <div className="mt-2 text-xs">
            <p>
              Đã cập nhật <b>{result.done}</b> chỗ.
            </p>
            {result.failed.length > 0 && (
              <ul className="ml-4 list-disc text-red-700">
                {result.failed.slice(0, 30).map((f, i) => (
                  <li key={i}>
                    {f.where}: {f.message}
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="btn-secondary mt-1 px-3 py-1 text-xs" onClick={() => setPhase("idle")}>
              Đóng
            </button>
          </div>
        )}
      </div>
    </RoleGate>
  );
}
