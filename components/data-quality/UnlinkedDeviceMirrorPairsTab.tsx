"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useCollapsed } from "@/lib/useCollapsed";
import {
  pairToLinkCandidate,
  groupDeviceSpelling,
  executeSpellingFixAndLink,
  deviceSpellingFixUpdates,
  type DeviceDevicePairDetail,
} from "@/lib/deviceDevicePairDetail";
import BulkLinkPanel from "@/components/data-quality/BulkLinkPanel";
import DeviceDevicePairPanel from "@/components/data-quality/DeviceDevicePairPanel";

// Khung rà soát "2 luồng THIẾT BỊ-THIẾT BỊ (cả 2 đầu local ADN1) khớp thiết bị
// đích + Trib nhưng chưa liên kết mirror_of_id" (lib/unlinkedMirrorPairs.ts
// "LOẠI 4"). Viết lại 2026-12-26 theo yêu cầu người dùng: "hai luồng khớp nhau
// 100% về tên chưa chắc vị trí ra ODF đã đúng chưa nên phải hiện rõ ra mới
// quyết được" — mỗi cặp hiện ĐỦ số liệu 2 bên (DeviceDevicePairPanel), và chia
// 3 nhóm theo kết quả so khớp thật (lib/deviceDevicePairDetail.ts):
//   1. Khớp đủ (tên, ODF + Trib + thiết bị 2 chiều, giao tiếp) -> liên kết hàng loạt.
//   2. Khớp ODF + Trib, chỉ GHI tên thiết bị khác tên thật (vd "PE#2" trong khi
//      thiết bị là "ADN1.PE#2-MX960") -> xác nhận theo NHÓM tên, ghi lại tên
//      đúng + liên kết.
//   3. Lệch số liệu -> từng cặp: chọn bên đúng, xem trước, áp dụng + liên kết.
type Category = "all" | "full" | "spelling" | "other";

function categoryOf(d: DeviceDevicePairDetail): Exclude<Category, "all"> {
  return d.allMatch ? "full" : d.onlyDeviceSpelling ? "spelling" : "other";
}

