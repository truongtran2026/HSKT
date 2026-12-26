"use client";

import { useState } from "react";
import {
  computeDeviceDeviceSync,
  deviceSpellingFixUpdates,
  syncAndLinkDeviceDevicePair,
  deleteDeviceDevicePair,
  type DeviceDevicePairDetail,
  type DirectionCheck,
} from "@/lib/deviceDevicePairDetail";
import { rowAnchor } from "@/lib/deviceCircuitAnchor";
import { supabase } from "@/lib/supabase";
import { translatePgError } from "@/lib/translatePgError";
import RoleGate from "@/components/ui/RoleGate";

// Bảng đối chiếu ĐỦ số liệu 1 cặp luồng thiết bị-thiết bị chưa liên kết (yêu
// cầu người dùng 2026-12-26: "phải hiện rõ ra mới quyết được... thay vì vào hồ
// sơ từng bên để check sẽ bị lâu") — cùng tinh thần CircuitPairSyncPanel của
// cặp thiết bị-trung kế. Ánh xạ và luật so: lib/deviceDevicePairDetail.ts.
// Hành động: khớp đủ -> chỉ liên kết; chỉ lệch tên thiết bị -> ghi lại tên đúng
// + liên kết; lệch số liệu -> chọn 1 bên đúng, xem trước giá trị sẽ ghi sang
// bên kia, rồi mới áp dụng + liên kết.

function Mark({ ok }: { ok: boolean | null }) {
  if (ok === null) return <span className="text-slate-400" title="Không đủ dữ liệu để so">—</span>;
  return ok ? <span className="font-bold text-emerald-600">✓</span> : <span className="font-bold text-red-600">✗</span>;
}

function directionText(c: DirectionCheck): string {
  if (c.ok) return "khớp";
  if (c.missingDevicePart) return "ODF đúng, chưa ghi tên thiết bị + Trib";
  const bad = [!c.odf && "ODF", !c.trib && "Trib", !c.device && `tên thiết bị (đang ghi "${c.writtenDevice ?? "?"}")`].filter(Boolean);
  return `lệch ${bad.join(", ")}`;
}

