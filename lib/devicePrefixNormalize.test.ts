// Chạy: npx tsx --test lib/devicePrefixNormalize.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { planPrefixNormalization, prefixBareDeviceTokens } from "./devicePrefixNormalize";
import type { DeviceRow } from "./devices";
import type { DeviceCircuitRow } from "./deviceCircuits";
import type { TrunkPortRow } from "./trunkPorts";

const dev = (id: string, name: string): DeviceRow => ({ id, name, source: "manual", category: null, updatedAt: "" });
const DEVICES = [dev("1", "ADN1.IDC#1"), dev("2", "ADN1.IDC#2"), dev("3", "ADN1.PE#2-MX960"), dev("4", "ADN1.PE#2-MX2020"), dev("5", "ADN1.ASBR#2-MX2020"), dev("6", "ADN1.P2")];
const circ = (id: string, o: Partial<DeviceCircuitRow>): DeviceCircuitRow => ({
  id, name: "x", interfaceType: null, tribText: null, counterpartText: null, notes: null, deviceName: null, deviceId: null,
  devicePositionOwn: null, devicePositionNext: null, updatedAt: "", mirrorOfId: null, ...o,
});
const port = (portId: string, transitText: string, linkId: string): TrunkPortRow => ({
  portId, portNumber: 1, fiberNumber: 1, rackId: "r", rackCode: "ODF1/1", rackDomain: "trunk", cableRouteName: null, transitText, transitLinkId: linkId, circuit: null,
});
const plan = (o: Partial<Parameters<typeof planPrefixNormalization>[0]>) =>
  planPrefixNormalization({ deviceCircuits: [], trunkPorts: [], library: [], devices: DEVICES, aliases: [], ...o });

test("Vị trí ODF (tiếp theo) ghi tên trơn -> đủ tiền tố, giữ ODF + Trib", () => {
  const p = plan({ deviceCircuits: [circ("c", { devicePositionNext: "ODF 5/8 (15,16) - IDC#1 (8/2/1)" })] });
  assert.equal(p.next[0].to, "ODF 5/8 (15,16) - ADN1.IDC#1 (8/2/1)");
});

test("đã đúng tên Danh mục -> không đổi; tên khớp NHIỀU thiết bị (PE#2) -> không đụng", () => {
  const p = plan({
    deviceCircuits: [
      circ("a", { devicePositionNext: "ODF 5/8 (15,16) - ADN1.IDC#1 (8/2/1)" }),
      circ("b", { devicePositionNext: "ODF 7/6 (07,08) - PE#2 (10/0/5)" }),
      circ("c", { devicePositionNext: "ODF 2/12 (07,08) - 48FO#1 ADN1 - T2-T3 (7,8)" }),
    ],
  });
  assert.equal(p.next.length, 0);
});

test("Chuyển tiếp 'AĐN1.' hay tên trơn -> đúng tên Danh mục, mỗi dòng transit riêng", () => {
  const p = plan({ trunkPorts: [port("p1", "ODF 5/9 (17,18) - AĐN1.IDC#2 (2/0/2)", "t1"), port("p2", "ODF 5/9 (17,18) - IDC#2 (2/0/2)", "t2")] });
  assert.deepEqual(p.transit.map((f) => f.to), ["ODF 5/9 (17,18) - ADN1.IDC#2 (2/0/2)", "ODF 5/9 (17,18) - ADN1.IDC#2 (2/0/2)"]);
});

test("Thư viện: đổi tên; trùng cùng ODF -> xóa dòng thừa; trùng KHÁC ODF -> mâu thuẫn, không đụng", () => {
  const p = plan({
    library: [
      { id: "L1", deviceName: "IDC#2", devicePosition: "2/0/2", odfPosition: "ODF 5/9 (17,18)" },
      { id: "L2", deviceName: "ADN1.IDC#1", devicePosition: "8/2/1", odfPosition: "ODF 5/8 (15,16)" },
      { id: "L3", deviceName: "IDC#1", devicePosition: "8/2/1", odfPosition: "ODF 5/8 (15,16)" },
      { id: "L4", deviceName: "ADN1.P2", devicePosition: "1/0/3", odfPosition: "ODF 9/10 (07,08)" },
      { id: "L5", deviceName: "P2", devicePosition: "1/0/3", odfPosition: "ODF 9/11 (01,02)" },
    ],
  });
  assert.deepEqual(p.libraryRename.map((f) => [f.id, f.to]), [["L1", "ADN1.IDC#2"]]);
  assert.deepEqual(p.libraryRemove.map((f) => f.id), ["L3"]);
  assert.equal(p.libraryConflicts.length, 1);
});

test("Tên luồng: chỉ thêm tiền tố cho tên thiết bị TRƠN trước '(', theo kiểu tiền tố tên đó đang dùng", () => {
  const bare = DEVICES.map((d) => d.name.replace(/^ADN1\./, ""));
  assert.equal(prefixBareDeviceTokens("100GE ADN1.P2 (16/0/2) - IDC#2 (9/1/0)", bare), "100GE ADN1.P2 (16/0/2) - ADN1.IDC#2 (9/1/0)");
  assert.equal(prefixBareDeviceTokens("10GE AĐN1.IDC#1 (8/2/1) - IDC#2 (2/2/1)", bare), "10GE AĐN1.IDC#1 (8/2/1) - AĐN1.IDC#2 (2/2/1)");
  // Đã có tiền tố (kể cả trạm khác) -> giữ nguyên
  assert.equal(prefixBareDeviceTokens("100GE ADN1.P2 (1/0/3) – 2T9.P2(4/0/3)", bare), "100GE ADN1.P2 (1/0/3) – 2T9.P2(4/0/3)");
  // Tên dài xét trước: không chèn tiền tố 2 lần
  assert.equal(prefixBareDeviceTokens("X - ASBR#2-MX2020 (15/0/3)", bare), "X - ADN1.ASBR#2-MX2020 (15/0/3)");
  // Không đứng trước "(" -> không phải tên thiết bị+port, giữ nguyên
  assert.equal(prefixBareDeviceTokens("GS mạng IDC#2 khu A", bare), "GS mạng IDC#2 khu A");
});
