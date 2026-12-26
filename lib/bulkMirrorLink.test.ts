// Chạy: npx tsx --test lib/bulkMirrorLink.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { planBulkMirrorLinks, type MirrorLinkCandidate } from "./bulkMirrorLink";

const cand = (originId: string, mirrorId: string): MirrorLinkCandidate => ({ key: `${originId}|${mirrorId}`, originId, mirrorId, label: `${originId}-${mirrorId}` });
const reasonOf = (plan: ReturnType<typeof planBulkMirrorLinks>, key: string) => plan.skipped.find((s) => s.candidate.key === key)?.reason ?? null;

test("cặp sạch được liên kết", () => {
  const p = planBulkMirrorLinks([cand("A", "B"), cand("C", "D")], []);
  assert.deepEqual(p.eligible.map((c) => c.key), ["A|B", "C|D"]);
  assert.equal(p.skipped.length, 0);
});

test("luồng gốc đã có mirror khác (vd mirror bên trung kế) -> loại, tránh lỗi unique", () => {
  const p = planBulkMirrorLinks([cand("A", "B")], [{ id: "T1", mirrorOfId: "A" }]);
  assert.equal(p.eligible.length, 0);
  assert.match(reasonOf(p, "A|B")!, /luồng gốc đã có/);
});

test("đầu kia đang là gốc của luồng khác -> loại, tránh chuỗi A<-B<-C", () => {
  const p = planBulkMirrorLinks([cand("A", "B")], [{ id: "C", mirrorOfId: "B" }]);
  assert.equal(p.eligible.length, 0);
  assert.match(reasonOf(p, "A|B")!, /tạo chuỗi/);
});

test("1 trong 2 luồng đã là mirror của luồng khác -> loại", () => {
  const p = planBulkMirrorLinks([cand("A", "B"), cand("C", "D")], [{ id: "B", mirrorOfId: "X" }, { id: "C", mirrorOfId: "Y" }]);
  assert.equal(p.eligible.length, 0);
  assert.match(reasonOf(p, "A|B")!, /đã liên kết/);
  assert.match(reasonOf(p, "C|D")!, /đã liên kết/);
});

test("1 luồng nằm trong 2 cặp đề xuất -> loại cả 2 cặp, cặp khác vẫn liên kết", () => {
  const p = planBulkMirrorLinks([cand("A", "B"), cand("C", "B"), cand("E", "F")], []);
  assert.deepEqual(p.eligible.map((c) => c.key), ["E|F"]);
  assert.match(reasonOf(p, "A|B")!, /nhiều cặp/);
  assert.match(reasonOf(p, "C|B")!, /nhiều cặp/);
});

test("2 đề xuất ngược chiều cho cùng 1 cặp (A|B và B|A) -> loại (không đoán chiều)", () => {
  const p = planBulkMirrorLinks([cand("A", "B"), cand("B", "A")], []);
  assert.equal(p.eligible.length, 0);
});

test("2 đầu là cùng 1 luồng -> loại", () => {
  const p = planBulkMirrorLinks([cand("A", "A")], []);
  assert.equal(p.eligible.length, 0);
});
