import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeDeviceNameKey, normalizeDevicePositionKey } from "@/lib/deviceNotes";
import { splitOdfDeviceStructure } from "@/lib/parsers/transit-text";
import { hasPositionChanged } from "@/lib/circuitPairSync";
import { buildCounterpartNextPosition } from "@/lib/deviceDeviceSync";
import { planBulkMirrorLinks, fetchExistingMirrorLinks, type MirrorLinkCandidate } from "@/lib/bulkMirrorLink";
import { resolveDeviceByExactOrAlias, type DeviceAliasRow } from "@/lib/deviceAliases";
import { tribCompareKey } from "@/lib/transitCanonical";
import { findMirrorTrunkCircuits, cleanupAfterMirrorCascade } from "@/lib/mirrorTrunkCircuits";
import type { UnlinkedDeviceDevicePair } from "@/lib/unlinkedMirrorPairs";
import type { DeviceCircuitRow } from "@/lib/deviceCircuits";
import type { DevicePositionMapRow } from "@/lib/devicePositionMap";
import type { DeviceRow } from "@/lib/devices";

// ============================================================================
// So khớp ĐẦY ĐỦ 1 cặp luồng thiết bị-thiết bị "chưa liên kết" (yêu cầu người
// dùng 2026-12-26: "hai luồng khớp nhau 100% về tên chưa chắc vị trí ra ODF đã
// đúng chưa nên phải hiện rõ ra mới quyết được... nếu ko khớp 1 bên thì đẩy từ
// một bên sang bên còn lại" — làm giống tab thiết bị-trung kế, CircuitPairSyncPanel).
//
// Ánh xạ vật lý của 1 cặp A <-> B (cùng công thức lúc TẠO mirror và lúc tự
// đồng bộ khi Sửa — buildCounterpartNextPosition, lib/deviceDeviceSync.ts):
//   - "Vị trí ODF (tiếp theo)" của A = "<Vị trí ODF (thiết bị) của B> - <B> (<Trib B>)"
//   - "Vị trí ODF (tiếp theo)" của B = "<Vị trí ODF (thiết bị) của A> - <A> (<Trib A>)"
//   - riêng khi 2 vị trí ODF trùng nhau (đấu thẳng) thì phần ODF ghi "Kết nối trực tiếp".
// Mỗi chiều so RIÊNG 3 phần (ODF / tên thiết bị / Trib) để thấy đúng chỗ lệch —
// rà dữ liệu thật 2026-12-26: 115/393 cặp lệch chiều B->A, và phần lớn ĐÚNG ODF
// + ĐÚNG Trib, chỉ ghi tên thiết bị khác (vd "PSS24X#2 BB330G" trong khi thiết
// bị thật tên "ADN1.PSS24X#2 BB1", "PE#2" vs "ADN1.PE#2-MX960").
// ============================================================================

export interface DeviceSide {
  circuitId: string;
  name: string;
  deviceName: string | null;
  trib: string | null;
  own: string | null;
  next: string | null;
  interfaceType: string | null;
  counterpart: string | null;
  /** Vị trí ODF thư viện ghi cho (thiết bị, Trib) này — null nếu thư viện chưa có. */
  libraryOdf: string | null;
}

/** Kết quả so "tiếp theo" của 1 bên với vị trí thật của bên kia. */
export interface DirectionCheck {
  odf: boolean;
  trib: boolean;
  device: boolean;
  /** Tên thiết bị đang ghi trong "tiếp theo" (để hiện khi lệch). null khi
   *  "tiếp theo" chỉ ghi tọa độ ODF, chưa ghi "- thiết bị (Trib)". */
  writtenDevice: string | null;
  /** "tiếp theo" chỉ có tọa độ ODF (đúng), thiếu phần "- thiết bị (Trib)" —
   *  dữ liệu cũ nhập trước khi có form 3 ô (architecture.md mục 8.6). */
  missingDevicePart: boolean;
  /** Thiết bị KHÁC trong Danh mục cũng có thể là tên đang ghi (tên thật bắt
   *  đầu bằng tên đang ghi) — vd "PE#2" vừa là "ADN1.PE#2-MX960" vừa là
   *  "ADN1.PE#2-MX2020" (người dùng 2026-12-26: "PE#2 có 02 loại... đợi tôi
   *  check thực tế"). Có giá trị = KHÔNG được tự coi là cùng thiết bị. */
  ambiguousWith: string[];
  ok: boolean;
}

