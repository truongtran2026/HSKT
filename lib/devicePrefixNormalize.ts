import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeDevicePositionKey } from "@/lib/deviceNotes";
import { splitOdfDeviceStructure, combinePositionNext } from "@/lib/parsers/transit-text";
import { resolveDeviceByExactOrAlias, type DeviceAliasRow } from "@/lib/deviceAliases";
import { canonicalizeTransitText } from "@/lib/transitCanonical";
import type { DeviceRow } from "@/lib/devices";
import type { DeviceCircuitRow } from "@/lib/deviceCircuits";
import type { TrunkPortRow } from "@/lib/trunkPorts";
import type { DevicePositionMapRow } from "@/lib/devicePositionMap";

// ============================================================================
// Chuẩn hóa tên thiết bị theo Danh mục — đủ tiền tố trạm "ADN1." (yêu cầu
// người dùng 2026-12-26: "ngày xưa chưa có tiền tố, sau này hồ sơ chuẩn hóa
// thì có tiền tố của node để phân biệt nên còn tồn cũ, lúc này thì cũ cũng
// update luôn nhé, thư viện còn cũ thì update luôn... và tên luồng update
// theo"; "nếu thiếu tiền tố thì đưa về đúng có tiền tố rồi edit luôn cả 2 bên").
//
// Rà dữ liệu thật trước khi viết (chỉ đọc): "Vị trí ODF (tiếp theo)" 756 dòng
// ghi tên trơn (do chính công thức cũ bỏ tiền tố — đã đổi ở
// buildCounterpartNextPosition); "Chuyển tiếp" ~20 dòng; Thư viện 1424/2000
// dòng; tên luồng chỉ vài tên ghi tên thiết bị trơn.
//
// Quy tắc (an toàn trước hết):
//   - CHỈ đổi khi tên đang ghi khớp ĐÚNG 1 thiết bị trong Danh mục (khớp
//     chính xác bỏ tiền tố, hoặc cách gõ đã ghi nhớ trong device_aliases).
//     Tên khớp nhiều thiết bị (vd "PE#2" — có cả PE#2-MX960 và PE#2-MX2020)
//     hay không có trong Danh mục (tên tuyến cáp, thiết bị trạm khác) -> KHÔNG đụng.
//   - "Vị trí ODF (tiếp theo)", "Chuyển tiếp", Thư viện: ghi ĐÚNG tên Danh mục.
//     Phần ODF và Trib giữ nguyên.
//   - Tên luồng: CHỈ thêm tiền tố vào tên thiết bị đang ghi TRƠN ngay trước
//     "(port)" (vd "... - IDC#2 (9/1/0)" -> "... - ADN1.IDC#2 (9/1/0)"), theo
//     đúng kiểu tiền tố tên đó đang dùng ("AĐN1." hay "ADN1."). Không đổi
//     "AĐN1." <-> "ADN1." ở chỗ đã có tiền tố (tên luồng là quy ước đặt tên
//     của người dùng, không phải tham chiếu máy đọc).
//   - Thư viện: đổi tên xong mà trùng (thiết bị, Trib) với dòng đã có: cùng
//     ODF -> xóa dòng thừa; KHÁC ODF -> mâu thuẫn, để nguyên + liệt kê ra.
// ============================================================================

export interface TextFix {
  /** id dòng sẽ ghi (circuits.id / transit_links.id / device_position_map.id). */
  id: string;
  where: string;
  from: string;
  to: string;
}

export interface PrefixPlan {
  next: TextFix[];
  transit: TextFix[];
  libraryRename: TextFix[];
  libraryRemove: { id: string; label: string }[];
  libraryConflicts: string[];
  names: TextFix[];
}

