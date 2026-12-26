import { fetchDevices } from "@/lib/devices";
import { fetchDeviceCircuits, findDevicePositionConflicts, findDeviceOwnPositionDuplicates } from "@/lib/deviceCircuits";
import { fetchAllOdfPorts } from "@/lib/trunkPorts";
import { fetchNonConformingTransitLinks, findDivergentTransitGroups } from "@/lib/transitLinks";
import { fetchDevicePositionMap, findLibraryOwnPositionDuplicates } from "@/lib/devicePositionMap";
import { findTransitPositionMismatches } from "@/lib/transitPositionMismatches";
import { findDeviceCircuitLibraryMismatches } from "@/lib/devicePositionMismatches";
import { findFuzzyDuplicateDevices, fetchIgnoredDevicePairs } from "@/lib/deviceDedup";
import { findTrunkCircuitsMissingDeviceMirror } from "@/lib/reverseDeviceTrunkAudit";
import { findUnlinkedDeviceDevicePairs } from "@/lib/unlinkedMirrorPairs";
import { findAllDeviceTrunkPairs } from "@/lib/circuitPairSync";
import { fetchDeviceAliases } from "@/lib/deviceAliases";
import { buildDeviceDevicePairDetails } from "@/lib/deviceDevicePairDetail";
import type { Metadata } from "next";
import DataQualityClient from "@/components/data-quality/DataQualityClient";
import { createSupabaseServerClient } from "@/lib/supabase-server";

// Trang "Chất lượng dữ liệu" (yêu cầu người dùng 2026-07-29) — gộp 3 khung
// rà soát trước đây nằm rời rạc (Chuyển tiếp chưa chuẩn form mỗi rack/danh
// sách rack; thiết bị trùng gần đúng chưa từng có UI; xung đột vị trí ODF
// thiết bị trước đây chỉ hiện ở DeviceCircuitList.tsx) thành 1 nơi rà hàng
// ngày duy nhất. Bắt buộc force-dynamic như mọi trang đọc Supabase khác
// (xem app/odf-trunk/page.tsx) để không bị cache dữ liệu cũ.
export const dynamic = "force-dynamic";

// Tiêu đề tab trình duyệt theo đúng trang (yêu cầu người dùng 2026-08-08 —
// xem giải thích đầy đủ ở app/dashboard/page.tsx).
export const metadata: Metadata = { title: "Chất lượng dữ liệu" };