export interface DeviceDevicePairDetail {
  key: string;
  a: DeviceSide;
  b: DeviceSide;
  similarity: number;
  checks: {
    name: boolean;
    aToB: DirectionCheck;
    bToA: DirectionCheck;
    interfaceType: boolean;
    counterpart: boolean;
    /** null = thư viện chưa có dòng cho (thiết bị, Trib) đó. */
    libraryA: boolean | null;
    libraryB: boolean | null;
  };
  /** Giá trị "tiếp theo" ĐÚNG theo công thức, nếu lấy bên kia làm chuẩn. */
  expectedANext: string;
  expectedBNext: string;
  /** Khớp đủ để CHỈ gắn liên kết: tên + 2 chiều (ODF, Trib, thiết bị) + giao
   *  tiếp. Đối phương và thư viện chỉ để tham khảo, không chặn. */
  allMatch: boolean;
  /** Tên + giao tiếp + ODF + Trib 2 chiều đều khớp, CHỈ tên thiết bị ghi trong
   *  "tiếp theo" khác tên thật (hoặc chưa ghi tên thiết bị) -> sửa được bằng
   *  cách ghi lại đủ "ODF - thiết bị (Trib)". */
  onlyDeviceSpelling: boolean;
}

function textKey(v: string | null): string {
  return normalizeDevicePositionKey(v ?? "");
}

// So theo khóa đã chuẩn hóa (bỏ dấu, chữ thường) — đúng như textKey().
const DIRECT = textKey("Kết nối trực tiếp");

function odfEqual(a: string | null, b: string | null): boolean {
  if (textKey(a) === textKey(b)) return true;
  return !hasPositionChanged(a, b);
}

/**
 * So "tiếp theo" thực tế với vị trí mong đợi: ODF theo SỐ (bỏ qua khác cách
 * ghi), Trib theo chữ đã chuẩn hóa, tên thiết bị theo khóa chuẩn hóa HOẶC cách
 * gõ đã ghi nhớ trong bảng bí danh (device_aliases) trỏ đúng thiết bị đó.
 */
export function checkDirection(
  actual: string | null,
  expected: string,
  expectedDevice: DeviceRow | null,
  devices: DeviceRow[],
  aliases: DeviceAliasRow[]
): DirectionCheck {
  const a = splitOdfDeviceStructure(actual ?? "");
  const e = splitOdfDeviceStructure(expected);
  if (!a.matched && e.matched && actual && odfEqual(actual, e.odfPart ?? null)) {
    // Chỉ ghi tọa độ ODF và tọa độ đó ĐÚNG — không có gì sai để coi là lệch
    // ODF/Trib, chỉ thiếu tên thiết bị + Trib (sửa được bằng cách ghi đủ).
    return { odf: true, trib: true, device: false, writtenDevice: null, missingDevicePart: true, ambiguousWith: [], ok: false };
  }
  if (!a.matched || !e.matched) {
    const same = textKey(actual) === textKey(expected);
    return { odf: same, trib: same, device: same, writtenDevice: a.deviceName ?? null, missingDevicePart: false, ambiguousWith: [], ok: same };
  }
  const odf = odfEqual(a.odfPart ?? null, e.odfPart ?? null);
  const trib = tribCompareKey(a.port) === tribCompareKey(e.port);
  const written = a.deviceName ?? "";
  let device = normalizeDeviceNameKey(written) === normalizeDeviceNameKey(e.deviceName ?? "");
  if (!device && expectedDevice) device = resolveDeviceByExactOrAlias(written, devices, aliases)?.id === expectedDevice.id;
  const writtenKey = normalizeDeviceNameKey(written);
  const ambiguousWith =
    !device && writtenKey
      ? devices.filter((d) => d.id !== expectedDevice?.id && normalizeDeviceNameKey(d.name).startsWith(writtenKey)).map((d) => d.name)
      : [];
  return { odf, trib, device, writtenDevice: written || null, missingDevicePart: false, ambiguousWith, ok: odf && trib && device };
}

function sideOf(c: DeviceCircuitRow, libraryOdf: string | null): DeviceSide {
  return {
    circuitId: c.id,
    name: c.name,
    deviceName: c.deviceName,
    trib: c.tribText,
    own: c.devicePositionOwn,
    next: c.devicePositionNext,
    interfaceType: c.interfaceType,
    counterpart: c.counterpartText,
    libraryOdf,
  };
}

