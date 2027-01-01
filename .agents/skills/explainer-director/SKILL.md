---
name: explainer-director
description: Phân tích toàn bộ kịch bản explainer, chia cảnh theo ý, chọn nhân vật, asset và chuyển động theo ngữ cảnh, lập storyboard và soạn project.json cho video-ai-engine. Dùng khi nhận kịch bản trực tiếp hoặc từ vi-explainer của knowledge-bases.
---

# Đạo diễn hình ảnh cho video-ai-engine

Làm việc từ gốc engine. Khi nhận bàn giao từ vi-explainer, tiếp tục từ kich-ban.md và ghi chú biên tập đã có. Giữ thư mục dự án, nguồn, ngôn ngữ, giọng và thời lượng đã duyệt. Không gọi lại bước viết bài. Nếu chỉ cần storyboard, dừng trước khi tạo project hoặc gọi dịch vụ giọng nói.

## Đọc toàn bài trước khi chọn hình

Tách VO khỏi VISUAL, SFX/NHỊP, nguồn và tiêu đề. Xác định câu hỏi chính, niềm tin ban đầu và điều người xem cần hiểu ở cuối. Lần theo đại từ, người kể, người được trích dẫn và trạng thái vật qua các đoạn. Phân biệt phủ định, giả định, ví dụ, bằng chứng và kết luận.

Với mỗi đoạn, mô tả ai muốn gì, điều gì thay đổi và chi tiết nào giúp thấy thay đổi ấy. Tách khi chuyển mục tiêu giải thích, không gian, thời điểm hoặc quan hệ cần thể hiện. Gộp nhiều câu cùng hành động. Giữ bố cục khi chỉ đổi người nói hoặc hé lộ kết quả. Một câu có thể trải qua nhiều cảnh nếu cắt đúng cụm nghĩa. Tránh cắt giữa từ phủ định và ý bị phủ định.

## Chọn cách kể rồi tra catalog

Đọc docs/CREATOR_PLAYBOOK.md, docs/DSL.md, docs/schemas/project.schema.json và docs/EXPLAINER.md. Dùng assets list với các pack đã build theo hướng dẫn. Xem gallery, kiểm tra phiên bản, rig và preset thực có. Dùng cùng tập pack khi validate và lock. Từ khóa chỉ giúp tìm ứng viên. Không giao quyết định cảnh cho suggestExplainer hoặc demo.mjs.

- Với ý dễ hiểu sai, cân nhắc hai cách minh họa. Chọn cách khiến người xem suy ra đúng quan hệ khi tắt tiếng. Loại hình trái VO, tiết lộ kết quả quá sớm hoặc biến tương quan thành nguyên nhân.
- Quy trình cần thấy thứ tự và hướng tác động. Đối chiếu cần giữ cùng điểm tham chiếu. Chỉ dùng biểu đồ định lượng khi có dữ liệu, đơn vị và nguồn phù hợp. Nếu thiếu hình, dùng sơ đồ hoặc chữ ngắn trung tính, ghi rõ giới hạn. Không bịa ID hay số liệu.
- Lập bảng vai xuyên cảnh gồm nhân vật, asset phiên bản đầy đủ, vị trí, giọng và trạng thái đạo cụ. Giữ nhận diện khi đổi cảnh. Người được nhắc đến không mặc nhiên là người nói. Giữ một giọng kể nếu đã duyệt. Cảnh có speech cần actor hợp lệ, chọn bố cục hỗ trợ actor. Không bỏ VO để dùng title hay comparison.
- Có thể lấy bố cục từ createExplainerScene. Rà lại từng slot, hosts, motions, keyframes và heading mặc định. Thay hoặc bỏ chi tiết thừa. Ghi đúng template DSL và content tương ứng. Giữ ghi chú đạo diễn và tên recipe ngoài JSON.

## Dàn động tác theo lời

Gắn từng động tác với cụm VO hoặc nhịp im lặng có chủ ý. Xác định trạng thái đầu, thay đổi và trạng thái cuối. Cho người nghe phản ứng sau thông tin mới. Chỉ tay về phía vật trên màn hình. Dùng keyframe để vật thay đổi đúng lúc được giải thích. Giữ camera tĩnh khi cần đọc hoặc so sánh. Chỉ di chuyển camera khi đổi trọng tâm. Kiểm tra vùng an toàn 5%, mặt và phụ đề.

Khi biên dịch `lock`, engine tự chạy `directNarration()` (và `sampleNarration()` khi render/preview) cho các cảnh có `speech` trừ `chart` và `trace-loop`: gắn `direction` theo từ khóa lời đọc và mốc `speech`, tự thêm camera push nhẹ cho cảnh `camera-static`, highlight thẻ `comparison`/`diagram`, vẽ dần đường nối `diagram` và focus đạo cụ đang được nhắc. Với đạo cụ muốn hưởng Auto Director mặc định, hãy để trống `keyframes` hoặc chỉ dùng tối đa 2 keyframe entrance đi từ `opacity: 0` đến `opacity: 1` trong `5s` đầu (tránh bỏ trống `opacity: 0` hoặc thêm keyframe đứng yên thừa khiến bộ lọc `simple` bỏ qua). Nếu cần tự biên đạo chuyển động riêng cho đạo cụ, hãy khai báo tường minh `> 2` keyframe.

Ước lượng theo tốc độ giọng nếu chưa có audio, đánh dấu mốc tạm. Khi có thời lượng thật, chỉnh clip, động tác, keyframe và tổng thời lượng. Dùng frame nguyên cục bộ, khoảng [đầu, cuối), không chồng speech hoặc motion cùng actor trên cùng kênh. Báo xung đột thời lượng còn lại thay vì cắt lời đã duyệt.

## Bàn giao và kiểm tra

Lưu storyboard.md trong thư mục video. Mỗi hàng ghi ID cảnh, đoạn VO nguyên văn, mục tiêu, bố cục và lý do chọn, vai và asset, cụm lời kích hoạt → frame → hành động, thời lượng, nguồn hoặc điểm cần kiểm tra. Ghép VO các hàng theo thứ tự và so khớp bản duyệt sau chuẩn hóa khoảng trắng. Đối chiếu trạng thái cuối cảnh trước với đầu cảnh sau.

Khi dựng, dùng cùng ID trong project.json. Chạy validate, sửa lỗi rồi trở lại quy trình prepare, lock và render của vi-explainer theo phạm vi yêu cầu. Khi làm độc lập dùng playbook. Kiểm tra hình trước, tại và sau các mốc đổi ý. CLI kiểm tra cấu trúc và tài nguyên, người dựng vẫn phải đối chiếu nội dung.

### Tình huống tự kiểm

- “Giá tăng, lương đứng yên” và “Giá không tăng, lương mới tăng” cùng nhắc giá và lương. Giữ hai nhãn cố định, chỉ cho chỉ báo bên giá đi lên ở câu đầu và bên lương ở câu sau. Không dùng mũi tên giảm cho đại lượng đứng yên.
- “Lan đưa thẻ cho Minh. Anh ấy lắc đầu. Cô cất nó đi.” Giữ một cảnh, Minh phản ứng sau khi thấy thẻ, thẻ trở về phía Lan. Không hiện biên lai thành công. Nếu là lời kể, không biến hai người thành hai giọng thoại.
- Với hai giọng đã duyệt ở 30 fps, A hỏi trong [0,60), B đáp trong [60,150). Tại frame 60 đổi talk/listen và người phát lời. Không giữ talk mặc định của A suốt cảnh.
