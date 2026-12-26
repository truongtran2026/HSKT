# Checklist khía cạnh BM — Bảo mật & phân quyền

Bối cảnh: app public trên Vercel (`hskt.vercel.app`). Anon key nằm trong
bundle trình duyệt nên AI CŨNG gọi được REST API của Supabase trực tiếp,
không cần qua app. Vì vậy RLS là chốt chặn duy nhất có ý nghĩa với dữ liệu.

## RLS và policy
- Mọi bảng trong `public` (kể cả bảng thêm SAU migration `20260806000001_authenticated_rls.sql`, vd `report_history`, `device_categories`) đều `enable row level security` và có policy theo đúng 3 vai trò.
- Không còn policy kiểu `using (true)` cho `anon` hay `mvp_allow_all` sót lại. Tìm: `grep -rn "using (true)\|to anon\|mvp_allow_all" supabase/migrations`.
- `operator` được sửa/xóa TỪNG luồng nhưng không xóa cả rack/thiết bị — đối chiếu policy delete trên `racks`, `devices`, `ports`.
- Hàm `security definer` (RPC xóa ở `20260804000003`) có `set search_path` và tự kiểm tra role bên trong không? Hàm security definer bỏ qua RLS của người gọi.
- View (nếu có) có `security_invoker` không.

## Route API và service role key
- `lib/supabaseAdminServer.ts` chỉ được import trong `app/api/**/route.ts`, và mỗi handler gọi `requireAdmin()` TRƯỚC khi dùng. Tìm: `grep -rn "supabaseAdminServer\|SERVICE_ROLE" app components lib`.
- Không biến bí mật nào có tiền tố `NEXT_PUBLIC_` ngoài URL/anon key.
- `proxy.ts` (trước Next 16 là `middleware.ts`): matcher có chừa lọt route nào không. Khi chưa đăng nhập, route `/api/*` trả gì (redirect HTML hay 401 JSON) và nơi gọi `fetch` xử lý thế nào.
- Kiểm tra đầu vào route (id, role, mật khẩu): giới hạn hợp lý, không tin dữ liệu client.

## Phía trình duyệt
- `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`.
- Dữ liệu người dùng nhập có bị chèn vào URL/href không mã hóa.
- Đọc file Excel người dùng tải lên (trang import-export): thư viện `xlsx@0.18.5` trên npm có lỗ hổng đã công bố (prototype pollution, ReDoS), bản vá chỉ phát hành qua CDN của SheetJS. Đánh giá mức rủi ro THEO THỰC TẾ: ai được tải file lên, file từ đâu.

## Phụ thuộc
- `npm audit --omit=dev --json`: chỉ báo lỗ hổng ảnh hưởng runtime thật, ghi rõ gói nào, đường đi phụ thuộc, có bản vá không.
- Phiên bản `next`: đối chiếu với các lỗ hổng proxy (middleware)/RSC đã biết của dòng 16.x.

## Lưu ý phân loại
- Sửa policy/RLS = đổi schema → `Cần người dùng duyệt: có`. Viết sẵn đoạn SQL đề xuất trong "Hướng sửa".
- Sửa code route/middleware không đổi CSDL → thường `không`.
