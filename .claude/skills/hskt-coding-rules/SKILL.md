---
name: hskt-coding-rules
description: "Quy ước bắt buộc khi viết/sửa code dự án HSKT (Next.js 14 App Router + TypeScript + Tailwind + Supabase, hồ sơ ODF trạm ADN1): chọn đúng Supabase client, phân trang qua giới hạn 1000 dòng, đọc lỗi Supabase, phân quyền viewer/operator/admin, các QUY ĐỊNH CHUNG về bảng/form/dropdown, cách viết comment, giới hạn không đổi schema. Dùng mỗi khi sửa hoặc thêm code trong app/, components/, lib/ của HSKT — kể cả sửa lỗi nhỏ, thêm tính năng, refactor. Không dùng cho việc rà soát (hskt-audit) hay kiểm tra sau sửa (hskt-verify)."
---

# Quy ước code HSKT

Các quy ước dưới đây đều sinh ra từ lỗi thật đã gặp (ghi trong
`architecture.md` / `docs/lich-su-thay-doi.md`). Làm đúng chúng là cách rẻ nhất
để lỗi cũ không quay lại.

## 1. Giới hạn cứng (không tự làm, phải hỏi người dùng)
- Không thêm/sửa bảng, cột, ràng buộc, RLS policy, hàm Postgres, migration. Lý do: CSDL là dữ liệu thật của trạm, và `CLAUDE.md` yêu cầu duyệt trước mọi thay đổi schema. Cần thì viết đề xuất (kèm SQL) vào biên bản.
- Không chạy `scripts/*.ts` hay bất kỳ lệnh ghi CSDL nào. Các script đó dùng service role key, bỏ qua RLS, ghi thẳng dữ liệu thật.
- Không thêm thư viện runtime mới nếu chưa được giao. Thư viện chỉ dùng lúc phát triển (lint/test) thì được, nếu nhóm sửa yêu cầu.

## 2. Nguyên tắc dữ liệu (tóm tắt CLAUDE.md, đọc bản gốc khi chạm tới bảng)
1. 1 bản ghi = 1 port/sợi. Gộp Tx/Rx chỉ ở tầng hiển thị (rowspan), chỉ khi 2 port LIÊN TIẾP cùng `circuit_id`.
2. Sợi không liền kề hoặc 1 sợi → hiện ĐỦ tên luồng trên từng dòng. Đây là lỗi hay gặp nhất khi bắt chước Excel.
3. `transit_links`, `response_plan_port_id`, `counterpart_port_id` là optional. Form không được chặn lưu khi trống.
4. `racks` dùng chung 2 domain (`trunk` / `device`).
5. Chỉ ADN1 được quản lý chặt. Trạm khác (kể cả 2T9) chỉ là tham chiếu text.

## 3. Chọn đúng Supabase client
| Nơi chạy | Dùng | Ghi chú |
| --- | --- | --- |
| Client Component (`"use client"`) | `supabase` từ `lib/supabase.ts` | Singleton trình duyệt, đọc phiên qua cookie. |
| Server Component, Route Handler | `await createSupabaseServerClient()` từ `lib/supabase-server.ts` | Tạo MỚI mỗi request. Cache lại sẽ rò phiên giữa người dùng. |
| Route Handler cần quyền admin (quản lý tài khoản) | `getSupabaseAdminServer()` từ `lib/supabaseAdminServer.ts` | CHỈ sau khi `requireAdmin()` (`lib/requireAdminApi.ts`) trả về không lỗi. Service role bỏ qua RLS. |
| Script CLI (`tsx scripts/...`) | `scripts/lib/supabaseAdmin.ts` | Không import vào app. |

Mọi client đều ép `fetch` `cache: "no-store"` và trang dùng
`export const dynamic = "force-dynamic"` — dữ liệu luôn là dữ liệu sống.

