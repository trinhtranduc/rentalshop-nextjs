# Spec

1. `Logo` với `showLabel` không render `<h1>`; chữ giữ nguyên class.
2. Trang bài sinh một `<script type="application/ld+json">` `Article`: headline, description, datePublished, dateModified, inLanguage, image (nếu có), author và publisher là Organization AnyRent, mainEntityOfPage là URL tuyệt đối của bài.
3. Nếu bài có H2 là mục hỏi đáp (khớp từ khoá của một trong 12 ngôn ngữ công khai), mỗi câu hỏi trong mục đó cho một `Question` với `acceptedAnswer`: câu hỏi là H3/H4 kết thúc bằng dấu hỏi (đáp án là các đoạn tới tiêu đề kế tiếp) hoặc đoạn mở bằng chữ đậm kết thúc bằng dấu hỏi (đáp án là phần còn lại của đoạn và các đoạn sau cho tới câu hỏi kế).
4. Không có mục hỏi đáp hoặc không có cặp hợp lệ: không sinh `FAQPage`.
5. Nội dung JSON-LD thoát `<` thành `<`.
Ngoài phạm vi: nội dung bài, trang không phải bài.
