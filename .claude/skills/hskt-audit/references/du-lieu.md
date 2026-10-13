# Checklist khía cạnh DL — Đúng đắn dữ liệu

Bối cảnh: dữ liệu thật của trạm ADN1 (hơn 2000 port trung kế, hơn 2000
luồng, hàng trăm transit link). Sai ở đây nghĩa là kỹ sư ra trạm đấu nhầm sợi.

## Giới hạn 1000 dòng của PostgREST
- Supabase mặc định chỉ trả tối đa 1000 dòng mỗi lần `select`, KHÔNG báo lỗi khi cắt. Mọi truy vấn có thể trả >1000 dòng phải phân trang (`.range()` lặp) hoặc lọc hẹp.
- Tìm truy vấn không phân trang: `grep -rn "\.from(\"" components lib app` rồi loại những chỗ có `.range(`, `.eq("id"`, `.single()`, `.maybeSingle()`, `.limit(` nhỏ, hoặc lọc theo 1 rack/1 thiết bị.
- Bảng nguy cơ cao: `ports`, `circuits`, `port_circuit_links`, `transit_links`, `device_position_map`.
- Kiểm tra cả vòng lặp phân trang hiện có: điều kiện dừng đúng không (`data.length < pageSize`), có `order()` ổn định không (phân trang không có order có thể trùng/sót dòng).

## Ghi nhiều bước không nguyên tử
- Một thao tác nghiệp vụ (chuyển tuyến, tạo luồng mirror, xóa luồng kèm link) gọi nhiều lệnh `insert/update/delete` nối tiếp từ trình duyệt: nếu lệnh giữa chừng lỗi (mất mạng, RLS chặn) thì dữ liệu dở dang ra sao? Có hoàn tác/báo lỗi rõ không?
- Ghi lại các chuỗi như vậy kèm hậu quả cụ thể. Đề xuất RPC Postgres là đổi schema → cần duyệt.

## Lỗi Supabase bị bỏ qua
- `const { data } = await supabase...` không đọc `error`: lỗi RLS/mạng bị coi như "không có dữ liệu" → UI hiện trống thay vì báo lỗi. Tìm: `grep -rn "const { data } = await" components lib app`.
- `error` có được dịch qua `lib/translatePgError.ts` trước khi hiện cho người dùng không.

## Bất biến của dự án (CLAUDE.md, nguyên tắc 1–3)
- 1 dòng = 1 port. Không chỗ nào ghi gộp Tx/Rx vào 1 bản ghi.
- Gộp hiển thị (rowspan) chỉ khi 2 port LIÊN TIẾP cùng `circuit_id`. Sợi không liền kề hoặc 1 sợi → tên luồng hiện đủ trên từng dòng.
- `transit_links`, `response_plan_port_id`, `counterpart_port_id` là optional — form không được chặn lưu khi trống.

## Đồng bộ mirror / liên kết 2 chiều
- `lib/mirrorTrunkCircuits.ts`, `lib/circuitPairSync.ts`, `lib/deviceDeviceSync.ts`: sửa 1 phía có cập nhật phía kia không, có thể tạo vòng lặp đồng bộ hay bản ghi mồ côi không.

## Lưu ý phân loại
- Thêm phân trang/đọc `error` trong code → `không` cần duyệt.
- Cần RPC/transaction mới, ràng buộc mới, hoặc chạy script sửa dữ liệu → `có`.
