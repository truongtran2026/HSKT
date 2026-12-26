// Tải HẾT một bảng vượt giới hạn 1000 dòng/lần của PostgREST, nhưng tải các
// trang SONG SONG thay vì trang này xong mới tới trang sau (2026-12-26, người
// dùng báo web chậm). Đo thật: 7.632 port = 8 trang, nối đuôi mất ~2,7 giây,
// song song còn ~0,8 giây — và gần như trang nào của app cũng cần bảng này.
//
// Không hỏi trước tổng số dòng (count) vì phải tốn thêm 1 lượt gọi. Thay vào
// đó gọi luôn 1 loạt `parallel` trang; trang nào trả về thiếu 1000 dòng nghĩa
// là đã hết bảng. Dữ liệu tăng vượt `parallel` trang thì tự gọi loạt tiếp theo,
// nên con số `parallel` chỉ ảnh hưởng tốc độ, KHÔNG BAO GIỜ làm sót dòng.
//
// BẮT BUỘC: `getPage` phải có .order() ổn định (có "id" ở cuối), nếu không 2
// trang liền kề có thể trùng/sót dòng — xem lib/trunkPorts.ts.
export const PAGE_SIZE = 1000;

// Dùng khi một trang gọi tải dữ liệu SỚM rồi mới `await` ở phần Suspense bên
// dưới. Nếu lời gọi lỗi trước lúc được await, Node coi là "lỗi không ai xử lý".
// Hàm này chỉ chặn cảnh báo đó — nơi await sau vẫn nhận đúng lỗi như thường.
export function startEarly<T>(promise: Promise<T>): Promise<T> {
  promise.catch(() => {});
  return promise;
}

export async function fetchAllPages<T>(
  getPage: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
  parallel = 3
): Promise<T[]> {
  const all: T[] = [];
  for (let start = 0; ; start += parallel) {
    const results = await Promise.all(
      Array.from({ length: parallel }, (_, i) => {
        const from = (start + i) * PAGE_SIZE;
        return getPage(from, from + PAGE_SIZE - 1);
      })
    );
    for (const { data, error } of results) {
      if (error) throw error;
      const page = (data ?? []) as T[];
      all.push(...page);
      if (page.length < PAGE_SIZE) return all;
    }
  }
}
