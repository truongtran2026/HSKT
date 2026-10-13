# Checklist khía cạnh BT — Khả năng bảo trì

Bối cảnh: người duy trì là kỹ sư viễn thông làm cùng Claude Code. Mỗi phiên
làm việc mới phải hiểu được code nhanh. File khổng lồ và code lặp làm lỗi cũ
quay lại (architecture.md ghi nhiều lần "lỗi đã sửa ở chỗ A lặp lại ở chỗ B").

## File quá lớn
- `components/odf-device/DeviceCircuitList.tsx` (~3000 dòng), `components/odf-trunk/PortTable.tsx` (~2700 dòng), `DevicePositionMapClient.tsx`, `DeviceCategoryClient.tsx`, `DataQualityClient.tsx`.
- Không đề xuất "viết lại". Hãy chỉ ra cụ thể các khối HÀM THUẦN (không dùng hook/state, chỉ biến đổi dữ liệu) có thể tách ra `lib/` kèm test mà không đổi hành vi, và các component con tự chứa có thể tách file. Ghi số dòng từng khối.

## Code lặp
- Vòng lặp phân trang `pageSize = 1000` chép ở nhiều file `lib/` → 1 hàm dùng chung.
- Hằng số/kiểu lặp lại: `VALID_ROLES`, `type Role` ở nhiều route API; nhãn vai trò.
- Logic parse tọa độ ODF/transit lặp giữa `lib/parsers/transit-text.ts`, `lib/deviceNotes.ts`, component.
- Dropdown/ô lọc tự viết thay vì dùng component chung (vi phạm QUY ĐỊNH CHUNG mục 87, 88, 106 của architecture.md).

## Code chết và lỗi thời
- Export không ai import: với mỗi `export function|const` trong `lib/`, `grep -rn "tenHam" app components lib scripts` đếm nơi dùng.
- Component/route không còn được liên kết (vd `PagePlaceholder.tsx`).
- Comment mâu thuẫn với code hiện tại (vd middleware nói "chưa có app/api/" trong khi đã có).
- `package.json` chứa hơn 20 lệnh script dùng một lần để sửa dữ liệu đã chạy xong — có nên gom nhóm/ghi chú trạng thái không. Đây là đề xuất, cần duyệt, vì người dùng có thể vẫn chạy lại.

## Kiểu dữ liệu
- `any`, `as any`, `@ts-ignore`, ép kiểu `as` nhiều lớp. `lib/database.types.ts` viết tay có còn khớp migration mới nhất không (đối chiếu cột thêm sau `20260801`).

## Lưu ý phân loại
- Tách hàm thuần + test, gom code lặp trong `lib/`, xóa code chết đã chứng minh không dùng → `không` cần duyệt.
- Tách nhỏ component lớn, đổi cấu trúc thư mục, xóa script khỏi `package.json` → `có` (thay đổi lớn hoặc ảnh hưởng thói quen người dùng).
