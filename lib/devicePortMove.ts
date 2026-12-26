import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeDeviceNameKey, normalizeDevicePositionKey } from "@/lib/deviceNotes";
import { splitOdfDeviceStructure, combinePositionNext } from "@/lib/parsers/transit-text";
import { buildCounterpartNextPosition } from "@/lib/deviceDeviceSync";
import { writeTransitForPorts } from "@/lib/transitLinks";
import type { DeviceCircuitRow } from "@/lib/deviceCircuits";
import type { TrunkPortRow } from "@/lib/trunkPorts";
import type { DevicePositionMapRow } from "@/lib/devicePositionMap";

// ============================================================================
// "Chuyển port" bên Hồ sơ đấu nối (yêu cầu người dùng 2026-12-17) — đối xứng
// tính năng "Chuyển tuyến" đã có bên ODF trung kế (PortTable.tsx
// confirmMove()), nhưng chiều ngược lại:
//
//   - "Chuyển tuyến" (trung kế): luồng dời sang PORT ODF TRUNG KẾ khác, phía
//     thiết bị giữ nguyên.
//   - "Chuyển port" (ở đây): luồng dời sang CỔNG KHÁC — trên chính thiết bị
//     đó (đổi Trib, vd ADN1.IDC#2 2/0/2 -> 1/0/1) HOẶC trên 1 THIẾT BỊ KHÁC
//     (vd ADN1.IDC#2 2/0/2 -> ADN1.IDC#1 1/0/1, người dùng bổ sung cùng ngày).
//     Sợi nhảy từ ODF thiết bị được cắm lại sang cổng mới, nên "Vị trí ODF
//     (thiết bị)" và "Vị trí ODF (tiếp theo)"/đầu xa GIỮ NGUYÊN.
//
// Ca thật người dùng đưa: "10GE GS mạng VNPT-IT - AĐN1.IDC#2 (2/0/2)", ODF
// 5/9 (17,18) -> đổi sang cổng 1/0/1. Trước đây KHÔNG có đường nào làm việc
// này trọn vẹn: form "Sửa" CHẶN lưu khi luồng đã liên kết mà Trib đổi (mục
// 52, cố ý — để tránh âm thầm ghi đè sai bên kia), và form Sửa không cho đổi
// thiết bị, nên phải gỡ liên kết, xóa/tạo lại, sửa tay từng nơi.
//
// Đổi cổng phải kéo theo đúng 4 nơi đang ghi "<thiết bị> (<Trib cũ>)":
//   1. Chính luồng thiết bị: trib_text (+ device_id nếu đổi thiết bị) + Tên
//      luồng (thay "IDC#2 (2/0/2)" -> "IDC#1 (1/0/1)").
//   2. Thư viện vị trí thiết bị (device_position_map): dòng (thiết bị cũ, Trib
//      cũ) -> (thiết bị mới, Trib mới), ODF giữ nguyên.
//   3. "Chuyển tiếp" bên ODF trung kế (transit_links.raw_text) đang trỏ tới
//      "<ODF> - <thiết bị cũ> (<Trib cũ>)" -> thay thiết bị/Trib; luồng trung
//      kế đã liên kết (mirror_of_id) đổi luôn Tên.
//   4. "Vị trí ODF (tiếp theo)" của luồng THIẾT BỊ KHÁC đang trỏ tới
//      "<ODF> - <thiết bị cũ> (<Trib cũ>)" (cặp thiết bị-thiết bị) -> thay
//      thiết bị/Trib; luồng đã liên kết đổi luôn Tên.
//
// Chia 2 bước: planDevicePortMove() (THUẦN, không gọi DB — để UI hiện trước
// đầy đủ "sẽ đổi những gì" cho người dùng xem) và applyDevicePortMove() (ghi
// thật đúng theo kế hoạch đã xem).
// ============================================================================

export interface LibraryInsertRow {
  device_name: string;
  device_position: string;
  odf_position: string;
}

export interface TrunkTransitChange {
  /** null khi port trống (chỉ có Chuyển tiếp, chưa có luồng). */
  circuitId: string | null;
  circuitName: string | null;
  rackCode: string;
  portNumbers: number[];
  portIds: string[];
  oldTransit: string | null;
  /** null = không đổi Chuyển tiếp (chỉ đổi tên — luồng đã liên kết nhưng
   *  Chuyển tiếp không ghi đúng dạng để thay an toàn). */
  newTransit: string | null;
  /** null = giữ nguyên tên. */
  renameTo: string | null;
  linked: boolean;
}

