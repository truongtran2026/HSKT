// Chạy: npx tsx --test lib/fetchAllPages.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchAllPages, PAGE_SIZE } from "./fetchAllPages";

function fakeTable(total: number) {
  const calls: number[] = [];
  const getPage = async (from: number, to: number) => {
    calls.push(from);
    // Trang sau về TRƯỚC trang đầu — kiểm tra kết quả vẫn đúng thứ tự.
    await new Promise((r) => setTimeout(r, from === 0 ? 15 : 1));
    return { data: Array.from({ length: Math.max(0, Math.min(to + 1, total) - from) }, (_, i) => from + i), error: null };
  };
  return { getPage, calls };
}

for (const total of [0, 1, PAGE_SIZE - 1, PAGE_SIZE, PAGE_SIZE + 1, 3 * PAGE_SIZE, 7632]) {
  for (const parallel of [1, 2, 3, 8]) {
    test(`đủ ${total} dòng, đúng thứ tự, ${parallel} trang/loạt`, async () => {
      const rows = await fetchAllPages<number>(fakeTable(total).getPage, parallel);
      assert.equal(rows.length, total);
      assert.ok(rows.every((v, i) => v === i));
    });
  }
}

test("lỗi ở một trang thì ném lỗi, không trả về dữ liệu thiếu", async () => {
  const { getPage } = fakeTable(5000);
  await assert.rejects(
    fetchAllPages(async (from, to) => (from === 2000 ? { data: null, error: new Error("mất mạng") } : getPage(from, to)), 3),
    /mất mạng/
  );
});
