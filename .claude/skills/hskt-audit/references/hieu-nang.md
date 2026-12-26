# Checklist khía cạnh HN — Hiệu năng

Bối cảnh: Vercel vùng `sin1`, Supabase cloud. Người dùng mở app trên máy cơ
quan và laptop, nhiều trang tải toàn bộ port/luồng của trạm mỗi lần vào.

## Kích thước bundle phía trình duyệt
- Chạy `npm run build` (được phép, không ghi CSDL) và đọc cột "First Load JS". Trang nào >250 kB cần tìm nguyên nhân.
- Thư viện nặng bị import tĩnh vào Client Component dùng chung: `xlsx` (~400 kB chưa nén, chỉ cần khi bấm Export/Import), `recharts` (chỉ Dashboard), `fastest-levenshtein`. Đề xuất `await import("xlsx")` lúc bấm nút hoặc `next/dynamic`.
- Tìm: `grep -rn "from \"xlsx\"\|from \"recharts\"" components lib app`, rồi lần ngược xem component nào kéo theo.

## Truy vấn
- `await` tuần tự cho các truy vấn độc lập trong Server Component → nên `Promise.all`.
- Tải nguyên bảng chỉ để đếm/lọc 1 phần (dùng `count: "exact", head: true` hoặc lọc phía server).
- Cùng 1 dữ liệu bị tải 2 lần trên cùng trang (layout + page, hoặc 2 component con).
- N+1: gọi Supabase trong vòng lặp.
- `select("*")` trên bảng nhiều cột khi chỉ cần vài cột.

## Middleware và layout
- `proxy.ts` (trước Next 16 là `middleware.ts`) gọi `supabase.auth.getUser()` (gọi mạng tới Supabase Auth) cho MỌI request khớp matcher — kể cả prefetch. `app/layout.tsx` lại gọi `getUser()` lần nữa. Đánh giá chi phí thật; lưu ý `getUser()` là lựa chọn bảo mật có chủ đích, không đề xuất đổi sang `getSession()`.

## Render phía client
- Bảng hàng nghìn dòng render một lần không ảo hóa, lọc/sắp xếp tính lại mỗi lần gõ phím mà không `useMemo`.
- State lớn đặt ở component gốc làm render lại toàn bộ bảng khi gõ 1 ô.

## Lưu ý phân loại
- Đo trước khi kết luận. Ghi số liệu đo được (kB, số truy vấn, số dòng) vào "Bằng chứng".
- Đổi cách import, gộp `Promise.all` → `không` cần duyệt. Ảo hóa bảng, đổi hành vi tải dữ liệu người dùng thấy được → `có`.
