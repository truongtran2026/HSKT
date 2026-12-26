// Chạy: npx tsx --test lib/deviceDevicePairDetail.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkDirection, computeDeviceDeviceSync, buildDeviceDevicePairDetails, deviceSpellingFixUpdates, type DeviceSide } from "./deviceDevicePairDetail";
import type { DeviceCircuitRow } from "./deviceCircuits";
import type { DeviceRow } from "./devices";

const dev = (id: string, name: string): DeviceRow => ({ id, name, source: "manual", category: null, updatedAt: "" });
const DEVICES = [dev("d1", "ADN1.IDC#1"), dev("d2", "ADN1.IDC#2")];

const row = (id: string, o: Partial<DeviceCircuitRow>): DeviceCircuitRow => ({
  id, name: "10GE AĐN1.IDC#1 (8/2/1) - AĐN1.IDC#2 (2/2/1)", interfaceType: "10GE", tribText: null, counterpartText: null, notes: null,
  deviceName: null, deviceId: null, devicePositionOwn: null, devicePositionNext: null, updatedAt: "", mirrorOfId: null, ...o,
});

const chk = (actual: string, expected: string, aliases = [] as { id: string; deviceId: string; aliasText: string; normalizedKey: string }[]) =>
  checkDirection(actual, expected, DEVICES[0], DEVICES, aliases);

test("tiếp theo: khác cách ghi ODF/tiền tố ADN1 vẫn là khớp", () => {
  assert.equal(chk("ODF5/8(15,16) - ADN1.IDC#1 (8/2/1)", "ODF 5/8 (15,16) - IDC#1 (8/2/1)").ok, true);
});
test("tiếp theo: lệch port ODF hoặc Trib -> chỉ rõ phần lệch", () => {
  const r1 = chk("ODF 5/8 (17,18) - IDC#1 (8/2/1)", "ODF 5/8 (15,16) - IDC#1 (8/2/1)");
  assert.deepEqual([r1.odf, r1.trib, r1.device, r1.ok], [false, true, true, false]);
  const r2 = chk("ODF 5/8 (15,16) - IDC#1 (8/2/2)", "ODF 5/8 (15,16) - IDC#1 (8/2/1)");
  assert.deepEqual([r2.odf, r2.trib, r2.device], [true, false, true]);
});
test("tiếp theo: ghi tên thiết bị khác -> chỉ lệch phần thiết bị; có bí danh trỏ đúng thiết bị thì khớp", () => {
  const r = chk("ODF 5/8 (15,16) - IDC1-OLD (8/2/1)", "ODF 5/8 (15,16) - IDC#1 (8/2/1)");
  assert.deepEqual([r.odf, r.trib, r.device, r.writtenDevice], [true, true, false, "IDC1-OLD"]);
  const r2 = chk("ODF 5/8 (15,16) - IDC1-OLD (8/2/1)", "ODF 5/8 (15,16) - IDC#1 (8/2/1)", [{ id: "x", deviceId: "d1", aliasText: "IDC1-OLD", normalizedKey: "idc1-old" }]);
  assert.equal(r2.ok, true);
});

const A = row("A", { deviceId: "d2", deviceName: "ADN1.IDC#2", tribText: "2/2/1", devicePositionOwn: "ODF 5/9 (33,34)", devicePositionNext: "ODF 5/8 (15,16) - IDC#1 (8/2/1)" });
const B = row("B", { deviceId: "d1", deviceName: "ADN1.IDC#1", tribText: "8/2/1", devicePositionOwn: "ODF 5/8 (15,16)", devicePositionNext: "ODF 5/9 (33,34) - IDC#2 (2/2/1)" });
const pair = { circuitAId: "A", circuitAName: A.name, circuitAInterfaceType: "10GE", circuitADeviceName: A.deviceName, circuitATrib: A.tribText, circuitBId: "B", circuitBName: B.name, circuitBInterfaceType: "10GE", circuitBDeviceName: B.deviceName, circuitBTrib: B.tribText, similarity: 100 };

test("cặp khớp đủ 2 chiều -> allMatch", () => {
  const [d] = buildDeviceDevicePairDetails([pair], [A, B], [{ id: "l", deviceName: "IDC#2", devicePosition: "2/2/1", odfPosition: "ODF 5/9 (33,34)" }], DEVICES, []);
  assert.equal(d.allMatch, true);
  assert.equal(d.checks.libraryA, true);
  assert.equal(d.checks.libraryB, null); // thư viện chưa có dòng cho B
});

