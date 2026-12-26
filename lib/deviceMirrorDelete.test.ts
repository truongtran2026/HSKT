// Chạy: npx tsx --test lib/deviceMirrorDelete.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { deviceMirrorOriginsToDelete } from "./deviceMirrorDelete";

const c = (id: string, mirrorOfId: string | null = null) => ({ id, name: id, deviceName: "X", tribText: "1", mirrorOfId });
const list = [c("A"), c("B", "A"), c("C"), c("D", "C"), c("E")];

test("xóa mirror B -> kèm luồng gốc A", () => {
  assert.deepEqual(deviceMirrorOriginsToDelete(["B"], list).map((x) => x.id), ["A"]);
});

test("xóa luồng gốc A -> không thêm gì (B tự xóa theo ở CSDL)", () => {
  assert.deepEqual(deviceMirrorOriginsToDelete(["A"], list), []);
});

test("chọn cả A lẫn B -> không thêm trùng", () => {
  assert.deepEqual(deviceMirrorOriginsToDelete(["A", "B"], list), []);
});

test("xóa nhiều mirror -> kèm đủ các gốc, không trùng lặp", () => {
  assert.deepEqual(deviceMirrorOriginsToDelete(["B", "D", "E"], list).map((x) => x.id).sort(), ["A", "C"]);
});

test("luồng gốc không nằm trong danh sách luồng thiết bị -> bỏ qua", () => {
  assert.deepEqual(deviceMirrorOriginsToDelete(["Z"], [...list, c("Z", "trunk-1")]), []);
});
