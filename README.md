# MotionLab 3D

Sân tập 3D chạy trên trình duyệt với Three.js và MediaPipe. Nhân vật Nova hỗ trợ đi, chạy, nhảy, đổi màu và phản chiếu chuyển động từ camera. Có thể dùng GLB hoặc glTF kèm BIN và ảnh của nhân vật có rig tương thích Mixamo.

## Chạy trên máy

Dùng Node.js 22.12 trở lên (đã thử với Node 24). Chạy `npm install` rồi `npm run dev` và mở địa chỉ localhost do Vite hiển thị. Dùng `npm run build` để tạo thư mục `dist`, sau đó `npm run preview` để xem bản build.

- Dùng WASD hoặc các phím mũi tên để đi, giữ Shift để chạy và nhấn Space để nhảy. Kéo chuột để xoay, cuộn để thu phóng.
- Chọn **1:1 Live Sync**, cấp quyền camera và đứng sao cho thấy cả bàn tay, bàn chân. Chọn **Hiệu chuẩn 1:1**, nhập chiều cao nếu biết rồi dang tay chữ T trong 3 giây. Chọn **Bàn phím** để tắt camera.

## Giới hạn và quyền riêng tư

Cần WebGL 2 và trình duyệt hiện đại. Webcam cần HTTPS hoặc localhost. Ứng dụng xử lý video và tệp nhân vật trên thiết bị. Camera đơn chỉ ước lượng độ sâu, kích thước và chuyển động khi khớp bị che. Tốc độ và độ trễ phụ thuộc thiết bị. Nova thể hiện chớp mắt và độ mở miệng bằng đèn. Biểu cảm chi tiết cần nhân vật có morph target tương thích.

## Nguồn và giấy phép

- [Nova.glb](public/models/Nova.glb) gồm hình học, bộ xương và ba chuyển động tạo riêng cho dự án, phát hành theo [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Không kèm Xbot, Soldier hoặc hoạt ảnh tải từ Mixamo. Sân tập, bầu trời, trang bị và logo được dựng trong dự án.
- Google MediaPipe Tasks Vision, [Pose Landmarker Lite](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task) và [Face Landmarker](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task) phiên bản FP16 v1 dùng [Apache 2.0](https://github.com/google-ai-edge/mediapipe/issues/6355#issuecomment-5997480830). Xem [thông báo quyền riêng tư](https://developers.google.com/edge/mediapipe/solutions/privacy) về số liệu hiệu năng của MediaPipe.
- Three.js và meshoptimizer dùng MIT, Draco dùng Apache 2.0, Inter dùng SIL OFL 1.1, Lucide và Feather dùng ISC và MIT. Bản build kèm văn bản giấy phép và thông báo tại `/notices.txt`.