## 4. Truy vấn
- **Giới hạn 1000 dòng:** PostgREST cắt im lặng ở 1000 dòng. Truy vấn có thể vượt 1000 dòng (toàn bảng `ports`, `circuits`, `transit_links`, `device_position_map`, `port_circuit_links`) phải phân trang bằng hàm dùng chung trong `lib/` (tìm `fetchAllPages` — nếu chưa có thì dùng mẫu vòng lặp `.range()` có `order()` ổn định). Không tự chép thêm một vòng lặp nữa.
- **Luôn đọc `error`:** `const { data, error } = await ...; if (error) ...`. Không viết `const { data } = await ...` — lỗi RLS/mạng sẽ hiện thành "không có dữ liệu". Thông báo lỗi cho người dùng đi qua `lib/translatePgError.ts`.
- Truy vấn độc lập trong Server Component chạy song song bằng `Promise.all`.

## 5. Phân quyền
- 3 vai trò từ `user.app_metadata.role`: `viewer` (chỉ xem), `operator` (sửa/xóa TỪNG luồng), `admin` (mọi quyền). Không đọc role từ `user_metadata` — người dùng tự sửa được trường đó.
- Ẩn nút theo quyền bằng `components/ui/RoleGate.tsx` / `useRole()` từ `components/RoleProvider.tsx`. Đây chỉ là tiện ích UI, RLS mới chặn thật — nên vẫn phải xử lý lỗi RLS trả về.
- Route API trả JSON lỗi (401/403) chứ không redirect HTML, vì nơi gọi dùng `fetch(...).json()`.

## 6. QUY ĐỊNH CHUNG về UI (người dùng đã chốt, không tự làm khác)
| Quy định | Dùng | Nguồn |
| --- | --- | --- |
| Mọi bảng dữ liệu | Tiêu đề `components/ui/DataTh.tsx` (lọc, kéo dãn, kéo-thả cột) | architecture.md mục 80 |
| Dropdown chọn nhiều mục để lọc | `components/ui/GroupedMultiSelect.tsx`, không tự viết | mục 87 |
| Sắp xếp cột | Bấm tiêu đề cột: `lib/useSort.ts` + props sort của `DataTh`, không dùng `<select>` rời | mục 88 |
| Làm mới dữ liệu | `components/ui/RefreshButton.tsx` (`router.refresh()`), không polling | mục 90 |
| Form Thêm/Sửa có state nháp | Lưu nháp vào `sessionStorage`, khôi phục khi remount | mục 98 |
| Ô lọc / ô nhập có nút "×" | `components/ui/FilterInput.tsx` / `ClearableInput.tsx` | mục 106 |
| Xác nhận thao tác nguy hiểm | `lib/dangerousConfirm.ts`, `components/ui/DangerZone.tsx` | — |

Tra chi tiết: `grep -n "Mục 98\|^## 106" architecture.md docs/*.md`.

## 7. Comment và tên
- Comment tiếng Việt, giải thích TẠI SAO: bối cảnh, lỗi đã gặp, vì sao không làm cách hiển nhiên hơn. Người đọc là kỹ sư viễn thông.
- Khi sửa vì một mục trong tài liệu, ghi "xem architecture.md mục N" hoặc "docs/lich-su-thay-doi.md mục N" để lần sau tìm được ngữ cảnh.
- Giữ tên export và chữ ký hàm hiện có. Đổi tên thì sửa mọi nơi gọi trong cùng nhóm sửa.

## 8. Component lớn (PortTable, DeviceCircuitList...)
- Không viết lại. Muốn giảm kích thước: tách HÀM THUẦN (không hook, không state) ra `lib/` và viết test cho nó, rồi import lại. Hành vi không đổi, kiểm chứng được bằng test.
- Thêm tính năng mới vào các file này: đặt logic tính toán ở `lib/`, component chỉ gọi.

## 9. Test
- Test đặt cạnh file: `lib/foo.test.ts`, dùng `node:test` + `node:assert/strict`, chạy bằng `npm test` (tsx). Ưu tiên test hàm parse/chuẩn hóa văn bản (tọa độ ODF, transit text, mã rack) — đây là nơi lịch sử sửa lỗi dày nhất.
- Không test gọi Supabase thật.

## 10. Trước khi báo xong
Chạy `npx tsc --noEmit` và `npm test` (nếu có). Ghi kết quả vào biên bản.
Bộ kiểm tra đầy đủ (lint + build) do `hskt-qa` chạy qua skill `hskt-verify`.