function expectedNext(self: DeviceSide, other: DeviceSide): string {
  return buildCounterpartNextPosition({
    counterpartOwnPosition: self.own,
    sourceOwnPosition: other.own,
    sourceDeviceName: other.deviceName,
    sourceTrib: other.trib,
  });
}

export function buildDeviceDevicePairDetails(
  pairs: UnlinkedDeviceDevicePair[],
  circuits: DeviceCircuitRow[],
  library: DevicePositionMapRow[],
  devices: DeviceRow[],
  aliases: DeviceAliasRow[]
): DeviceDevicePairDetail[] {
  const byId = new Map(circuits.map((c) => [c.id, c]));
  const deviceById = new Map(devices.map((d) => [d.id, d]));
  // Map (thiết bị, Trib) -> ODF dựng 1 lần (quy ước: không .find() cả thư
  // viện trong vòng lặp).
  const libMap = new Map<string, string | null>();
  for (const r of library) {
    if (!r.devicePosition) continue;
    const k = `${normalizeDeviceNameKey(r.deviceName)}|${normalizeDevicePositionKey(r.devicePosition)}`;
    if (!libMap.has(k)) libMap.set(k, r.odfPosition);
  }
  const libOf = (c: DeviceCircuitRow) =>
    c.deviceName && c.tribText ? libMap.get(`${normalizeDeviceNameKey(c.deviceName)}|${normalizeDevicePositionKey(c.tribText)}`) ?? null : null;

  const result: DeviceDevicePairDetail[] = [];
  for (const p of pairs) {
    const ca = byId.get(p.circuitAId);
    const cb = byId.get(p.circuitBId);
    if (!ca || !cb) continue;
    const a = sideOf(ca, libOf(ca));
    const b = sideOf(cb, libOf(cb));
    const expectedANext = expectedNext(a, b);
    const expectedBNext = expectedNext(b, a);
    const aToB = checkDirection(a.next, expectedANext, cb.deviceId ? deviceById.get(cb.deviceId) ?? null : null, devices, aliases);
    const bToA = checkDirection(b.next, expectedBNext, ca.deviceId ? deviceById.get(ca.deviceId) ?? null : null, devices, aliases);
    const checks = {
      name: p.similarity >= 100,
      aToB,
      bToA,
      interfaceType: textKey(a.interfaceType) === textKey(b.interfaceType),
      counterpart: textKey(a.counterpart) === textKey(b.counterpart),
      libraryA: a.libraryOdf === null ? null : odfEqual(a.libraryOdf, a.own),
      libraryB: b.libraryOdf === null ? null : odfEqual(b.libraryOdf, b.own),
    };
    const base = checks.name && checks.interfaceType && aToB.odf && aToB.trib && bToA.odf && bToA.trib;
    result.push({
      key: `${p.circuitAId}|${p.circuitBId}`,
      a,
      b,
      similarity: p.similarity,
      checks,
      expectedANext,
      expectedBNext,
      allMatch: base && aToB.device && bToA.device,
      onlyDeviceSpelling: base && (!aToB.device || !bToA.device),
    });
  }
  return result;
}

/** Giá trị mới của bên ĐÍCH khi lấy bên NGUỒN làm chuẩn — tách hàm thuần để
 *  hiện xem trước đúng những gì sắp ghi, và để test. */
export function computeDeviceDeviceSync(source: DeviceSide, target: DeviceSide) {
  // Vị trí ODF (thiết bị) của đích = phần ODF trong "tiếp theo" của nguồn
  // (nguồn ghi rõ nó đi tới đâu); "Kết nối trực tiếp" nghĩa là 2 bên đấu thẳng
  // cùng 1 điểm -> đích dùng chung vị trí ODF của nguồn (đảo lại quy tắc của
  // buildCounterpartNextPosition). Nguồn không ghi được "tiếp theo" đúng dạng
  // thì giữ vị trí ODF hiện có của đích.
  const split = splitOdfDeviceStructure(source.next ?? "");
  const odf = split.matched ? split.odfPart ?? "" : "";
  const targetOwn = odf && textKey(odf) !== DIRECT ? odf : odf ? source.own : target.own;
  const targetNext = buildCounterpartNextPosition({
    counterpartOwnPosition: targetOwn,
    sourceOwnPosition: source.own,
    sourceDeviceName: source.deviceName,
    sourceTrib: source.trib,
  });
  return {
    name: source.name,
    interface_type: source.interfaceType,
    counterpart_text: source.counterpart,
    device_position_own: targetOwn || null,
    device_position_next: targetNext || null,
  };
}

