import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPages } from "@/lib/fetchAllPages";

// ============================================================================
// Liên kết HÀNG LOẠT các cặp luồng "khớp nhưng chưa liên kết" (yêu cầu người
// dùng 2026-12-26: "có nhiều đề xuất rõ ràng là khớp với nhau mà chả thấy liên
// kết gì cả, vẫn ở hàng đợi nhưng khi xóa 1 luồng thì rõ ràng phải làm nhân
// công ở luồng đầu kia" — đồng ý đổi lại quyết định "không liên kết hàng loạt"
// ở architecture.md mục 44/45, xem public/so-do-lien-ket.html mục L1).
//
// Liên kết = đặt `mirror_of_id` của luồng "mirror" trỏ về luồng "gốc". CSDL có
// ràng buộc `uq_circuits_mirror_of` (migration 20260804000003): mỗi luồng gốc
// chỉ có ĐÚNG 1 mirror. Gắn hàng loạt mà không lọc trước thì:
//   - luồng gốc đã có mirror khác (vd luồng thiết bị đã có mirror bên trung kế)
//     -> lỗi unique giữa chừng;
//   - luồng đầu kia lại đang là gốc của luồng khác -> tạo CHUỖI A <- B <- C:
//     xóa A sẽ xóa lây B rồi C (on delete cascade) — nguy hiểm;
//   - 1 luồng nằm trong 2 cặp đề xuất -> không biết cặp nào đúng.
// planBulkMirrorLinks() (hàm THUẦN, có test) loại các cặp đó ra kèm lý do, để
// người dùng xem trước; chỉ cặp "sạch" mới được gắn.
// ============================================================================

export interface MirrorLinkCandidate {
  /** Khóa hiển thị của cặp (để UI đánh dấu đã xong). */
  key: string;
  /** Luồng gốc — mirror_of_id giữ null. */
  originId: string;
  /** Luồng được gắn mirror_of_id = originId. */
  mirrorId: string;
  label: string;
}

export interface ExistingMirrorLink {
  id: string;
  mirrorOfId: string;
}

export interface BulkLinkPlan {
  eligible: MirrorLinkCandidate[];
  skipped: { candidate: MirrorLinkCandidate; reason: string }[];
}

export function planBulkMirrorLinks(candidates: MirrorLinkCandidate[], existing: ExistingMirrorLink[]): BulkLinkPlan {
  const isMirror = new Set(existing.map((e) => e.id)); // đã trỏ mirror_of_id tới luồng khác
  const isOrigin = new Set(existing.map((e) => e.mirrorOfId)); // đã có 1 mirror trỏ về
  const useCount = new Map<string, number>();
  for (const c of candidates) {
    for (const id of [c.originId, c.mirrorId]) useCount.set(id, (useCount.get(id) ?? 0) + 1);
  }

  const eligible: MirrorLinkCandidate[] = [];
  const skipped: BulkLinkPlan["skipped"] = [];
  for (const c of candidates) {
    let reason: string | null = null;
    if (c.originId === c.mirrorId) reason = "2 đầu là cùng 1 luồng";
    else if ((useCount.get(c.originId) ?? 0) > 1 || (useCount.get(c.mirrorId) ?? 0) > 1)
      reason = "1 luồng nằm trong nhiều cặp đề xuất — tự xem từng cặp";
    else if (isMirror.has(c.mirrorId) || isMirror.has(c.originId)) reason = "1 trong 2 luồng đã liên kết với luồng khác";
    else if (isOrigin.has(c.originId)) reason = "luồng gốc đã có 1 luồng liên kết khác (mỗi luồng chỉ liên kết được 1 đầu)";
    else if (isOrigin.has(c.mirrorId)) reason = "luồng đầu kia đang là gốc của luồng khác — liên kết sẽ tạo chuỗi, xóa 1 bên xóa lây nhiều luồng";
    if (reason) skipped.push({ candidate: c, reason });
    else eligible.push(c);
  }
  return { eligible, skipped };
}

// Đọc MỚI NHẤT mọi liên kết đang có (không dùng dữ liệu lúc tải trang — có
// thể đã đổi từ tab khác) trước khi lập kế hoạch.
export async function fetchExistingMirrorLinks(client: SupabaseClient): Promise<ExistingMirrorLink[]> {
  const rows = await fetchAllPages<{ id: string; mirror_of_id: string }>((from, to) =>
    client.from("circuits").select("id, mirror_of_id").not("mirror_of_id", "is", null).order("id", { ascending: true }).range(from, to)
  );
  return rows.map((r) => ({ id: r.id, mirrorOfId: r.mirror_of_id }));
}

// Gắn liên kết cho các cặp đã lọc sạch — CHỈ đặt mirror_of_id, không đổi bất
// kỳ dữ liệu nào khác của 2 bên (cùng hành vi mặc định của nút "Liên kết"
// từng cặp). Chạy theo lô 10 lượt song song cho nhanh (~390 cặp) mà không dồn
// hàng trăm request cùng lúc. Lỗi từng cặp không dừng cả lô — trả về để báo.
export async function executeBulkMirrorLinks(
  client: SupabaseClient,
  eligible: MirrorLinkCandidate[],
  onProgress?: (done: number, total: number) => void
): Promise<{ linkedKeys: string[]; failed: { candidate: MirrorLinkCandidate; message: string }[] }> {
  const linkedKeys: string[] = [];
  const failed: { candidate: MirrorLinkCandidate; message: string }[] = [];
  const batchSize = 10;
  for (let i = 0; i < eligible.length; i += batchSize) {
    const batch = eligible.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map(async (c) => {
        // .is("mirror_of_id", null): chỉ gắn khi đầu kia VẪN chưa liên kết ở
        // thời điểm ghi — không ghi đè 1 liên kết vừa được ai đó tạo.
        const { data, error } = await client
          .from("circuits")
          .update({ mirror_of_id: c.originId })
          .eq("id", c.mirrorId)
          .is("mirror_of_id", null)
          .select("id");
        if (error) return { c, message: error.message };
        if (!data || data.length === 0) return { c, message: "luồng đầu kia vừa được liên kết ở nơi khác — bỏ qua" };
        return { c, message: null };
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
