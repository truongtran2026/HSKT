// Xóa ĐỐI XỨNG cặp luồng thiết bị-thiết bị đã liên kết (yêu cầu người dùng
// 2026-12-26, public/so-do-lien-ket.html mục L2). Cặp thiết bị-thiết bị nối qua
// `mirror_of_id` của luồng B trỏ về luồng gốc A:
//   - xóa A -> B tự xóa theo ở tầng CSDL (FK `on delete cascade`) — đã đúng;
//   - xóa B -> A KHÔNG bị xóa (cascade chỉ đi 1 chiều), người dùng phải tự
//     sang đầu kia xóa tay — đúng điều người dùng phàn nàn.
// Bên ODF trung kế đã xóa đối xứng từ architecture.md mục 100 (deleteGroup
// xóa luôn `mirrorOfId`); hàm này cho Hồ sơ đấu nối làm giống vậy: tìm các
// luồng GỐC (thiết bị) của những luồng sắp xóa để xóa kèm.

export interface MirrorAwareCircuit {
  id: string;
  name: string;
  deviceName: string | null;
  tribText: string | null;
  mirrorOfId: string | null;
}

/**
 * Luồng gốc (thuộc `circuits` — danh sách luồng THIẾT BỊ) của các luồng sắp
 * xóa, CHƯA nằm trong danh sách xóa. Luồng gốc không có trong `circuits` (vd
 * là luồng trung kế) thì bỏ qua — quy ước cặp thiết bị-trung kế đặt
 * mirror_of_id ở bên trung kế nên trường hợp đó không xảy ra ở đây.
 */
export function deviceMirrorOriginsToDelete<T extends MirrorAwareCircuit>(idsToDelete: string[], circuits: T[]): T[] {
  const deleting = new Set(idsToDelete);
  const byId = new Map(circuits.map((c) => [c.id, c]));
  const origins = new Map<string, T>();
  for (const id of idsToDelete) {
    const originId = byId.get(id)?.mirrorOfId;
    if (!originId || deleting.has(originId)) continue;
    const origin = byId.get(originId);
    if (origin) origins.set(origin.id, origin);
  }
  return [...origins.values()];
}