/** Ghi lại "tiếp theo" của CẢ 2 bên bằng đúng giá trị theo công thức (ODF +
 *  Trib giữ nguyên vì đã khớp; tên thiết bị = tên thật trong Danh mục, ĐỦ tiền
 *  tố "ADN1." — người dùng 2026-12-26: "nếu thiếu tiền tố thì đưa về đúng có
 *  tiền tố rồi edit luôn cả 2 bên"). Chỉ bên nào chữ đang ghi khác mới ghi.
 *  Dùng cho cặp khớp đủ lẫn cặp chỉ lệch tên thiết bị (KHÔNG dùng cho cặp lệch
 *  ODF/Trib — cặp đó phải chọn bên đúng). */
export function deviceSpellingFixUpdates(d: DeviceDevicePairDetail): { circuitId: string; from: string | null; to: string }[] {
  const out: { circuitId: string; from: string | null; to: string }[] = [];
  if (d.expectedANext && (d.a.next ?? "").trim() !== d.expectedANext) out.push({ circuitId: d.a.circuitId, from: d.a.next, to: d.expectedANext });
  if (d.expectedBNext && (d.b.next ?? "").trim() !== d.expectedBNext) out.push({ circuitId: d.b.circuitId, from: d.b.next, to: d.expectedBNext });
  return out;
}

export function pairToLinkCandidate(d: DeviceDevicePairDetail): MirrorLinkCandidate {
  return {
    key: d.key,
    originId: d.a.circuitId,
    mirrorId: d.b.circuitId,
    label: `${d.a.deviceName ?? "?"} (${d.a.trib ?? "?"}) ↔ ${d.b.deviceName ?? "?"} (${d.b.trib ?? "?"}): ${d.a.name}`,
  };
}

/**
 * Liên kết 1 cặp: B.mirror_of_id = A (A là gốc — đúng chiều nút "Liên kết"
 * cũ). from = "a"/"b": đẩy dữ liệu bên đó sang bên kia TRƯỚC rồi mới liên kết;
 * "spelling": chỉ ghi lại tên thiết bị trong "tiếp theo" (deviceSpellingFixUpdates);
 * "none": chỉ liên kết (đã khớp đủ). Kiểm tra an toàn bằng ĐÚNG luật của liên
 * kết hàng loạt (lib/bulkMirrorLink.ts) trước khi ghi bất cứ gì.
 */
export async function syncAndLinkDeviceDevicePair(
  client: SupabaseClient,
  detail: DeviceDevicePairDetail,
  from: "a" | "b" | "spelling" | "none",
  existingLinks?: Awaited<ReturnType<typeof fetchExistingMirrorLinks>>
): Promise<void> {
  const existing = existingLinks ?? (await fetchExistingMirrorLinks(client));
  const plan = planBulkMirrorLinks([pairToLinkCandidate(detail)], existing);
  if (plan.skipped.length > 0) throw new Error(`Không liên kết được: ${plan.skipped[0].reason}.`);

  if (from === "a" || from === "b") {
    const source = from === "a" ? detail.a : detail.b;
    const target = from === "a" ? detail.b : detail.a;
    const { error } = await client.from("circuits").update(computeDeviceDeviceSync(source, target)).eq("id", target.circuitId);
    if (error) throw error;
  } else if ((from === "spelling" || from === "none") && (detail.allMatch || detail.onlyDeviceSpelling)) {
    for (const u of deviceSpellingFixUpdates(detail)) {
      const { error } = await client.from("circuits").update({ device_position_next: u.to }).eq("id", u.circuitId);
      if (error) throw error;
    }
  }
  const { data, error: linkErr } = await client
    .from("circuits")
    .update({ mirror_of_id: detail.a.circuitId })
    .eq("id", detail.b.circuitId)
    .is("mirror_of_id", null)
    .select("id");
  if (linkErr) throw linkErr;
  if (!data || data.length === 0) throw new Error("Luồng đầu kia vừa được liên kết ở nơi khác — tải lại trang để xem.");
}

/**
 * Hàng loạt cho các cặp "chỉ lệch cách ghi tên thiết bị" mà người dùng đã xác
 * nhận theo NHÓM (vd "PE#2" là "ADN1.PE#2-MX960"): ghi lại "tiếp theo" của bên
 * lệch bằng tên thật (ODF + Trib giữ nguyên) rồi liên kết. Dùng chung danh
 * sách liên kết đã đọc 1 lần cho cả lô (đã lọc trùng ở planBulkMirrorLinks).
 * Lô 10 lượt song song, lỗi từng cặp không dừng cả lô.
 */