export function planPrefixNormalization(input: {
  deviceCircuits: DeviceCircuitRow[];
  trunkPorts: TrunkPortRow[];
  library: DevicePositionMapRow[];
  devices: DeviceRow[];
  aliases: DeviceAliasRow[];
}): PrefixPlan {
  const { deviceCircuits, trunkPorts, library, devices, aliases } = input;
  // Cache theo chữ đang ghi — cùng 1 tên lặp lại hàng trăm lần.
  const cache = new Map<string, DeviceRow | null>();
  const resolve = (written: string): DeviceRow | null => {
    const k = written.trim();
    if (!cache.has(k)) cache.set(k, resolveDeviceByExactOrAlias(k, devices, aliases));
    return cache.get(k) ?? null;
  };

  // 1. Vị trí ODF (tiếp theo) của luồng thiết bị
  const next: TextFix[] = [];
  for (const c of deviceCircuits) {
    const raw = c.devicePositionNext;
    if (!raw) continue;
    const sp = splitOdfDeviceStructure(raw);
    if (!sp.matched || !sp.deviceName || !sp.port) continue;
    const d = resolve(sp.deviceName);
    if (!d || sp.deviceName === d.name) continue;
    const to = combinePositionNext(sp.odfPart ?? "", d.name, sp.port);
    if (to && to !== raw) next.push({ id: c.id, where: `${c.deviceName ?? "?"} (${c.tribText ?? "?"})`, from: raw, to });
  }

  // 2. Chuyển tiếp — từng dòng transit_links (2 sợi Tx/Rx là 2 dòng, sửa
  // riêng từng dòng nên không phá ngoại lệ khuếch đại/DWDM ghi 2 giá trị).
  // Từ 2026-12-26 chuẩn hóa CẢ dạng chữ (canonicalizeTransitText): tọa độ
  // "ODF7/15/1,2" -> "ODF 7/15 (01,02)", thiếu dấu cách, ghi ngược thứ tự —
  // kèm tên thiết bị đúng Danh mục như trước.
  const transit: TextFix[] = [];
  const seen = new Set<string>();
  for (const p of trunkPorts) {
    if (!p.transitText || !p.transitLinkId || seen.has(p.transitLinkId)) continue;
    seen.add(p.transitLinkId);
    const to = canonicalizeTransitText(p.transitText, trunkPorts, (written) => resolve(written)?.name ?? null);
    if (to) transit.push({ id: p.transitLinkId, where: `${p.rackCode} port ${p.portNumber}`, from: p.transitText, to });
  }

  // 3. Thư viện — gom theo (thiết bị thật, Trib) để xử lý trùng sau khi đổi tên.
  const groups = new Map<string, { device: DeviceRow; rows: DevicePositionMapRow[] }>();
  for (const r of library) {
    const d = resolve(r.deviceName);
    if (!d) continue;
    const k = `${d.id}|${normalizeDevicePositionKey(r.devicePosition ?? "")}`;
    const g = groups.get(k) ?? { device: d, rows: [] };
    g.rows.push(r);
    groups.set(k, g);
  }
  const libraryRename: TextFix[] = [];
  const libraryRemove: { id: string; label: string }[] = [];
  const libraryConflicts: string[] = [];
  const odfKey = (r: DevicePositionMapRow) => normalizeDevicePositionKey(r.odfPosition ?? "");
  for (const { device, rows } of groups.values()) {
    const keeper = rows.find((r) => r.deviceName === device.name) ?? rows[0];
    for (const r of rows) {
      const label = `${r.deviceName} — ${r.devicePosition ?? ""} — ${r.odfPosition ?? ""}`;
      if (r === keeper) {
        if (r.deviceName !== device.name) libraryRename.push({ id: r.id, where: `${r.devicePosition ?? ""} → ${r.odfPosition ?? ""}`, from: r.deviceName, to: device.name });
      } else if (odfKey(r) === odfKey(keeper)) {
        libraryRemove.push({ id: r.id, label: `${label} (trùng dòng "${keeper.deviceName}" cùng ODF)` });
      } else {
        libraryConflicts.push(`${label}  ≠  ${keeper.deviceName} — ${keeper.devicePosition ?? ""} — ${keeper.odfPosition ?? ""}`);
      }
    }
  }

  // 4. Tên luồng (cả luồng thiết bị lẫn luồng trung kế)
  const nameRows = new Map<string, string>();
  for (const c of deviceCircuits) nameRows.set(c.id, c.name);
  for (const p of trunkPorts) if (p.circuit && !nameRows.has(p.circuit.id)) nameRows.set(p.circuit.id, p.circuit.name);
  const bareNames = devices.map((d) => d.name.replace(/^A[DĐ]N1\.\s*/i, "")).filter((b) => b.length >= 2);
  const names: TextFix[] = [];
  for (const [id, name] of nameRows) {
    const to = prefixBareDeviceTokens(name, bareNames);
    if (to !== name) names.push({ id, where: "tên luồng", from: name, to });
  }

  return { next, transit, libraryRename, libraryRemove, libraryConflicts, names };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Thêm tiền tố trạm cho tên thiết bị ADN1 đang ghi TRƠN ngay trước "(port)"
 * trong tên luồng. Chỉ khi trước nó là đầu chuỗi/khoảng trắng/dấu nối — KHÔNG
 * khi trước nó là "." (đã có tiền tố trạm, kể cả trạm khác như "2T9.P1") hay
 * chữ/số (là 1 phần của tên khác). Tên dài xét trước để "ASBR#2-MX2020" không
 * bị khớp nhầm bởi 1 tên ngắn hơn.
 */
export function prefixBareDeviceTokens(name: string, bareDeviceNames: string[]): string {
  const prefix = /AĐN1\./.test(name) ? "AĐN1." : "ADN1.";
  let out = name;
  for (const bare of [...bareDeviceNames].sort((a, b) => b.length - a.length)) {
    const re = new RegExp(`(^|[\\s\\-–—(/,])(${escapeRegExp(bare)})(?=\\s*\\()`, "g");
    out = out.replace(re, (_m, lead: string, token: string) => `${lead}${prefix}${token}`);
  }
  return out;
}

export interface PrefixApplyResult {
  done: number;
  failed: { where: string; message: string }[];
}

/** Ghi theo kế hoạch đã xem — theo lô 10 lượt song song; lỗi từng dòng không dừng cả lô. */
export async function applyPrefixNormalization(
  client: SupabaseClient,
  plan: PrefixPlan,
  onProgress?: (done: number, total: number) => void
): Promise<PrefixApplyResult> {
  type Job = { where: string; run: () => PromiseLike<{ error: { message: string } | null }> };
  const jobs: Job[] = [
    ...plan.next.map((f) => ({ where: `Vị trí ODF (tiếp theo) ${f.where}`, run: () => client.from("circuits").update({ device_position_next: f.to }).eq("id", f.id) })),
    ...plan.transit.map((f) => ({ where: `Chuyển tiếp ${f.where}`, run: () => client.from("transit_links").update({ raw_text: f.to }).eq("id", f.id) })),
    ...plan.libraryRemove.map((f) => ({ where: `Thư viện (xóa dòng trùng) ${f.label}`, run: () => client.from("device_position_map").delete().eq("id", f.id) })),
    ...plan.libraryRename.map((f) => ({ where: `Thư viện ${f.from} ${f.where}`, run: () => client.from("device_position_map").update({ device_name: f.to }).eq("id", f.id) })),
    ...plan.names.map((f) => ({ where: `Tên luồng "${f.from}"`, run: () => client.from("circuits").update({ name: f.to }).eq("id", f.id) })),
  ];
  let done = 0;
  const failed: PrefixApplyResult["failed"] = [];
  const batchSize = 10;
  for (let i = 0; i < jobs.length; i += batchSize) {
    const batch = jobs.slice(i, i + batchSize);
    const results = await Promise.all(batch.map(async (j) => ({ j, res: await j.run() })));
    for (const { j, res } of results) {
      if (res.error) failed.push({ where: j.where, message: res.error.message });
      else done++;
    }
    onProgress?.(Math.min(i + batchSize, jobs.length), jobs.length);
  }
  return { done, failed };
}
