"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { translatePgError } from "@/lib/translatePgError";
import RoleGate from "@/components/ui/RoleGate";
import {
  planBulkMirrorLinks,
  fetchExistingMirrorLinks,
  executeBulkMirrorLinks,
  type BulkLinkPlan,
  type MirrorLinkCandidate,
} from "@/lib/bulkMirrorLink";

// Khung "Liên kết hàng loạt" dùng chung cho 2 tab hàng đợi (thiết bị-thiết bị
// và thiết bị-trung kế) — yêu cầu người dùng 2026-12-26, xem lib/bulkMirrorLink.ts.
// 3 bước, KHÔNG bao giờ ghi ngay khi bấm nút đầu: (1) bấm -> đọc liên kết mới
// nhất + lọc cặp an toàn, (2) hiện xem trước: bao nhiêu cặp sẽ liên kết, cặp
// nào bị loại vì sao, (3) bấm "Xác nhận" mới ghi.
export default function BulkLinkPanel({
  candidates,
  buttonLabel,
  onLinked,
  execute,
  previewNote,
}: {
  candidates: MirrorLinkCandidate[];
  buttonLabel: string;
  /** Gọi sau khi ghi xong với khóa các cặp đã liên kết (để tab ẩn đi + refresh). */
  onLinked: (keys: string[]) => void;
  /** Cách ghi riêng (vd sửa tên thiết bị rồi mới liên kết) — mặc định CHỈ gắn liên kết. */
  execute?: (
    eligible: MirrorLinkCandidate[],
    onProgress: (done: number, total: number) => void
  ) => Promise<{ linkedKeys: string[]; failed: { candidate: MirrorLinkCandidate; message: string }[] }>;
  /** Thay câu mô tả ở bước xem trước khi `execute` ghi thêm dữ liệu. */
  previewNote?: string;
}) {
  const [phase, setPhase] = useState<"idle" | "preparing" | "preview" | "running" | "done">("idle");
  const [plan, setPlan] = useState<BulkLinkPlan | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState<{ linked: number; failed: { label: string; message: string }[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function prepare() {
    setError(null);
    setPhase("preparing");
    try {
      const existing = await fetchExistingMirrorLinks(supabase);
      setPlan(planBulkMirrorLinks(candidates, existing));
      setPhase("preview");
    } catch (e) {
      setError(e instanceof Error ? translatePgError(e.message) : String(e));
      setPhase("idle");
    }
  }

  async function run() {
    if (!plan) return;
    setPhase("running");
    setProgress({ done: 0, total: plan.eligible.length });
    try {
      const onProgress = (done: number, total: number) => setProgress({ done, total });
      const r = execute ? await execute(plan.eligible, onProgress) : await executeBulkMirrorLinks(supabase, plan.eligible, onProgress);
      setResult({ linked: r.linkedKeys.length, failed: r.failed.map((f) => ({ label: f.candidate.label, message: translatePgError(f.message) })) });
      setPhase("done");
      if (r.linkedKeys.length > 0) onLinked(r.linkedKeys);
    } catch (e) {
      setError(e instanceof Error ? translatePgError(e.message) : String(e));
      setPhase("preview");
    }
  }

  // Gom lý do bị loại để hiện gọn (mỗi lý do 1 dòng + danh sách thu gọn).
  const skippedByReason = new Map<string, string[]>();
  for (const s of plan?.skipped ?? []) skippedByReason.set(s.reason, [...(skippedByReason.get(s.reason) ?? []), s.candidate.label]);

  return (
    <RoleGate allow={["operator", "admin"]}>
      <div className="mt-2 rounded border border-emerald-200 bg-emerald-50 p-2 text-sm text-emerald-900">
        {error && <p className="mb-1 text-xs text-red-600">Lỗi: {error}</p>}
        {(phase === "idle" || phase === "preparing") && (
          <button
            type="button"
            className="btn-primary px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50"
            onClick={prepare}
            disabled={candidates.length === 0 || phase === "preparing"}
          >
            {phase === "preparing" ? "Đang kiểm tra..." : buttonLabel}
          </button>
        )}
        {phase === "preview" && plan && (
          <div>
            <p>
              Sẽ liên kết <b>{plan.eligible.length}</b> cặp —{" "}
              {previewNote ?? "chỉ gắn liên kết, KHÔNG đổi tên/vị trí/Trib bên nào."} Sau đó sửa tên hay xóa 1 bên sẽ tự áp dụng sang bên kia.
            </p>
            {skippedByReason.size > 0 && (
              <div className="mt-1 text-xs text-amber-800">
                Bỏ qua {plan.skipped.length} cặp (tự xem từng cặp ở danh sách bên dưới):
                <ul className="ml-4 list-disc">
                  {[...skippedByReason.entries()].map(([reason, labels]) => (
                    <li key={reason}>
                      {labels.length} cặp — {reason}
                      <details className="inline">
                        <summary className="ml-1 inline cursor-pointer underline">xem</summary>
                        <span className="block text-slate-600">{labels.join(" · ")}</span>
                      </details>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="mt-2 flex gap-2">
              <button type="button" className="btn-primary px-3 py-1 text-sm" onClick={run} disabled={plan.eligible.length === 0}>
                Xác nhận liên kết {plan.eligible.length} cặp
              </button>
              <button type="button" className="btn-secondary px-3 py-1 text-sm" onClick={() => setPhase("idle")}>
                Hủy
              </button>
            </div>
          </div>
        )}
        {phase === "running" && (
          <p>
            Đang liên kết {progress.done}/{progress.total} cặp...
          </p>
        )}
        {phase === "done" && result && (
          <div>
            <p>
              Đã liên kết <b>{result.linked}</b> cặp.
            </p>
            {result.failed.length > 0 && (
              <div className="mt-1 text-xs text-red-700">
                {result.failed.length} cặp không liên kết được:
                <ul className="ml-4 list-disc">
                  {result.failed.slice(0, 20).map((f, i) => (
                    <li key={i}>
                      {f.label}: {f.message}
                    </li>
                  ))}
                </ul>
              </div>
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