export default function DeviceDevicePairPanel({ detail, onDone }: { detail: DeviceDevicePairDetail; onDone: (key: string) => void }) {
  const { a, b, checks } = detail;
  const [choice, setChoice] = useState<"a" | "b" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mode: "none" | "spelling" | "choose" = detail.allMatch ? "none" : detail.onlyDeviceSpelling ? "spelling" : "choose";
  const preview = choice ? computeDeviceDeviceSync(choice === "a" ? a : b, choice === "a" ? b : a) : null;

  const ambiguous = [...new Set([...checks.aToB.ambiguousWith, ...checks.bToA.ambiguousWith])];

  async function removeBoth() {
    if (
      !confirm(
        `Xóa CẢ 2 luồng?\n\nA: "${a.name}" (${a.deviceName ?? "?"}, Trib ${a.trib ?? "?"})\nB: "${b.name}" (${b.deviceName ?? "?"}, Trib ${b.trib ?? "?"})\n\nChỉ dùng khi cả 2 đều không còn dùng thật. Không thể hoàn tác.`
      )
    )
      return;
    setBusy(true);
    setError(null);
    try {
      await deleteDeviceDevicePair(supabase, detail);
      onDone(detail.key);
    } catch (e) {
      setError(e instanceof Error ? translatePgError(e.message) : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function apply(from: "a" | "b" | "spelling" | "none") {
    setBusy(true);
    setError(null);
    try {
      await syncAndLinkDeviceDevicePair(supabase, detail, from);
      onDone(detail.key);
    } catch (e) {
      setError(e instanceof Error ? translatePgError(e.message) : String(e));
    } finally {
      setBusy(false);
    }
  }

  const head = (s: typeof a, id: string) => (
    <a href={`/odf-device/sua-luong#${rowAnchor(id)}`} target="_blank" rel="noopener noreferrer" className="hover:underline" title="Mở luồng này ở Hồ sơ đấu nối (tab mới)">
      {s.deviceName ?? "?"} · Trib {s.trib ?? "?"}
    </a>
  );

  return (
    <div className="rounded border border-slate-200 bg-white p-2 text-xs">
      {error && <p className="mb-1 text-red-600">Lỗi: {error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] border-collapse text-left">
          <thead>
            <tr className="text-slate-500">
              <th className="w-[18%] py-1 font-normal"> </th>
              <th className="py-1 font-medium">Bên A: {head(a, a.circuitId)}</th>
              <th className="w-8 py-1 text-center font-normal"> </th>
              <th className="py-1 font-medium">Bên B: {head(b, b.circuitId)}</th>
            </tr>
          </thead>
          <tbody className="align-top">
            <tr className="border-t border-slate-100">
              <td className="py-1 text-slate-500">Tên luồng</td>
              <td className="py-1">{a.name}</td>
              <td className="py-1 text-center"><Mark ok={checks.name} /></td>
              <td className="py-1">{b.name}</td>
            </tr>
            <tr className="border-t border-slate-100">
              <td className="py-1 text-slate-500">Vị trí ODF (thiết bị)</td>
              <td className="py-1">{a.own ?? "—"}</td>
              <td />
              <td className="py-1">{b.own ?? "—"}</td>
            </tr>
            <tr className="border-t border-slate-100">
              <td className="py-1 text-slate-500">Vị trí ODF (tiếp theo)</td>
              <td className="py-1">
                {a.next ?? "—"}
                <div className={checks.aToB.ok ? "text-emerald-700" : "text-red-700"}>
                  → trỏ tới B: {directionText(checks.aToB)}
                  {!checks.aToB.ok && <span className="block text-slate-500">đúng ra: {detail.expectedANext}</span>}
                </div>
              </td>
              <td className="py-1 text-center">
                <Mark ok={checks.aToB.ok && checks.bToA.ok} />
              </td>
              <td className="py-1">
                {b.next ?? "—"}
                <div className={checks.bToA.ok ? "text-emerald-700" : "text-red-700"}>
                  → trỏ về A: {directionText(checks.bToA)}
                  {!checks.bToA.ok && <span className="block text-slate-500">đúng ra: {detail.expectedBNext}</span>}
                </div>
              </td>
            </tr>
            <tr className="border-t border-slate-100">
              <td className="py-1 text-slate-500">Giao tiếp</td>
              <td className="py-1">{a.interfaceType ?? "—"}</td>
              <td className="py-1 text-center"><Mark ok={checks.interfaceType} /></td>
              <td className="py-1">{b.interfaceType ?? "—"}</td>
            </tr>
            <tr className="border-t border-slate-100">
              <td className="py-1 text-slate-500">Đối phương</td>
              <td className="py-1">{a.counterpart ?? "—"}</td>
              <td className="py-1 text-center"><Mark ok={checks.counterpart} /></td>
              <td className="py-1">{b.counterpart ?? "—"}</td>
            </tr>
            <tr className="border-t border-slate-100 text-slate-500">
              <td className="py-1">Thư viện (tham khảo)</td>
              <td className="py-1">
                {a.libraryOdf ?? "chưa có dòng"} <Mark ok={checks.libraryA} />
              </td>
              <td />
              <td className="py-1">
                {b.libraryOdf ?? "chưa có dòng"} <Mark ok={checks.libraryB} />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <RoleGate allow={["operator", "admin"]}>
        <div className="mt-2 border-t border-slate-100 pt-2">
          {mode === "none" && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-emerald-700">
                Khớp đủ — gắn liên kết
                {deviceSpellingFixUpdates(detail).length > 0 ? " (kèm ghi đúng tên thiết bị đủ tiền tố:" : "."}
                {deviceSpellingFixUpdates(detail).map((u) => (
                  <span key={u.circuitId} className="block text-slate-600">
                    &quot;{u.from ?? "—"}&quot; → &quot;<b>{u.to}</b>&quot;
                  </span>
                ))}
                {deviceSpellingFixUpdates(detail).length > 0 ? ")" : ""}
              </span>
              <button type="button" className="btn-primary px-2 py-0.5 text-xs" onClick={() => apply("none")} disabled={busy}>
                {busy ? "Đang liên kết..." : "Liên kết"}
              </button>
            </div>
          )}
          {mode === "spelling" && ambiguous.length > 0 && (
            <p className="mb-1 font-medium text-red-700">
              ⚠ Tên đang ghi cũng có thể là thiết bị khác: {ambiguous.join(", ")} — kiểm tra thực tế trước khi ghi.
            </p>
          )}
          {mode === "spelling" && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-amber-800">
                ODF và Trib khớp, chỉ khác tên thiết bị. Sẽ ghi:{" "}
                {deviceSpellingFixUpdates(detail).map((u) => (
                  <span key={u.circuitId} className="block">
                    &quot;{u.from ?? "—"}&quot; → &quot;<b>{u.to}</b>&quot;
                  </span>
                ))}
              </span>
              <button type="button" className="btn-primary px-2 py-0.5 text-xs" onClick={() => apply("spelling")} disabled={busy}>
                {busy ? "Đang ghi..." : "Ghi tên đúng + liên kết"}
              </button>
            </div>
          )}
          {mode === "choose" && (
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-red-700">Lệch số liệu — chọn bên ĐÚNG để đẩy sang bên kia:</span>
                <label className="flex items-center gap-1">
                  <input type="radio" name={`dd-${detail.key}`} checked={choice === "a"} onChange={() => setChoice("a")} />
                  Bên A đúng
                </label>
                <label className="flex items-center gap-1">
                  <input type="radio" name={`dd-${detail.key}`} checked={choice === "b"} onChange={() => setChoice("b")} />
                  Bên B đúng
                </label>
                <button type="button" className="btn-primary px-2 py-0.5 text-xs disabled:opacity-50" onClick={() => choice && apply(choice)} disabled={!choice || busy}>
                  {busy ? "Đang áp dụng..." : "Áp dụng + liên kết"}
                </button>
                <span className="text-slate-400">hoặc để nguyên cả 2 bên</span>
                <button
                  type="button"
                  className="ml-auto rounded border border-red-300 px-2 py-0.5 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50"
                  onClick={removeBoth}
                  disabled={busy}
                  title="Xóa cả 2 luồng (khi cả 2 đều không còn dùng thật)"
                >
                  Xóa cả 2 luồng
                </button>
              </div>
              {preview && (
                <p className="mt-1 text-slate-600">
                  Sẽ ghi vào bên {choice === "a" ? "B" : "A"}: Tên &quot;{preview.name}&quot; · Vị trí ODF (thiết bị) &quot;{preview.device_position_own ?? "—"}&quot; ·
                  Vị trí ODF (tiếp theo) &quot;{preview.device_position_next ?? "—"}&quot; · Giao tiếp &quot;{preview.interface_type ?? "—"}&quot; · Đối phương &quot;
                  {preview.counterpart_text ?? "—"}&quot;. Trib và thiết bị 2 bên giữ nguyên.
                </p>
              )}
            </div>
          )}
        </div>
      </RoleGate>
    </div>
  );
}