export async function executeSpellingFixAndLink(
  client: SupabaseClient,
  detailsByKey: Map<string, DeviceDevicePairDetail>,
  eligible: MirrorLinkCandidate[],
  onProgress?: (done: number, total: number) => void,
  mode: "spelling" | "none" = "spelling"
): Promise<{ linkedKeys: string[]; failed: { candidate: MirrorLinkCandidate; message: string }[] }> {
  const existing = await fetchExistingMirrorLinks(client);
  const linkedKeys: string[] = [];
  const failed: { candidate: MirrorLinkCandidate; message: string }[] = [];
  const batchSize = 10;
  for (let i = 0; i < eligible.length; i += batchSize) {
    const batch = eligible.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map(async (c) => {
        const d = detailsByKey.get(c.key);
        if (!d) return { c, message: "không tìm thấy dữ liệu cặp" };
        try {
          await syncAndLinkDeviceDevicePair(client, d, mode, existing);
          return { c, message: null };
        } catch (e) {
          return { c, message: e instanceof Error ? e.message : String(e) };
        }
      })
    );
    for (const r of results) {
      if (r.message) failed.push({ candidate: r.c, message: r.message });
      else linkedKeys.push(r.c.key);
    }
    onProgress?.(Math.min(i + batchSize, eligible.length), eligible.length);
  }
  return { linkedKeys, failed };
}

/** Nhóm các cặp chỉ lệch tên thiết bị theo (tên đang ghi -> thiết bị thật),
 *  để người dùng xác nhận 1 lần cho cả nhóm thay vì từng cặp. */
export interface DeviceSpellingGroup {
  key: string;
  written: string;
  actual: string;
  /** Thiết bị khác cũng có thể là tên đang ghi — có giá trị thì phải kiểm tra thực tế. */
  ambiguousWith: string[];
  pairs: DeviceDevicePairDetail[];
}

export function groupDeviceSpelling(details: DeviceDevicePairDetail[]): DeviceSpellingGroup[] {
  const groups = new Map<string, DeviceSpellingGroup>();
  for (const d of details) {
    if (!d.onlyDeviceSpelling) continue;
    // Bên nào ghi lệch: "tiếp theo" của A lệch -> A ghi sai tên của B, và ngược lại.
    const parts: [string, string][] = [];
    const written = (c: DirectionCheck) => (c.missingDevicePart ? "(chỉ ghi ODF, chưa ghi tên thiết bị)" : c.writtenDevice ?? "?");
    if (!d.checks.aToB.device) parts.push([written(d.checks.aToB), d.b.deviceName ?? "?"]);
    if (!d.checks.bToA.device) parts.push([written(d.checks.bToA), d.a.deviceName ?? "?"]);
    const key = parts.map(([w, a]) => `${w}=>${a}`).join(" + ");
    const g = groups.get(key) ?? { key, written: parts.map((p) => p[0]).join(" + "), actual: parts.map((p) => p[1]).join(" + "), ambiguousWith: [], pairs: [] };
    for (const n of [...d.checks.aToB.ambiguousWith, ...d.checks.bToA.ambiguousWith]) if (!g.ambiguousWith.includes(n)) g.ambiguousWith.push(n);
    g.pairs.push(d);
    groups.set(key, g);
  }
  return [...groups.values()].sort((x, y) => y.pairs.length - x.pairs.length);
}

/**
 * Xóa CẢ 2 luồng của 1 cặp lệch số liệu (người dùng 2026-12-26: "tạm giữ hai
 * bên... hoặc xóa cả hai nếu trống hết"). Cùng quy trình an toàn với xóa luồng
 * ở Hồ sơ đấu nối: tra mirror trung kế TRƯỚC (FK cascade sẽ xóa theo), xóa,
 * rồi dọn ports.status/transit_links của mirror đó (lib/mirrorTrunkCircuits.ts).
 */
export async function deleteDeviceDevicePair(client: SupabaseClient, detail: DeviceDevicePairDetail): Promise<void> {
  const ids = [detail.a.circuitId, detail.b.circuitId];
  const mirrors = [...(await findMirrorTrunkCircuits(client, ids)).values()];
  const { error } = await client.from("circuits").delete().in("id", ids);
  if (error) throw error;
  if (mirrors.length > 0) await cleanupAfterMirrorCascade(client, mirrors);
}