export default async function DataQualityPage() {
  const supabase = await createSupabaseServerClient();
  // fetchDeviceAliases (2026-12-26): bảng nhỏ, tải SONG SONG cùng lượt — cần để
  // so tên thiết bị ghi trong "Vị trí ODF (tiếp theo)" theo cách gõ đã ghi nhớ
  // (lib/deviceDevicePairDetail.ts), không làm trang chậm thêm 1 lượt chờ.
  const [devices, circuits, trunkPorts, ignoredPairs, devicePositionMap, deviceAliases] = await Promise.all([
    fetchDevices(supabase),
    fetchDeviceCircuits(supabase),
    fetchAllOdfPorts(supabase),
    fetchIgnoredDevicePairs(supabase),
    fetchDevicePositionMap(supabase),
    fetchDeviceAliases(supabase),
  ]);
  // fetchNonConformingTransitLinks/findUnlinkedMirrorPairs cần trunkPorts đã
  // tải xong (đối chiếu phần ODF bên trong) nên chờ riêng ở đợt 2 này. 3 việc
  // trong đợt 2 không phụ thuộc nhau nên chạy cùng lúc (2026-12-26).
  //
  // transitPositionMismatches: ô "Chuyển tiếp" ghi sai tọa độ ODF so với Vị trí
  // thiết bị đã xác nhận (yêu cầu người dùng 2026-08-02, phát hiện từ ca thật
  // ADN1.P2(2/1/2) — xem lib/transitPositionMismatches.ts).
  const [nonConformingTransit, transitPositionMismatches, trunkMissingDeviceItems] = await Promise.all([
    fetchNonConformingTransitLinks(supabase, trunkPorts),
    findTransitPositionMismatches(supabase, devicePositionMap),
    findTrunkCircuitsMissingDeviceMirror(supabase, { ports: trunkPorts, deviceCircuits: circuits }),
  ]);
  // Bước 4e (HSKT-dot-1-brief.md) — luồng có ≥2 port ghi "Chuyển tiếp" khác
  // nhau (thuần, không query thêm — trunkPorts đã có sẵn transitText/circuit
  // cho từng port). Xem lib/transitLinks.ts findDivergentTransitGroups().
  const divergentTransitGroups = findDivergentTransitGroups(trunkPorts);
  // So khớp ĐẦY ĐỦ từng cặp (tên, ODF 2 chiều, Trib, thiết bị, giao tiếp, đối
  // phương, thư viện) để người dùng quyết định ngay tại trang này — yêu cầu
  // 2026-12-26, xem lib/deviceDevicePairDetail.ts.
  const unlinkedDeviceDevicePairs = buildDeviceDevicePairDetails(
    findUnlinkedDeviceDevicePairs(circuits, devices),
    circuits,
    devicePositionMap,
    devices,
    deviceAliases
  );
  const dupCandidates = findFuzzyDuplicateDevices(devices, circuits, ignoredPairs);
  const positionConflicts = findDevicePositionConflicts(circuits);
  // 1 thiết bị có ≥2 Trib khác nhau nhưng cùng ra 1 vị trí ODF/DDF thật (đối
  // xứng ngược findDevicePositionConflicts — yêu cầu người dùng 2026-08-03).
  // Rà cả 2 nguồn: chính Hồ sơ đấu nối (circuits) VÀ dữ liệu cũ trong thư viện
  // Vị trí thiết bị (device_position_map — không có FK thật nên rà riêng).
  const ownPositionDuplicates = findDeviceOwnPositionDuplicates(circuits);
  const libraryOwnPositionDuplicates = findLibraryOwnPositionDuplicates(devicePositionMap);
  // Luồng ở Hồ sơ đấu nối (circuits.device_position_own) lệch tọa độ ODF so
  // với thư viện Vị trí thiết bị (yêu cầu người dùng 2026-08-03, phát hiện
  // qua ca thật ADN1.ADX — xem lib/devicePositionMismatches.ts).
  const deviceCircuitLibraryMismatches = findDeviceCircuitLibraryMismatches(circuits, devicePositionMap);
  // "Kiểm tra 01 luồng" đúng ánh xạ vật lý (yêu cầu người dùng 2026-08-02, sau
  // khi chỉ ra cách rà CŨ ở trên "không logic") — 1 lượt tính duy nhất cho CẢ
  // cặp chưa liên kết (thay dữ liệu cho tab mục 44, đồng bộ ĐỦ 3 điểm thay vì
  // chỉ tên) LẪN cặp đã liên kết nhưng lệch (tab mới, LOẠI 6) — xem
  // lib/circuitPairSync.ts.
  const allDeviceTrunkPairs = await findAllDeviceTrunkPairs(trunkPorts, circuits);
  const unlinkedPairDetails = allDeviceTrunkPairs.filter((p) => !p.isLinked);
  const mismatchedLinkedPairs = allDeviceTrunkPairs.filter(
    (p) => p.isLinked && (!p.nameMatch || p.ownPositionMatch === false || p.nextPositionMatch === false)
  );

  // Danh sách rack/thiết bị để chọn phạm vi hẹp cho nút "Quét & lấp đầy chỗ
  // trống" (yêu cầu người dùng 2026-08-02: "quét toàn bộ thì sẽ bị chồng lấp
  // đang đúng tự nhiên ở đâu nhập thêm vào thành sai... quét theo ODF trung
  // kế; quét theo ODF thiết bị ra; quét theo thiết bị") — trunkPorts đã tải
  // sẵn CẢ 2 domain (trunk lẫn device, xem lib/trunkPorts.ts), không cần tải
  // thêm gì.
  const trunkRackCodes = [...new Set(trunkPorts.filter((p) => p.rackDomain === "trunk").map((p) => p.rackCode))].sort();
  const deviceRackCodes = [...new Set(trunkPorts.filter((p) => p.rackDomain === "device").map((p) => p.rackCode))].sort();
  const deviceNames = devices.map((d) => d.name).sort();
  // Thiết bị chưa gán Lĩnh vực (yêu cầu người dùng 2026-08-18, xem
  // UncategorizedDevicesPanel trong DataQualityClient.tsx để biết lý do).
  const devicesWithoutCategory = devices.filter((d) => !d.category).map((d) => d.name).sort();

  return (
    <div>
      <h1 className="text-2xl font-bold text-primary-800">Chất lượng dữ liệu</h1>
      <p className="mt-1 text-slate-500">
        Nơi rà soát tập trung — trước đây các cảnh báo này nằm rời rạc ở từng trang, phải vào từng nơi mới thấy.
      </p>

      <div className="mt-6">
        <DataQualityClient
          transitItems={nonConformingTransit}
          dupCandidates={dupCandidates}
          positionConflicts={positionConflicts}
          trunkMissingDeviceItems={trunkMissingDeviceItems}
          unlinkedDeviceDevicePairs={unlinkedDeviceDevicePairs}
          transitPositionMismatches={transitPositionMismatches}
          deviceCircuitLibraryMismatches={deviceCircuitLibraryMismatches}
          ownPositionDuplicates={ownPositionDuplicates}
          libraryOwnPositionDuplicates={libraryOwnPositionDuplicates}
          unlinkedPairDetails={unlinkedPairDetails}
          mismatchedLinkedPairs={mismatchedLinkedPairs}
          divergentTransitGroups={divergentTransitGroups}
          devicesWithoutCategory={devicesWithoutCategory}
          trunkRackCodes={trunkRackCodes}
          deviceRackCodes={deviceRackCodes}
          deviceNames={deviceNames}
        />
      </div>
    </div>
  );
}