export interface DeviceNextChange {
  circuitId: string;
  circuitName: string;
  deviceName: string | null;
  tribText: string | null;
  oldNext: string | null;
  /** null = không đổi "Vị trí ODF (tiếp theo)". */
  newNext: string | null;
  renameTo: string | null;
  linked: boolean;
}

export interface DevicePortMovePlan {
  circuitId: string;
  oldDeviceName: string;
  /** Thiết bị đích — trùng thiết bị cũ khi chỉ đổi Trib. */
  newDeviceId: string | null;
  newDeviceName: string;
  deviceChanged: boolean;
  oldTrib: string;
  newTrib: string;
  oldName: string;
  newName: string;
  library: {
    /** Dòng thư viện (thiết bị cũ, Trib CŨ) — đổi sang (thiết bị mới, Trib mới). */
    updateRows: DevicePositionMapRow[];
    /** Dòng thư viện (thiết bị mới, Trib MỚI) đã có sẵn với ODF KHÁC — cổng
     *  mới trước đây ra ODF khác, nay cổng đó đã cắm sang ODF của luồng này
     *  nên dòng cũ thành sai, phải xóa (1 Trib chỉ có đúng 1 cách ra). */
    deleteRows: DevicePositionMapRow[];
    /** Thư viện chưa có dòng nào cho Trib cũ -> thêm dòng mới cho Trib mới. */
    insertRow: LibraryInsertRow | null;
  };
  trunkChanges: TrunkTransitChange[];
  deviceChanges: DeviceNextChange[];
}

export type PlanResult = { ok: true; plan: DevicePortMovePlan } | { ok: false; error: string };

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const STATION_PREFIX = /^(A[DĐ]N1\.\s*)/i;

// Ghi tên thiết bị MỚI theo đúng "kiểu viết" tên cũ đang có ở chỗ đó: chỗ cũ
// có tiền tố trạm ("AĐN1."/"ADN1.") thì giữ đúng tiền tố đó, chỗ cũ viết trơn
// ("IDC#2" — vd trong "Vị trí ODF (tiếp theo)") thì viết trơn. Tránh làm lệch
// cách viết sẵn có ở từng nơi (cùng tinh thần applyLibraryOdfChangeToCircuits
// chỉ thay đúng phần cần đổi).
export function restyleDeviceName(writtenOld: string, newDeviceName: string): string {
  const prefix = writtenOld.trim().match(STATION_PREFIX)?.[1] ?? "";
  const newBare = newDeviceName.trim().replace(STATION_PREFIX, "");
  return prefix + newBare;
}

// Tìm đoạn TÊN THIẾT BỊ đứng ngay trước vị trí `endIdx` trong `name` (so qua
// khóa chuẩn hóa, nên "AĐN1.IDC#2 " khớp thiết bị "ADN1.IDC#2"). Trả về vị
// trí bắt đầu (đã bỏ khoảng trắng đầu) — lấy đoạn DÀI NHẤT khớp để gồm cả
// tiền tố trạm nếu có. null nếu không có đoạn nào khớp đúng tên thiết bị.
function findDeviceTokenStart(name: string, endIdx: number, deviceKey: string): number | null {
  for (let k = 0; k < endIdx; k++) {
    if (normalizeDeviceNameKey(name.slice(k, endIdx)) === deviceKey) {
      let start = k;
      while (start < endIdx && /\s/.test(name[start])) start++;
      return start;
    }
  }
  return null;
}

