// Chạy: npx tsx --test lib/transitCanonical.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTransitLoose, canonicalizeTransitText, tribCompareKey } from "./transitCanonical";
import type { TrunkPortRow } from "./trunkPorts";

// Rack giả: ODF7/15, ODF7/7, ODF7/14, ODF7/10, ODF4/1 mỗi rack 48 port.
const PORTS: TrunkPortRow[] = ["ODF7/15", "ODF7/7", "ODF7/14", "ODF7/10", "ODF4/1"].flatMap((rackCode) =>
  Array.from({ length: 48 }, (_, i) => ({
    portId: `${rackCode}-${i + 1}`, portNumber: i + 1, fiberNumber: i + 1, rackId: rackCode, rackCode, rackDomain: "trunk" as const,
    cableRouteName: null, transitText: null, transitLinkId: null, circuit: null,
  }))
);
const canon = (w: string) => ({ "ADN1.PE2": "ADN1.PE#2-MX960", "ADN1.FW02": "ADN1.FW#2", "ADN1.P2": "ADN1.P2" } as Record<string, string>)[w] ?? null;
const c = (raw: string) => canonicalizeTransitText(raw, PORTS, canon);

test("tọa độ kiểu 'ODF7/15/1,2' -> 'ODF 7/15 (01,02)'", () => {
  assert.equal(c("ODF7/15/1,2 - ADN1.P2 (1/0/3)"), "ODF 7/15 (01,02) - ADN1.P2 (1/0/3)");
  assert.equal(c("ODF4/1/39,40"), "ODF 4/1 (39,40)");
});

test("thiếu dấu cách quanh '-' vẫn tách đúng, tên thiết bị về đúng Danh mục", () => {
  assert.equal(c("ODF7/7(21,22) -ADN1.PE2 (4/3/0)"), "ODF 7/7 (21,22) - ADN1.PE#2-MX960 (4/3/0)");
  assert.equal(c("ODF 7/10/43,44- ADN1.FW02(5/2/1)"), "ODF 7/10 (43,44) - ADN1.FW#2 (5/2/1)");
});

test("ghi ngược thứ tự 'thiết bị (Trib) - ODF' -> đảo lại cho đúng", () => {
  assert.equal(c("ADN1.P2 (et-12/0/2) - ODF 7/14/5,6"), "ODF 7/14 (05,06) - ADN1.P2 (et-12/0/2)");
});

test("đã chuẩn -> null; tọa độ không có thật / không phải dạng ODF -> null (không đoán)", () => {
  assert.equal(c("ODF 7/15 (01,02) - ADN1.P2 (1/0/3)"), null);
  assert.equal(c("ODF9/99/1,2 - ADN1.P2 (1/0/3)"), null);
  assert.equal(c("AĐN1.OME22 (S5-1) cáp trực tiếp"), null);
  assert.equal(c("CPL/MLA2/Port 5 (Tx Out)"), null);
});

test("tên thiết bị không chắc chắn -> giữ nguyên tên đang ghi, vẫn chuẩn hóa tọa độ", () => {
  assert.equal(c("ODF7/15/1,2 - PE#2 (10/0/5)"), "ODF 7/15 (01,02) - PE#2 (10/0/5)");
});

test("tách dạng thiết bị có '-' trong tên/Trib", () => {
  assert.deepEqual(parseTransitLoose("ODF 7/15 (01,02) - ADN1.OME-MSPP#1 RMT2 (S24-9)"), { odf: "ODF 7/15 (01,02)", device: "ADN1.OME-MSPP#1 RMT2", trib: "S24-9" });
});

test("so Trib khoan dung cách ghi, nhưng không nhầm hệ ký hiệu khác", () => {
  assert.equal(tribCompareKey("et-3/3/0"), tribCompareKey("3/3/0"));
  assert.equal(tribCompareKey("1-19-4"), tribCompareKey("1/19/4"));
  assert.notEqual(tribCompareKey("S24-9"), tribCompareKey("1/24/9"));
  assert.notEqual(tribCompareKey("2/1/0"), tribCompareKey("3/1/0"));
});

test("tọa độ không khớp rack thật -> giữ nguyên chữ ODF nhưng vẫn sửa tên thiết bị", () => {
  assert.equal(c("ODF9/99/1,2 - ADN1.PE2 (1/0/3)"), "ODF9/99/1,2 - ADN1.PE#2-MX960 (1/0/3)");
});