test("B ghi ngược về sai port ODF -> không allMatch, chỉ rõ chiều B->A lệch", () => {
  const B2 = { ...B, devicePositionNext: "ODF 5/9 (35,36) - IDC#2 (2/2/1)" };
  const [d] = buildDeviceDevicePairDetails([pair], [A, B2], [], DEVICES, []);
  assert.equal(d.checks.aToB.ok, true);
  assert.equal(d.checks.bToA.odf, false);
  assert.equal(d.allMatch, false);
  assert.equal(d.onlyDeviceSpelling, false);
});

test("B chỉ ghi tọa độ ODF (đúng), thiếu '- thiết bị (Trib)' -> onlyDeviceSpelling, ghi đủ", () => {
  const B4 = { ...B, devicePositionNext: "ODF 5/9 (33,34)" };
  const [d] = buildDeviceDevicePairDetails([pair], [A, B4], [], DEVICES, []);
  assert.equal(d.checks.bToA.missingDevicePart, true);
  assert.equal(d.onlyDeviceSpelling, true);
  assert.deepEqual(deviceSpellingFixUpdates(d).find((u) => u.circuitId === "B")?.to, "ODF 5/9 (33,34) - ADN1.IDC#2 (2/2/1)");
});

test("B chỉ ghi tọa độ ODF nhưng SAI port -> vẫn là lệch số liệu", () => {
  const B5 = { ...B, devicePositionNext: "ODF 5/9 (35,36)" };
  const [d] = buildDeviceDevicePairDetails([pair], [A, B5], [], DEVICES, []);
  assert.equal(d.onlyDeviceSpelling, false);
  assert.equal(d.allMatch, false);
});

test("B chỉ ghi sai tên thiết bị (ODF + Trib đúng) -> onlyDeviceSpelling, sửa đúng 1 ô 'tiếp theo' của B", () => {
  const B3 = { ...B, devicePositionNext: "ODF 5/9 (33,34) - IDC#2 BB330G (2/2/1)" };
  const [d] = buildDeviceDevicePairDetails([pair], [A, B3], [], DEVICES, []);
  assert.equal(d.allMatch, false);
  assert.equal(d.onlyDeviceSpelling, true);
  // Cả 2 bên được ghi đúng tên Danh mục: B sửa tên sai, A thêm tiền tố "ADN1." còn thiếu.
  assert.deepEqual(deviceSpellingFixUpdates(d), [
    { circuitId: "A", from: A.devicePositionNext, to: "ODF 5/8 (15,16) - ADN1.IDC#1 (8/2/1)" },
    { circuitId: "B", from: B3.devicePositionNext, to: "ODF 5/9 (33,34) - ADN1.IDC#2 (2/2/1)" },
  ]);
});

const side = (c: DeviceCircuitRow): DeviceSide => ({ circuitId: c.id, name: c.name, deviceName: c.deviceName, trib: c.tribText, own: c.devicePositionOwn, next: c.devicePositionNext, interfaceType: c.interfaceType, counterpart: c.counterpartText, libraryOdf: null });

test("đẩy A -> B: vị trí ODF của B = phần ODF trong 'tiếp theo' của A; 'tiếp theo' của B trỏ về A", () => {
  const u = computeDeviceDeviceSync(side(A), side({ ...B, devicePositionOwn: "ODF 9/9 (01,02)", devicePositionNext: null, name: "tên cũ" }));
  assert.equal(u.device_position_own, "ODF 5/8 (15,16)");
  assert.equal(u.device_position_next, "ODF 5/9 (33,34) - ADN1.IDC#2 (2/2/1)");
  assert.equal(u.name, A.name);
});

test("đẩy khi A đấu thẳng ('Kết nối trực tiếp') -> B dùng chung vị trí ODF của A", () => {
  const Ad = { ...A, devicePositionNext: "Kết nối trực tiếp - IDC#1 (8/2/1)" };
  const u = computeDeviceDeviceSync(side(Ad), side(B));
  assert.equal(u.device_position_own, "ODF 5/9 (33,34)");
  assert.equal(u.device_position_next, "Kết nối trực tiếp - ADN1.IDC#2 (2/2/1)");
});

test("tên đang ghi khớp NHIỀU thiết bị (vd PE#2 -> MX960 và MX2020) -> báo ambiguousWith", () => {
  const devs = [dev("p1", "ADN1.PE#2-MX960"), dev("p2", "ADN1.PE#2-MX2020")];
  const r = checkDirection("ODF 7/6 (07,08) - PE#2 (10/0/5)", "ODF 7/6 (07,08) - PE#2-MX960 (10/0/5)", devs[0], devs, []);
  assert.equal(r.device, false);
  assert.deepEqual(r.ambiguousWith, ["ADN1.PE#2-MX2020"]);
});
