// Chạy: npx tsx --test lib/editSnapshot.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { takeEditSnapshot, isUnchangedSinceSnapshot } from "./editSnapshot";

const KEYS = ["name", "tribText", "positionOwn", "notes", "mergeEnabled"] as const;
const base = { id: "x", name: "10GE GS mạng VNPT-IT - AĐN1.IDC#2 (1/0/1)", tribText: "1/0/1", positionOwn: "ODF 5/9 (17,18)", notes: "", mergeEnabled: false };

test("không sửa gì -> không đổi", () => {
  const snap = takeEditSnapshot(base, KEYS);
  assert.equal(isUnchangedSinceSnapshot(snap, { ...base }, KEYS), true);
});

test("chỉ thêm khoảng trắng 2 đầu -> vẫn coi là không đổi (saveEdit cũng trim)", () => {
  const snap = takeEditSnapshot(base, KEYS);
  assert.equal(isUnchangedSinceSnapshot(snap, { ...base, tribText: " 1/0/1 ", notes: "   " }, KEYS), true);
});

test("đổi 1 ô bất kỳ -> có thay đổi", () => {
  const snap = takeEditSnapshot(base, KEYS);
  assert.equal(isUnchangedSinceSnapshot(snap, { ...base, tribText: "2/0/2" }, KEYS), false);
  assert.equal(isUnchangedSinceSnapshot(snap, { ...base, notes: "ghi chú mới" }, KEYS), false);
  assert.equal(isUnchangedSinceSnapshot(snap, { ...base, mergeEnabled: true }, KEYS), false);
});

test("ô không nằm trong danh sách so (vd id) không ảnh hưởng", () => {
  const snap = takeEditSnapshot(base, KEYS);
  assert.equal(isUnchangedSinceSnapshot(snap, { ...base, id: "y" }, KEYS), true);
});

test("không có snapshot (form khôi phục sau F5) -> luôn coi là có thay đổi", () => {
  assert.equal(isUnchangedSinceSnapshot(null, base, KEYS), false);
});

test("rỗng và null là như nhau", () => {
  const snap = takeEditSnapshot({ ...base, notes: null as unknown as string }, KEYS);
  assert.equal(isUnchangedSinceSnapshot(snap, { ...base, notes: "" }, KEYS), true);
});
