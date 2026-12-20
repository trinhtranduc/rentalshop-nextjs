# Spec — hero.lead và chooseGuide cho mọi ngôn ngữ

Issue: #1819 · Status: done

1. `hero.lead`, `sections.chooseGuide`, `chooseGuide.*` có trong `locales/{en,de,es,fr,id,ja,ko,ru,th,zh,zh-TW}/landing.json`, cùng khoá, cùng thẻ (`<b>`, `<overlap>`, `<guide>`, `<features>`) với `vi`, không còn chữ Việt.
2. Mục hướng dẫn ở ngôn ngữ khác tiếng Việt: hai bài hướng dẫn là tiếng Việt nên `<overlap>` và `<guide>` hiện chữ thường, không link; `<features>` link tới trang tính năng của ngôn ngữ đó.
3. Bản tiếng Việt không đổi.
Ngoài phạm vi: bài hướng dẫn dịch cho từng ngôn ngữ (chủ trang đăng).
API: không đổi.