// Gợi ý Tên luồng mới: thay "(Trib cũ)" đứng NGAY SAU tên thiết bị — và nếu
// đổi sang thiết bị khác thì thay luôn tên thiết bị đứng trước nó (vd
// "... - AĐN1.IDC#2 (2/0/2)" -> "... - AĐN1.IDC#1 (1/0/1)"). Chỉ thay chỗ
// đứng ngay sau tên thiết bị vì tên luồng thường ghi CẢ 2 đầu (vd "AĐN1.P2
// (1/1/1) - AĐN1.IDC#2 (1/1/1)"), trùng số Trib ở 2 thiết bị khác nhau là có
// thật, thay mù quáng sẽ đổi nhầm đầu bên kia.
// Trả null nếu không tìm được chỗ nào chắc chắn — người dùng tự sửa tên tay.
export function suggestRenamedCircuitName(
  name: string,
  oldDeviceName: string,
  oldTrib: string,
  newTrib: string,
  newDeviceName?: string | null
): string | null {
  const oldT = oldTrib.trim();
  const newT = newTrib.trim();
  if (!oldT || !newT) return null;
  const deviceKey = normalizeDeviceNameKey(oldDeviceName);
  const deviceChanged = !!newDeviceName && normalizeDeviceNameKey(newDeviceName) !== deviceKey;

  const parenPattern = new RegExp(`\\(\\s*${escapeRegExp(oldT)}\\s*\\)`, "g");
  const matches = [...name.matchAll(parenPattern)];
  // Chỗ nào có tên thiết bị đứng ngay trước "(Trib)" — so qua khóa chuẩn
  // hóa (AĐN1/ADN1, hoa/thường, khoảng trắng) để không lệch cách viết.
  const nearDevice = matches.filter((m) => !!deviceKey && normalizeDeviceNameKey(name.slice(0, m.index ?? 0)).endsWith(deviceKey));

  if (deviceChanged) {
    // Đổi thiết bị: BẮT BUỘC tìm được đúng chỗ "<thiết bị cũ> (<Trib cũ>)" —
    // không thì không đoán (tên mới mà vẫn ghi thiết bị cũ còn tệ hơn để
    // người dùng tự gõ).
    let out = "";
    let last = 0;
    let replaced = 0;
    for (const m of nearDevice) {
      const idx = m.index ?? 0;
      const start = findDeviceTokenStart(name, idx, deviceKey);
      if (start === null) continue;
      const token = name.slice(start, idx);
      const trailing = token.match(/\s*$/)?.[0] ?? "";
      out += name.slice(last, start) + restyleDeviceName(token, newDeviceName!) + trailing + `(${newT})`;
      last = idx + m[0].length;
      replaced++;
    }
    return replaced > 0 ? out + name.slice(last) : null;
  }

  if (matches.length > 0) {
    const targets = nearDevice.length > 0 ? nearDevice : matches.length === 1 ? matches : [];
    if (targets.length === 0) return null;
    let out = "";
    let last = 0;
    for (const m of targets) {
      const idx = m.index ?? 0;
      out += name.slice(last, idx) + `(${newT})`;
      last = idx + m[0].length;
    }
    return out + name.slice(last);
  }

  // Không có dạng "(Trib)" — thử Trib đứng trơn, CHỈ khi xuất hiện đúng 1
  // lần (không dính liền chữ/số/"/" 2 bên, tránh thay nhầm 1 phần số khác).
  const barePattern = new RegExp(`(?<![A-Za-z0-9/])${escapeRegExp(oldT)}(?![A-Za-z0-9/])`, "g");
  const bare = [...name.matchAll(barePattern)];
  if (bare.length !== 1) return null;
  const idx = bare[0].index ?? 0;
  return name.slice(0, idx) + newT + name.slice(idx + bare[0][0].length);
}

// Cùng 1 thiết bị + cùng Trib (so qua khóa chuẩn hóa — "AĐN1.IDC#2" khớp
// "ADN1.IDC#2" khớp "IDC#2"; "2/0/2" khớp " 2/0/2 ").
function sameDeviceTrib(deviceKey: string, tribKey: string, otherDevice: string | null | undefined, otherTrib: string | null | undefined): boolean {
  if (!otherDevice || !otherTrib) return false;
  return normalizeDeviceNameKey(otherDevice) === deviceKey && normalizeDevicePositionKey(otherTrib) === tribKey;
}