export default function UnlinkedDeviceMirrorPairsTab({ items }: { items: DeviceDevicePairDetail[] }) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<Category>("all");
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(0);
  const [linkedKeys, setLinkedKeys] = useState<Set<string>>(new Set());
  const [confirmedGroups, setConfirmedGroups] = useState<Set<string>>(new Set());
  // Lọc danh sách bên dưới đúng 1 nhóm tên (bấm "xem N cặp") để xem đủ số
  // liệu từng cặp trước khi tick xác nhận cả nhóm.
  const [groupFilter, setGroupFilter] = useState<string | null>(null);
  const { collapsed, toggle } = useCollapsed("hskt:collapsed:unlinkedDeviceMirrorPairs");

  const remaining = useMemo(() => items.filter((it) => !linkedKeys.has(it.key)), [items, linkedKeys]);
  const counts = useMemo(() => {
    const c = { full: 0, spelling: 0, other: 0 };
    for (const d of remaining) c[categoryOf(d)]++;
    return c;
  }, [remaining]);

  const fullCandidates = useMemo(() => remaining.filter((d) => d.allMatch).map(pairToLinkCandidate), [remaining]);
  const spellingGroups = useMemo(() => groupDeviceSpelling(remaining), [remaining]);
  const detailsByKey = useMemo(() => new Map(remaining.map((d) => [d.key, d])), [remaining]);
  const spellingCandidates = useMemo(
    () => spellingGroups.filter((g) => confirmedGroups.has(g.key)).flatMap((g) => g.pairs.map(pairToLinkCandidate)),
    [spellingGroups, confirmedGroups]
  );

  const groupKeysFilter = useMemo(() => {
    if (!groupFilter) return null;
    const g = spellingGroups.find((x) => x.key === groupFilter);
    return new Set((g?.pairs ?? []).map((p) => p.key));
  }, [groupFilter, spellingGroups]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return remaining.filter((it) => {
      if (groupKeysFilter && !groupKeysFilter.has(it.key)) return false;
      if (category !== "all" && categoryOf(it) !== category) return false;
      if (!q) return true;
      return [it.a.name, it.b.name, it.a.deviceName, it.b.deviceName, it.a.own, it.b.own, it.a.next, it.b.next].some((v) => (v ?? "").toLowerCase().includes(q));
    });
  }, [remaining, search, category, groupKeysFilter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageClamped = Math.min(page, pageCount - 1);
  const paged = filtered.slice(pageClamped * pageSize, pageClamped * pageSize + pageSize);

  function markLinked(keys: string[]) {
    setLinkedKeys((prev) => new Set([...prev, ...keys]));
    router.refresh();
  }

  if (items.length === 0) {
    return <EmptyState text="Không có cặp luồng thiết bị-thiết bị nào khớp Trib nhưng chưa liên kết." />;
  }
  if (remaining.length === 0) {
    return <EmptyState text={`Đã liên kết hết ${items.length} cặp phát hiện được trong lượt tải trang này.`} />;
  }

  const tabs: { key: Category; label: string; n: number }[] = [
    { key: "all", label: "Tất cả", n: remaining.length },
    { key: "full", label: "Khớp đủ", n: counts.full },
    { key: "spelling", label: "Chỉ lệch tên thiết bị", n: counts.spelling },
    { key: "other", label: "Lệch số liệu", n: counts.other },
  ];

  return (
    <div className="rounded-lg border border-sky-200 bg-sky-50 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-sky-800">
          Phát hiện {remaining.length} cặp luồng thiết bị-thiết bị khớp Trib nhưng CHƯA liên kết mirror
        </h2>
        <button
          type="button"
          onClick={toggle}
          className="shrink-0 rounded border border-sky-300 px-2 py-0.5 text-sm font-bold text-sky-700 hover:bg-sky-100"
          title={collapsed ? "Mở rộng" : "Thu gọn"}
          aria-label={collapsed ? "Mở rộng" : "Thu gọn"}
        >
          {collapsed ? "+" : "−"}
        </button>
      </div>
      {collapsed ? null : (
        <>
          <p className="mt-1 text-xs text-sky-700">
            Mỗi cặp so đủ: tên luồng, &quot;Vị trí ODF (tiếp theo)&quot; của bên này có trỏ đúng ODF + thiết bị + Trib của bên kia không (cả 2
            chiều), giao tiếp, đối phương, và thư viện để tham khảo. Sau khi liên kết, sửa hay xóa 1 bên sẽ tự áp dụng sang bên kia.
          </p>

          <div className="mt-3 rounded border border-emerald-200 bg-white p-2">
            <p className="text-sm font-medium text-emerald-800">1. Khớp đủ — {counts.full} cặp</p>
            <p className="text-xs text-slate-600">Tên, ODF + Trib + thiết bị 2 chiều và giao tiếp đều khớp: gắn liên kết luôn, tên thiết bị trong Vị trí ODF (tiếp theo) 2 bên ghi lại đúng Danh mục (đủ tiền tố).</p>
            <BulkLinkPanel
              candidates={fullCandidates}
              buttonLabel={`Liên kết ${fullCandidates.length} cặp khớp đủ...`}
              previewNote="ô Vị trí ODF (tiếp theo) 2 bên được ghi đúng tên thiết bị trong Danh mục (đủ tiền tố ADN1.) nếu đang ghi khác, ODF và Trib giữ nguyên; rồi gắn liên kết."
              execute={(eligible, onProgress) => executeSpellingFixAndLink(supabase, detailsByKey, eligible, onProgress, "none")}
              onLinked={markLinked}
            />
          </div>

          {spellingGroups.length > 0 && (
            <div className="mt-3 rounded border border-amber-200 bg-white p-2">
              <p className="text-sm font-medium text-amber-800">
                2. Khớp ODF + Trib, chỉ ghi tên thiết bị khác — {counts.spelling} cặp, {spellingGroups.length} nhóm tên
              </p>
              <p className="text-xs text-slate-600">
                Tick xác nhận từng nhóm nếu tên đang ghi đúng là thiết bị thật bên phải. Hệ thống ghi lại tên thật vào &quot;Vị trí ODF (tiếp
                theo)&quot; của bên ghi sai (ODF, Trib giữ nguyên) rồi liên kết.
              </p>
              <ul className="mt-1 space-y-1 text-xs">
                {spellingGroups.map((g) => {
                  const sample = g.pairs[0] ? deviceSpellingFixUpdates(g.pairs[0])[0] : null;
                  return (
                    <li key={g.key} className="flex flex-wrap items-start gap-2">
                      <label className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={confirmedGroups.has(g.key)}
                          onChange={(e) =>
                            setConfirmedGroups((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(g.key);
                              else next.delete(g.key);
                              return next;
                            })
                          }
                        />
                        &quot;<b>{g.written}</b>&quot; là thiết bị &quot;<b>{g.actual}</b>&quot; — {g.pairs.length} cặp
                      </label>
                      <button
                        type="button"
                        className="text-sky-700 underline hover:text-sky-900"
                        onClick={() => {
                          setGroupFilter(groupFilter === g.key ? null : g.key);
                          setCategory("all");
                          setPage(0);
                        }}
                      >
                        {groupFilter === g.key ? "bỏ lọc" : `xem ${g.pairs.length} cặp`}
                      </button>
                      {g.ambiguousWith.length > 0 && (
                        <span className="basis-full font-medium text-red-700">
                          ⚠ Tên này cũng có thể là: {g.ambiguousWith.join(", ")} — kiểm tra thực tế trước khi tick.
                        </span>
                      )}
                      {sample && (
                        <span className="text-slate-500">
                          vd: &quot;{sample.from}&quot; → &quot;{sample.to}&quot;
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
              <BulkLinkPanel
                candidates={spellingCandidates}
                buttonLabel={`Ghi tên đúng + liên kết ${spellingCandidates.length} cặp của các nhóm đã tick...`}
                previewNote="ghi lại tên thiết bị thật vào ô Vị trí ODF (tiếp theo) của bên ghi sai (ODF và Trib giữ nguyên), rồi gắn liên kết."
                execute={(eligible, onProgress) => executeSpellingFixAndLink(supabase, detailsByKey, eligible, onProgress)}
                onLinked={markLinked}
              />
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                className={
                  "rounded-full border px-3 py-1 text-xs " +
                  (category === t.key ? "border-sky-600 bg-sky-600 text-white" : "border-sky-300 bg-white text-sky-700 hover:bg-sky-100")
                }
                onClick={() => {
                  setCategory(t.key);
                  setPage(0);
                }}
              >
                {t.label} ({t.n})
              </button>
            ))}
            <input
              className="input w-auto max-w-[260px] border-sky-300"
              placeholder="Lọc theo tên luồng / thiết bị / ODF..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
            />
            <span className="text-xs text-sky-600">{filtered.length} cặp</span>
            {groupFilter && (
              <button type="button" className="text-xs text-sky-700 underline" onClick={() => setGroupFilter(null)}>
                Đang lọc 1 nhóm tên — bỏ lọc
              </button>
            )}
            <label className="ml-auto flex items-center gap-1 text-xs text-sky-700">
              Số dòng/trang:
              <select
                className="input w-auto py-1"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(0);
                }}
              >
                {[5, 10, 20, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <ul className="mt-2 space-y-2 text-sm text-sky-900">
            {paged.map((item) => (
              <li key={item.key}>
                <DeviceDevicePairPanel detail={item} onDone={(key) => markLinked([key])} />
              </li>
            ))}
            {paged.length === 0 && <li className="text-sky-400">Không có dòng nào khớp bộ lọc.</li>}
          </ul>

          {pageCount > 1 && (
            <div className="mt-2 flex items-center gap-2 text-sm text-sky-700">
              <button className="btn-secondary px-2 py-1" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={pageClamped === 0}>
                ← Trước
              </button>
              <span>
                Trang {pageClamped + 1}/{pageCount}
              </span>
              <button
                className="btn-secondary px-2 py-1"
                onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                disabled={pageClamped >= pageCount - 1}
              >
                Sau →
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-500">{text}</p>;
}
