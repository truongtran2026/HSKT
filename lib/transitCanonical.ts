import { matchTrunkPosition, formatCanonicalOdfPosition, type TrunkPortRow } from "@/lib/trunkPorts";

// ============================================================================
// Chuẩn hóa chữ "Chuyển tiếp" bên ODF trung kế về ĐÚNG 1 dạng (yêu cầu người
// dùng 2026-12-26: "157 cặp luồng khớp vị trí ODF nhưng chưa liên kết hầu như
// là bị sai lệch ODF tí do vị trí chuyển tiếp bên trung kế chưa được chuẩn hóa...
// hãy chuẩn hóa lại các ODF thành 'ODF 7/15 (01,02)' thay vì 'ODF7/15/1,2'").
//
// Dạng chuẩn:  "ODF x/y (a,b) - <Tên thiết bị đúng Danh mục> (<Trib>)"
//          hoặc "ODF x/y (a,b)" (chỉ trỏ thẳng port — cặp trung kế-trung kế).
//
// Rà dữ liệu thật: ngoài cách ghi tọa độ ("ODF7/15/1,2", "ODF5/1/(15,16)"),
// còn các kiểu làm hỏng việc tách chuỗi -> không đối chiếu được 2 bên:
//   - thiếu dấu cách quanh "-": "ODF7/7(21,22) -ADN1.PE2 (4/3/0)", "ODF 7/10/43,44- ADN1.FW02(5/2/1)"
//   - ghi NGƯỢC thứ tự: "ADN1.P2 (et-12/0/2) - ODF 7/14/5,6"
// Chỉ đổi khi tọa độ ODF khớp ĐÚNG 1 rack thật + port có thật
// (matchTrunkPosition) — không khớp thì giữ nguyên toàn bộ chữ (không đoán).
// Trib giữ NGUYÊN chữ đang ghi (đó là cách gọi cổng của từng loại thiết bị).
// ============================================================================

// Phần tọa độ ODF chỉ gồm chữ "ODF", số, khoảng trắng và / ( ) , . — không
// bao giờ chứa "-" hay chữ cái khác, nên tách được dù thiếu dấu cách.
const ODF_PART = "ODF[\\s\\d/().,]*\\d[\\s)]*";
const ODF_FIRST = new RegExp(`^\\s*(${ODF_PART})\\s*-\\s*(\\S.*?)\\s*\\(([^()]+)\\)\\s*$`, "i");
const DEVICE_FIRST = new RegExp(`^\\s*(\\S.*?)\\s*\\(([^()]+)\\)\\s*-\\s*(${ODF_PART})\\s*$`, "i");
const BARE_ODF = new RegExp(`^\\s*(${ODF_PART})\\s*$`, "i");

export interface TransitParts {
  odf: string;
  device: string | null;
  trib: string | null;
}

/** Tách "Chuyển tiếp" theo cả 3 kiểu ghi gặp trong dữ liệu thật. null = không phải dạng ODF + thiết bị. */
export function parseTransitLoose(raw: string): TransitParts | null {
  let m = raw.match(ODF_FIRST);
  if (m) return { odf: m[1].trim(), device: m[2].trim(), trib: m[3].trim() };
  m = raw.match(DEVICE_FIRST);
  if (m) return { odf: m[3].trim(), device: m[1].trim(), trib: m[2].trim() };
  m = raw.match(BARE_ODF);
  if (m) return { odf: m[1].trim(), device: null, trib: null };
  return null;
}

/**
 * Chữ "Chuyển tiếp" đã chuẩn hóa, hoặc null nếu không cần/không nên đổi.
 * `canonicalDevice`: trả tên thiết bị đúng Danh mục cho 1 tên đang ghi (null =
 * không chắc chắn -> giữ nguyên tên đang ghi).
 */
export function canonicalizeTransitText(
  raw: string,
  trunkPorts: TrunkPortRow[],
  canonicalDevice: (written: string) => string | null
): string | null {
  const parts = parseTransitLoose(raw);
  if (!parts) return null;
  // Tọa độ không khớp rack/port thật -> giữ NGUYÊN chữ ODF đang ghi (không
  // đoán), nhưng vẫn sửa tên thiết bị nếu chắc chắn.
  const odf = formatCanonicalOdfPosition(matchTrunkPosition(parts.odf, trunkPorts)) ?? parts.odf;
  const out = parts.device ? `${odf} - ${canonicalDevice(parts.device) ?? parts.device} (${parts.trib})` : odf;
  return out === raw ? null : out;
}

/**
 * Khóa so Trib KHOAN DUNG cách ghi (người dùng 2026-12-26: các cặp lệch Trib
 * thực ra cùng cổng): bỏ tiền tố loại cổng Juniper/Cisco ("et-", "xe-",
 * "ge-"...) và coi "-" với "/" là như nhau ("1-19-4" = "1/19/4", "et-3/3/0" =
 * "3/3/0"). KHÔNG coi "S24-9" là "1/24/9" (khác hệ ký hiệu thật, xem
 * lib/circuitPairSync.ts) — chữ "S" vẫn giữ lại nên 2 khóa khác nhau.
 */
export function tribCompareKey(trib: string | null | undefined): string {
  return (trib ?? "")
    .trim()
    .toLowerCase()
    .replace(/^(et|xe|ge|fe|ae|te|gi|hu)-/, "")
    .replace(/\s+/g, "")
    .replace(/-/g, "/");
}