export function planDevicePortMove(params: {
  circuit: DeviceCircuitRow;
  /** Thiết bị đích; null/undefined = giữ thiết bị hiện tại (chỉ đổi Trib). */
  newDevice?: { id: string; name: string } | null;
  newTrib: string;
  newName: string;
  circuits: DeviceCircuitRow[];
  trunkPorts: TrunkPortRow[];
  devicePositionMap: DevicePositionMapRow[];
}): PlanResult {
  const { circuit: c, circuits, trunkPorts, devicePositionMap } = params;
  const newTrib = params.newTrib.trim();
  const newName = params.newName.trim();
  const oldTrib = (c.tribText ?? "").trim();
  const oldName = c.name;

  if (!c.deviceName) return { ok: false, error: "Luồng này chưa xác định thiết bị — chuẩn hóa thiết bị trước khi chuyển port." };
  if (!oldTrib) return { ok: false, error: 'Luồng này chưa có Trib — dùng "Sửa" để nhập Trib, không cần chuyển port.' };
  if (!newTrib) return { ok: false, error: "Nhập Trib (port) mới trên thiết bị." };
  if (!newName) return { ok: false, error: "Tên luồng mới không được để trống." };

  const oldDeviceKey = normalizeDeviceNameKey(c.deviceName);
  const newDeviceName = params.newDevice?.name ?? c.deviceName;
  const newDeviceId = params.newDevice?.id ?? c.deviceId;
  const newDeviceKey = normalizeDeviceNameKey(newDeviceName);
  const deviceChanged = newDeviceKey !== oldDeviceKey;
  const oldKey = normalizeDevicePositionKey(oldTrib);
  const newKey = normalizeDevicePositionKey(newTrib);
  if (!deviceChanged && oldKey === newKey) return { ok: false, error: "Thiết bị và Trib mới trùng hiện tại — không có gì để chuyển." };

  // Đổi kiểu viết tên thiết bị ở 1 chỗ đang ghi tên thiết bị CŨ.
  // Chữ thiết bị trong "Chuyển tiếp"/"Vị trí ODF (tiếp theo)" luôn ghi ĐÚNG tên
  // trong Danh mục (có tiền tố "ADN1.") — chuẩn từ 2026-12-26 (xem
  // buildCounterpartNextPosition). Tên LUỒNG vẫn giữ kiểu viết sẵn có
  // (restyleDeviceName ở suggestRenamedCircuitName).
  const deviceTextFor = (_writtenOld: string) => newDeviceName;

  // 1 Trib = 1 cổng vật lý = đúng 1 luồng (cùng quy tắc findDuplicateDeviceTrib
  // ở DeviceCircuitList.tsx). Cổng mới đang có luồng khác thì phải xử lý
  // luồng đó trước (xóa, hoặc chuyển nó đi chỗ khác) — không tự đè.
  const occupant = circuits.find(
    (o) =>
      o.id !== c.id &&
      ((newDeviceId && o.deviceId === newDeviceId) || (!newDeviceId && !!o.deviceName && normalizeDeviceNameKey(o.deviceName) === newDeviceKey)) &&
      normalizeDevicePositionKey(o.tribText ?? "") === newKey
  );
  if (occupant) {
    return {
      ok: false,
      error: `Cổng "${newTrib}" của ${newDeviceName} đang có luồng khác: "${occupant.name}". Xóa hoặc chuyển luồng đó đi trước, rồi mới chuyển port luồng này sang.`,
    };
  }

  // --- 2. Thư viện vị trí thiết bị ---
  const libOld = devicePositionMap.filter((m) => sameDeviceTrib(oldDeviceKey, oldKey, m.deviceName, m.devicePosition));
  const libNew = devicePositionMap.filter((m) => sameDeviceTrib(newDeviceKey, newKey, m.deviceName, m.devicePosition));
  const ownPosition = (c.devicePositionOwn ?? "").trim();
  // ODF mà cổng mới sẽ ra = ODF hiện tại của luồng (giữ nguyên). Dòng thư
  // viện của Trib mới đã ghi ĐÚNG ODF đó thì không cần xóa (chỉ là trùng).
  const targetOdfKey = normalizeDevicePositionKey(ownPosition || libOld[0]?.odfPosition || "");
  const libNewWrong = libNew.filter((m) => normalizeDevicePositionKey(m.odfPosition ?? "") !== targetOdfKey);
  const libNewSame = libNew.filter((m) => normalizeDevicePositionKey(m.odfPosition ?? "") === targetOdfKey);
  let updateRows = libOld;
  let deleteRows = libNewWrong;
  let insertRow: LibraryInsertRow | null = null;
  if (libNewSame.length > 0) {
    // Thư viện đã có sẵn đúng dòng (thiết bị mới, Trib mới, ODF này) -> dòng
    // Trib cũ thành thừa: xóa thay vì đổi (đổi sẽ tạo 2 dòng trùng hệt nhau).
    updateRows = [];
    deleteRows = [...libNewWrong, ...libOld];
  } else if (libOld.length === 0 && ownPosition) {
    // Cùng quy tắc maybeGrowLibrary (DeviceCircuitList.tsx): thư viện ghi cả
    // "Kết nối trực tiếp" như 1 cách ra hợp lệ của 1 Trib.
    insertRow = { device_name: newDeviceName, device_position: newTrib, odf_position: ownPosition };
  }

  // --- 3. "Chuyển tiếp" bên ODF trung kế ---
  // Gom theo luồng (2 sợi Tx/Rx cùng 1 luồng ghi chung 1 giá trị — xem
  // writeTransitForPorts); port chưa có luồng thì mỗi port 1 nhóm riêng.
  const trunkGroups = new Map<string, TrunkTransitChange>();
  const isLinkedToThis = (otherId: string, otherMirrorOfId: string | null) => otherMirrorOfId === c.id || c.mirrorOfId === otherId;
  for (const p of trunkPorts) {
    if (!p.transitText) continue;
    const split = splitOdfDeviceStructure(p.transitText);
    if (!split.matched || !sameDeviceTrib(oldDeviceKey, oldKey, split.deviceName, split.port)) continue;
    const newTransit = `${split.odfPart} - ${deviceTextFor(split.deviceName ?? "")} (${newTrib})`;
    const key = p.circuit ? `c:${p.circuit.id}|${p.transitText}` : `p:${p.portId}`;
    const g = trunkGroups.get(key);
    if (g) {
      g.portIds.push(p.portId);
      g.portNumbers.push(p.portNumber);
      continue;
    }
    const linked = p.circuit ? isLinkedToThis(p.circuit.id, p.circuit.mirrorOfId) : false;
    const shouldRename = !!p.circuit && (linked || p.circuit.name.trim() === oldName.trim()) && p.circuit.name.trim() !== newName;
    trunkGroups.set(key, {
      circuitId: p.circuit?.id ?? null,
      circuitName: p.circuit?.name ?? null,
      rackCode: p.rackCode,
      portNumbers: [p.portNumber],
      portIds: [p.portId],
      oldTransit: p.transitText,
      newTransit,
      renameTo: shouldRename ? newName : null,
      linked,
    });
  }
  // Luồng trung kế ĐÃ liên kết nhưng Chuyển tiếp không ghi đúng dạng "<ODF>
  // - <thiết bị> (<Trib cũ>)" (trống/dạng cũ) — vẫn phải đổi TÊN cho khớp
  // (cùng cơ chế tự đồng bộ tên đã có ở saveEdit()), không động Chuyển tiếp.
  const coveredTrunkCircuits = new Set([...trunkGroups.values()].map((g) => g.circuitId).filter(Boolean));
  const linkedTrunk = new Map<string, TrunkTransitChange>();
  for (const p of trunkPorts) {
    if (!p.circuit || coveredTrunkCircuits.has(p.circuit.id)) continue;
    if (!isLinkedToThis(p.circuit.id, p.circuit.mirrorOfId)) continue;
    const g = linkedTrunk.get(p.circuit.id);
    if (g) {
      g.portIds.push(p.portId);
      g.portNumbers.push(p.portNumber);
      continue;
    }
    linkedTrunk.set(p.circuit.id, {
      circuitId: p.circuit.id,
      circuitName: p.circuit.name,
      rackCode: p.rackCode,
      portNumbers: [p.portNumber],
      portIds: [p.portId],
      oldTransit: p.transitText,
      newTransit: null,
      renameTo: p.circuit.name.trim() !== newName ? newName : null,
      linked: true,
    });
  }
  const trunkChanges = [...trunkGroups.values(), ...[...linkedTrunk.values()].filter((g) => g.renameTo)];
  for (const g of trunkChanges) g.portNumbers.sort((a, b) => a - b);

  // --- 4. "Vị trí ODF (tiếp theo)" của luồng thiết bị KHÁC ---
  const deviceChanges: DeviceNextChange[] = [];
  for (const o of circuits) {
    if (o.id === c.id) continue;
    const linked = isLinkedToThis(o.id, o.mirrorOfId);
    const split = o.devicePositionNext ? splitOdfDeviceStructure(o.devicePositionNext) : null;
    const textMatch = !!split?.matched && sameDeviceTrib(oldDeviceKey, oldKey, split.deviceName, split.port);
    if (!textMatch && !linked) continue;
    let newNext: string | null = null;
    if (textMatch && split) {
      newNext = combinePositionNext(split.odfPart ?? "", deviceTextFor(split.deviceName ?? ""), newTrib);
    } else if (linked) {
      // Cặp thiết bị-thiết bị đã liên kết nhưng "next" không ghi đúng dạng —
      // dựng lại theo ĐÚNG công thức dùng khi tạo/tự đồng bộ mirror.
      const rebuilt = buildCounterpartNextPosition({
        counterpartOwnPosition: o.devicePositionOwn,
        sourceOwnPosition: c.devicePositionOwn,
        sourceDeviceName: newDeviceName,
        sourceTrib: newTrib,
      });
      newNext = rebuilt && rebuilt !== (o.devicePositionNext ?? "") ? rebuilt : null;
    }
    const shouldRename = (linked || o.name.trim() === oldName.trim()) && o.name.trim() !== newName;
    if (!newNext && !shouldRename) continue;
    deviceChanges.push({
      circuitId: o.id,
      circuitName: o.name,
      deviceName: o.deviceName,
      tribText: o.tribText,
      oldNext: o.devicePositionNext,
      newNext,
      renameTo: shouldRename ? newName : null,
      linked,
    });
  }

  return {
    ok: true,
    plan: {
      circuitId: c.id,
      oldDeviceName: c.deviceName,
      newDeviceId: newDeviceId ?? null,
      newDeviceName,
      deviceChanged,
      oldTrib,
      newTrib,
      oldName,
      newName,
      library: { updateRows, deleteRows, insertRow },
      trunkChanges,
      deviceChanges,
    },
  };
}

