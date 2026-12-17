"use client";

import { useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { translatePgError } from "@/lib/translatePgError";
import { planDevicePortMove, applyDevicePortMove, suggestRenamedCircuitName } from "@/lib/devicePortMove";
import { deviceCategoryLabel, type DeviceRow } from "@/lib/devices";
import { normalizeDeviceNameKey, normalizeDevicePositionKey } from "@/lib/deviceNotes";
import SearchableSelect from "@/components/ui/SearchableSelect";
import type { DeviceCircuitRow } from "@/lib/deviceCircuits";
import type { TrunkPortRow } from "@/lib/trunkPorts";
import type { DevicePositionMapRow } from "@/lib/devicePositionMap";

// Khung "Chuyển port" (đổi Trib) cho 1 luồng ở Hồ sơ đấu nối — logic nằm ở
// lib/devicePortMove.ts (xem giải thích đầy đủ ở đầu file đó). Component này
// chỉ: nhận Trib mới + Tên mới, HIỆN TRƯỚC toàn bộ những gì sẽ đổi (người
// dùng thấy rõ trước khi bấm, đúng tinh thần "Chuyển tuyến" bên trung kế có
// xác nhận), rồi gọi applyDevicePortMove().
export default function DevicePortMovePanel({
  circuit,
  circuits,
  trunkPorts,
  devicePositionMap,
  devices,
  tribOptionsFor,
  onDone,
  onCancel,
}: {
  circuit: DeviceCircuitRow;
  circuits: DeviceCircuitRow[];
  trunkPorts: TrunkPortRow[];
  devicePositionMap: DevicePositionMapRow[];
  /** Danh mục thiết bị ADN1 — để chọn thiết bị đích khi cắm sang thiết bị khác. */
  devices: DeviceRow[];
  /** Gợi ý Trib của 1 thiết bị, lấy từ Thư viện vị trí thiết bị. */
  tribOptionsFor: (deviceName: string | null) => string[];
  /** warnings: lỗi ở bước phụ (luồng chính đã đổi xong). newName: tên luồng
   *  sau khi chuyển — nơi gọi dùng để tạo/liên kết đầu xa nếu còn thiếu. */
  onDone: (warnings: string[], newName: string) => void;
  onCancel: () => void;
}) {
  // Thiết bị đích — mặc định chính thiết bị hiện tại (ca hay gặp nhất: chỉ
  // đổi cổng trên cùng thiết bị); đổi sang thiết bị khác khi sợi nhảy được cắm
  // sang hẳn 1 thiết bị khác (yêu cầu người dùng bổ sung 2026-12-17).
  const [targetDeviceId, setTargetDeviceId] = useState(circuit.deviceId ?? "");
  const targetDevice = devices.find((d) => d.id === targetDeviceId) ?? null;
  const deviceChanged = !!targetDevice && targetDevice.id !== circuit.deviceId;
  const deviceItems = useMemo(
    () => devices.map((d) => ({ value: d.id, label: d.name, group: deviceCategoryLabel(d.category) })),
    [devices]
  );
  const [newTrib, setNewTrib] = useState("");
  // Tên luồng tự gợi ý theo Trib mới cho tới khi người dùng tự gõ tên — gõ
  // rồi thì giữ nguyên chữ người dùng gõ, không ghi đè nữa.
  const [nameTouched, setNameTouched] = useState(false);
  const [typedName, setTypedName] = useState(circuit.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const suggestedName = useMemo(
    () =>
      circuit.deviceName
        ? suggestRenamedCircuitName(circuit.name, circuit.deviceName, circuit.tribText ?? "", newTrib, deviceChanged ? targetDevice?.name : null)
        : null,
    [circuit, newTrib, deviceChanged, targetDevice]
  );
  const newName = nameTouched ? typedName : (suggestedName ?? circuit.name);

  const planResult = useMemo(
    () =>
      newTrib.trim()
        ? planDevicePortMove({
            circuit,
            newDevice: targetDevice ? { id: targetDevice.id, name: targetDevice.name } : null,
            newTrib,
            newName,
            circuits,
            trunkPorts,
            devicePositionMap,
          })
        : null,
    [circuit, targetDevice, newTrib, newName, circuits, trunkPorts, devicePositionMap]
  );
  const plan = planResult?.ok ? planResult.plan : null;
  // Dòng thư viện bị xóa là của CỔNG MỚI (ghi ODF khác — lỗi thời) hay của
  // cổng cũ (thừa vì cổng mới đã có đúng dòng) — chỉ để ghi chú cho dễ hiểu.
  const isNewPortRow = (r: DevicePositionMapRow) =>
    !!plan &&
    normalizeDeviceNameKey(r.deviceName) === normalizeDeviceNameKey(plan.newDeviceName) &&
    normalizeDevicePositionKey(r.devicePosition ?? "") === normalizeDevicePositionKey(plan.newTrib);

  // Trib gợi ý: bỏ Trib hiện tại + Trib đang có luồng khác dùng (không chọn
  // được — sẽ bị chặn), để danh sách chỉ còn các cổng thật sự chuyển sang được.
  const freeTribOptions = useMemo(() => {
    const deviceId = targetDevice?.id ?? circuit.deviceId;
    const used = new Set(circuits.filter((o) => o.deviceId && o.deviceId === deviceId).map((o) => (o.tribText ?? "").trim().toLowerCase()));
    return tribOptionsFor(targetDevice?.name ?? circuit.deviceName).filter((t) => !used.has(t.trim().toLowerCase()));
  }, [circuits, circuit.deviceId, circuit.deviceName, targetDevice, tribOptionsFor]);

  async function confirmMove() {
    if (!plan) return;
    const lines = [
      plan.deviceChanged
        ? `Chuyển luồng "${plan.oldName}" từ ${plan.oldDeviceName} (${plan.oldTrib}) sang ${plan.newDeviceName} (${plan.newTrib})?`
        : `Chuyển luồng "${plan.oldName}" từ cổng ${plan.oldTrib} sang ${plan.newTrib} trên ${plan.oldDeviceName}?`,
      "",
      `Vị trí ODF (thiết bị) và đầu xa giữ nguyên. Sẽ cập nhật: luồng này` +
        (plan.library.updateRows.length + plan.library.deleteRows.length + (plan.library.insertRow ? 1 : 0) > 0 ? ", thư viện vị trí" : "") +
        (plan.trunkChanges.length > 0 ? `, ${plan.trunkChanges.length} chỗ bên ODF trung kế` : "") +
        (plan.deviceChanges.length > 0 ? `, ${plan.deviceChanges.length} luồng thiết bị liên quan` : "") +
        ".",
    ];
    if (plan.library.deleteRows.length > 0) {
      lines.push("", `LƯU Ý: xóa ${plan.library.deleteRows.length} dòng thư viện cũ của cổng ${plan.newTrib} (ghi ODF khác).`);
    }
    if (!confirm(lines.join("\n"))) return;
    setBusy(true);
    setError(null);
    try {
      const { warnings } = await applyDevicePortMove(supabase, plan);
      onDone(warnings, plan.newName);
    } catch (e) {
      setError(e instanceof Error ? translatePgError(e.message) : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50/60 p-4">
      <p className="text-sm font-medium text-amber-900">Chuyển port (đổi cổng / đổi thiết bị)</p>
      <p className="mt-1 text-xs text-amber-800">
        Dùng khi cắm lại sợi nhảy sang cổng khác — trên cùng thiết bị hoặc sang thiết bị khác: <b>Vị trí ODF (thiết bị)</b> và{" "}
        <b>đầu xa</b> giữ nguyên, chỉ đổi Thiết bị/Trib — kéo theo Tên luồng, Thư viện vị trí thiết bị, &quot;Chuyển tiếp&quot; bên
        ODF trung kế và các luồng đã liên kết. Đầu xa chưa có luồng thì tự tạo + liên kết sau khi chuyển.
      </p>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="text-xs text-slate-500">
          Hiện tại
          <div className="input mt-1 flex items-center bg-slate-100 text-slate-600">
            {circuit.deviceName ?? "(chưa xác định)"} ({circuit.tribText ?? "—"})
          </div>
        </div>
        <div className="text-xs text-slate-500">
          Thiết bị mới {deviceChanged ? <span className="font-medium text-amber-700">(đổi thiết bị)</span> : "(mặc định: giữ nguyên)"}
          <div className="mt-1">
            <SearchableSelect items={deviceItems} value={targetDeviceId} onChange={setTargetDeviceId} placeholder="-- Chọn thiết bị --" />
          </div>
        </div>
        <label className="text-xs text-slate-500">
          Trib mới (port trên thiết bị)
          <input
            className="input mt-1"
            list="dc-port-move-trib-options"
            value={newTrib}
            onChange={(e) => setNewTrib(e.target.value)}
            placeholder="vd 1/0/1"
            autoFocus
          />
          <datalist id="dc-port-move-trib-options">
            {freeTribOptions.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </label>
        <div className="text-xs text-slate-500">
          Vị trí ODF (thiết bị) — giữ nguyên
          <div className="input mt-1 flex items-center bg-slate-100 text-slate-600">{circuit.devicePositionOwn ?? "—"}</div>
        </div>
        <label className="text-xs text-slate-500 sm:col-span-2 lg:col-span-4">
          Tên luồng mới
          <input
            className="input mt-1"
            value={newName}
            onChange={(e) => {
              setNameTouched(true);
              setTypedName(e.target.value);
            }}
          />
          {newTrib.trim() && !nameTouched && !suggestedName && (
            <span className="mt-1 block text-[11px] text-amber-700">
              {deviceChanged
                ? `Không tìm thấy "${circuit.deviceName} (${circuit.tribText})" trong tên luồng để tự thay — sửa tay tên luồng.`
                : `Không tìm thấy "(${circuit.tribText})" trong tên luồng để tự thay — sửa tay nếu tên có ghi cổng.`}
            </span>
          )}
        </label>
      </div>

      {planResult && !planResult.ok && <p className="mt-3 text-sm text-red-600">{planResult.error}</p>}

      {plan && (
        <div className="mt-3 rounded-md border border-amber-200 bg-white p-3 text-xs text-slate-700">
          <p className="font-medium text-slate-800">Sẽ cập nhật:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            <li>
              Luồng này:{" "}
              {plan.deviceChanged ? (
                <>
                  {plan.oldDeviceName} ({plan.oldTrib}) →{" "}
                  <b>
                    {plan.newDeviceName} ({plan.newTrib})
                  </b>
                </>
              ) : (
                <>
                  Trib <b>{plan.oldTrib}</b> → <b>{plan.newTrib}</b>
                </>
              )}
              {plan.newName !== plan.oldName.trim() && (
                <>
                  ; Tên &quot;{plan.oldName}&quot; → &quot;<b>{plan.newName}</b>&quot;
                </>
              )}
            </li>
            {plan.library.updateRows.map((r) => (
              <li key={`u-${r.id}`}>
                Thư viện vị trí: {r.deviceName} — {r.devicePosition} →{" "}
                <b>
                  {plan.deviceChanged ? `${plan.newDeviceName} — ` : ""}
                  {plan.newTrib}
                </b>{" "}
                (ODF {r.odfPosition ?? "—"} giữ nguyên)
              </li>
            ))}
            {plan.library.insertRow && (
              <li>
                Thư viện vị trí: thêm {plan.library.insertRow.device_name} — <b>{plan.library.insertRow.device_position}</b> →{" "}
                {plan.library.insertRow.odf_position}
              </li>
            )}
            {plan.library.deleteRows.map((r) => (
              <li key={`d-${r.id}`} className="text-amber-800">
                Thư viện vị trí: <b>xóa</b> dòng cũ {r.deviceName} — {r.devicePosition} → {r.odfPosition ?? "—"}
                {isNewPortRow(r) ? " (cổng mới nay ra ODF của luồng này)" : " (thừa — đã có dòng đúng cho cổng mới)"}
              </li>
            ))}
            {plan.trunkChanges.map((g) => (
              <li key={`t-${g.portIds.join(",")}`}>
                ODF trung kế {g.rackCode} port {g.portNumbers.join(",")}
                {g.circuitName ? ` (${g.circuitName})` : " (port chưa có luồng)"}
                {g.linked ? " 🔗" : ""}:
                {g.newTransit && (
                  <>
                    {" "}
                    Chuyển tiếp &quot;{g.oldTransit}&quot; → &quot;<b>{g.newTransit}</b>&quot;
                  </>
                )}
                {g.renameTo && <>{g.newTransit ? ";" : ""} đổi tên luồng theo tên mới</>}
              </li>
            ))}
            {plan.deviceChanges.map((d) => (
              <li key={`x-${d.circuitId}`}>
                Luồng thiết bị {d.deviceName ?? "?"} ({d.tribText ?? "—"}) &quot;{d.circuitName}&quot;{d.linked ? " 🔗" : ""}:
                {d.newNext && (
                  <>
                    {" "}
                    Vị trí ODF (tiếp theo) &quot;{d.oldNext}&quot; → &quot;<b>{d.newNext}</b>&quot;
                  </>
                )}
                {d.renameTo && <>{d.newNext ? ";" : ""} đổi tên luồng theo tên mới</>}
              </li>
            ))}
          </ul>
          {plan.trunkChanges.length === 0 && plan.deviceChanges.length === 0 && (
            <p className="mt-1 text-slate-500">
              Không có &quot;Chuyển tiếp&quot;/luồng nào khác đang ghi {plan.oldDeviceName} ({plan.oldTrib}).
            </p>
          )}
        </div>
      )}

      {error && <p className="mt-2 text-sm text-red-600">Lỗi: {error}</p>}

      <div className="mt-3 flex gap-2">
        <button className="btn-primary" onClick={confirmMove} disabled={busy || !plan}>
          {busy ? "Đang chuyển..." : "Xác nhận chuyển port"}
        </button>
        <button className="btn-secondary" onClick={onCancel} disabled={busy}>
          Hủy
        </button>
      </div>
    </div>
  );
}