export interface ApplyResult {
  /** Lỗi ở các bước SAU bước 1 (luồng chính đã đổi xong) — báo để người dùng
   *  tự rà lại đúng chỗ, không rollback (cùng cách xử lý "lưu xong, bước
   *  phụ lỗi" ở saveEdit()). */
  warnings: string[];
}

export async function applyDevicePortMove(client: SupabaseClient, plan: DevicePortMovePlan): Promise<ApplyResult> {
  const warnings: string[] = [];
  const errText = (e: unknown) =>
    e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);

  // Bước 1 — luồng chính. Lỗi ở đây thì DỪNG hẳn (chưa đổi gì cả).
  const mainUpdate: Record<string, string> = { trib_text: plan.newTrib, name: plan.newName };
  if (plan.deviceChanged && plan.newDeviceId) mainUpdate.device_id = plan.newDeviceId;
  const { error: mainErr } = await client.from("circuits").update(mainUpdate).eq("id", plan.circuitId);
  if (mainErr) throw mainErr;

  // Bước 2 — thư viện.
  try {
    const { updateRows, deleteRows, insertRow } = plan.library;
    if (deleteRows.length > 0) {
      const { error } = await client.from("device_position_map").delete().in("id", deleteRows.map((r) => r.id));
      if (error) throw error;
    }
    if (updateRows.length > 0) {
      // Chỉ ghi lại device_name khi ĐỔI thiết bị — chỉ đổi Trib thì giữ
      // nguyên cách viết tên đang có trong thư viện.
      const libUpdate: Record<string, string> = { device_position: plan.newTrib };
      if (plan.deviceChanged) libUpdate.device_name = plan.newDeviceName;
      const { error } = await client.from("device_position_map").update(libUpdate).in("id", updateRows.map((r) => r.id));
      if (error) throw error;
    }
    if (insertRow) {
      const { error } = await client.from("device_position_map").insert(insertRow);
      if (error) throw error;
    }
  } catch (e) {
    warnings.push(`Cập nhật Thư viện vị trí thiết bị thất bại: ${errText(e)}`);
  }

  // Bước 3 — Chuyển tiếp + tên bên ODF trung kế.
  for (const g of plan.trunkChanges) {
    const where = `${g.rackCode} port ${g.portNumbers.join(",")}`;
    try {
      if (g.newTransit) {
        const r = await writeTransitForPorts(client, g.portIds, g.newTransit);
        if (r.status === "protected") {
          warnings.push(`${where}: Tx/Rx đang ghi 2 "Chuyển tiếp" khác nhau (luồng khuếch đại/DWDM) — không tự ghi đè, sửa tay nếu cần.`);
        }
      }
      if (g.renameTo && g.circuitId) {
        const { error } = await client.from("circuits").update({ name: g.renameTo }).eq("id", g.circuitId);
        if (error) throw error;
      }
    } catch (e) {
      warnings.push(`${where}: cập nhật thất bại — ${errText(e)}`);
    }
  }

  // Bước 4 — "Vị trí ODF (tiếp theo)" + tên luồng thiết bị khác.
  for (const d of plan.deviceChanges) {
    const update: Record<string, string> = {};
    if (d.newNext) update.device_position_next = d.newNext;
    if (d.renameTo) update.name = d.renameTo;
    if (Object.keys(update).length === 0) continue;
    const { error } = await client.from("circuits").update(update).eq("id", d.circuitId);
    if (error) warnings.push(`Luồng "${d.circuitName}" (${d.deviceName ?? "?"}): cập nhật thất bại — ${errText(error)}`);
  }

  return { warnings };
}
