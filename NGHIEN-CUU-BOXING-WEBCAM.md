# Nghiên cứu game boxing 3D 1v1 góc nhìn thứ nhất qua webcam

**Online** ghép hai người qua mã phòng, mỗi người điều khiển một nhân vật bằng webcam riêng. **Offline** cho một người dùng webcam đấu với bot trên máy. Cả hai chế độ dùng võ đài, nhân vật và va chạm 3D ở góc nhìn thứ nhất. Nghiên cứu tiếp tục theo giả định triển khai trên trình duyệt với TypeScript, Three.js, MediaPipe Pose Landmarker Lite và một server trận đấu. Thư mục ban đầu chưa có mã nguồn. Các mốc hiệu năng dưới đây cần kiểm chứng trên thiết bị thật.

## Kiến trúc thời gian thực

| Thành phần | Thiết kế |
| --- | --- |
| Camera và nhận diện | Lấy khung webcam mới nhất, chạy nhận diện trong Web Worker, trả về tư thế có timestamp và lệnh game. |
| Góc nhìn và võ đài | Three.js vẽ từ tầm mắt của nhân vật, với găng tay 3D của mình ở tiền cảnh và đối thủ trong võ đài. Mỗi khung vẽ sử dụng tư thế mới nhất của người chơi và nội suy chuyển động của đối thủ. |
| Luật và va chạm | Module TypeScript dùng chung chạy **60 tick/giây**. Mô phỏng giữ vị trí 3D của nhân vật, trạng thái hành động, vùng va chạm và điểm. |
| Offline | Trình duyệt chạy mô phỏng. Bot quan sát trạng thái trận rồi phát các lệnh qua cùng giao diện đầu vào và cùng luật hành động. |
| Online | Client phản hồi cử chỉ tại chỗ. Server nhận lệnh hai bên, chạy mô phỏng 60 Hz và quyết định va chạm, máu và kết quả. Ảnh webcam chỉ được xử lý trên máy người chơi. |

Dùng avatar 3D cách điệu dạng GLB với bộ xương xác định trước. `GLTFLoader` tải mô hình và `SkinnedMesh` biến dạng lưới theo xương. Dùng `WebGLRenderer` và kiểm tra hỗ trợ WebGL 2 trước khi vào trận. Vẽ theo tần số quét của màn hình, nhắm **60 fps** cho cấu hình chuẩn và tận dụng 90–120 Hz khi phần cứng đáp ứng. Giảm độ phân giải vẽ, chất lượng bóng và hiệu ứng nếu GPU quá tải để duy trì nhịp khung hình. [Three.js GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html), [Three.js SkinnedMesh](https://threejs.org/docs/pages/SkinnedMesh.html), [Three.js WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html), [API requestAnimationFrame](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame).

## Góc nhìn thứ nhất

- Đặt `PerspectiveCamera` ở tầm mắt của nhân vật. Camera đi theo vị trí trong võ đài và hướng mặt của nhân vật. Lấy hướng nhìn từ trạng thái mô phỏng để góc nhìn ổn định khi webcam bị rung hoặc mất dấu. Webcam cung cấp đầu vào điều khiển, còn camera ảo dựng toàn bộ cảnh trận đấu. [Three.js PerspectiveCamera](https://threejs.org/docs/pages/PerspectiveCamera.html).
- Dùng lớp hiển thị riêng cho cẳng tay và găng 3D của người chơi, ẩn đầu và thân của chính nhân vật khỏi camera tại chỗ. Đối thủ online vẫn thấy avatar đầy đủ. Áp dụng pose mới nhất lên tay và găng ở mỗi khung vẽ. Khi vào pha đánh, khớp đường đi và thời điểm chạm của găng hiển thị với pha va chạm trong mô phỏng 3D. [Three.js Layers](https://threejs.org/docs/pages/Layers.html).

## Từ webcam tới avatar và lệnh game

1. Xin quyền video qua `getUserMedia` trên HTTPS hoặc localhost. Bắt đầu với yêu cầu 640 × 480 @ 60 fps, đọc cấu hình thực tế bằng `getSettings()` và chấp nhận mức thực tế 30 fps khi camera giới hạn. Dừng track khi rời chế độ chơi. [Chuẩn Media Capture and Streams](https://www.w3.org/TR/mediacapture-streams/), [tài liệu getUserMedia](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia).
2. Dùng `requestVideoFrameCallback` để lấy khung mới, hoặc kiểm tra `video.currentTime` trong vòng vẽ nếu API này thiếu. Chuyển `ImageBitmap` có timestamp đơn điệu sang worker. Chạy `detectForVideo` ở chế độ `VIDEO` với `numPoses: 1`. Giữ tối đa một khung chờ mới nhất, giải phóng khung bị thay và khung đã xử lý. Mở camera, tải mô hình và chạy vài lượt suy luận trước khi đếm ngược vào trận. [API callback khung hình](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback), [mẫu Pose Landmarker trong worker của Google](https://github.com/google-ai-edge/mediapipe-samples-web/blob/main/src/workers/pose-landmarker.worker.ts).
3. MediaPipe ước lượng 33 điểm, gồm `worldLandmarks` có gốc ở giữa hai hông. Webcam RGB một ống kính cung cấp ảnh 2D. Độ sâu là ước lượng của mô hình, còn các tọa độ 3D là tương đối với cơ thể. Game tự xác định vị trí gốc của avatar trong võ đài. Dùng độ hiển thị của từng điểm khi chọn dữ liệu để điều khiển xương. [Pose Landmarker cho Web](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web).
4. Hiệu chuẩn tư thế trung tính khi người chơi đứng vào khung. Dùng hướng giữa các điểm hông, vai, khuỷu và cổ tay để tính góc quay xương theo hệ trục của avatar. Giữ chiều dài xương theo mô hình đã dựng. Hiệu ứng gương của hình xem trước chỉ áp dụng vào phần hiển thị tương ứng. Với avatar tại chỗ, cập nhật ngay khi có pose mới và chỉ làm mượt nhẹ nếu cần. Với điểm bị khuất trong chốc lát, giữ tư thế hợp lệ gần nhất rồi chuyển dần về trung tính nếu tín hiệu vẫn mất.
5. Biến các vùng tay tương đối với hai vai thành nút ảo điều khiển đòn trái, đòn phải và giữ thủ. Mỗi lần vào vùng chỉ phát một lệnh đánh và rời vùng mới kích hoạt lại. Thả thủ khi rời vùng hoặc mất nhận diện. Lấy chuyển động theo nhịp camera và vẽ theo nhịp màn hình. Ví dụ, màn hình 120 Hz vẫn hiển thị mượt hơn khi webcam chỉ cấp khung 30 Hz, nhưng game chỉ nhận dữ liệu webcam mới ở nhịp thực tế của nguồn.
6. Ánh xạ độ nghiêng thân người so với tư thế trung tính thành lệnh tiến, lùi hoặc đi ngang theo trục của avatar. Mô phỏng 3D dịch chuyển avatar trong võ đài theo lệnh và giới hạn tốc độ của game.

## Va chạm 3D và đồng bộ online

- **Va chạm và tính điểm.** Dùng hình cầu cho găng ảo và các thể tích đơn giản quanh thân avatar trong không gian võ đài. Mỗi động tác có quỹ đạo va chạm 3D theo pha của game. Mô phỏng kiểm tra đoạn chuyển động của găng giữa hai tick để tránh bỏ lọt va chạm nhanh. Một đòn chỉ trừ máu một lần khi trúng vùng hợp lệ và đối thủ chưa thủ. Tính các đòn cùng tick trên cùng trạng thái đầu tick, rồi cập nhật máu. Hết giờ thì so máu còn lại, bằng nhau tính hòa.
- **Phản hồi tức thời.** Hiện động tác của người chơi ngay trên máy và gửi lệnh cùng lúc. Client gửi loại lệnh, số thứ tự và tick server mới nhất mà nó thấy lúc phát lệnh. Server áp dụng các quy tắc của trận và gửi tick, lệnh đã xử lý cùng trạng thái chính thức. Client dùng phản hồi này để đồng bộ vị trí, pha động tác, máu và kết quả. Luồng pose từ webcam dùng để thể hiện avatar. Server dùng quỹ đạo ảo xác định từ lệnh hợp lệ để tính va chạm. Dùng cùng mốc pha cho animation của găng và vùng va chạm, rồi chỉnh pha hiển thị theo tick server trên cả hai máy.
- **Sự kiện trận và pose.** Dùng kênh tin cậy cho lệnh đánh, bật/tắt thủ, trúng đòn và bắt đầu/kết thúc hiệp. Gắn số thứ tự và hạn xử lý cho đầu vào để bỏ lệnh trùng hoặc quá cũ. Gửi bản cập nhật tự chứa gồm góc các xương chính ở 30 Hz, rồi thử 60 Hz khi camera và đường truyền đáp ứng. Mỗi gói có số thứ tự riêng để bên nhận bỏ gói cũ. Với đối thủ, bắt đầu nội suy với bộ đệm khoảng một chu kỳ gói, tăng nhẹ khi mạng dao động. Nếu thiếu gói kéo dài, giữ pose cuối rồi chuyển dần về tư thế trung tính.
- **Đường truyền.** Ưu tiên thử WebTransport qua HTTP/3, dùng stream cho sự kiện tin cậy và datagram cho pose có thể thay thế. Nếu trình duyệt hoặc đường truyền thiếu hỗ trợ, dùng WebSocket bảo mật (WSS). Khi dùng WebSocket, theo dõi `bufferedAmount` và chỉ giữ pose mới nhất chưa gửi, vì gói đã xếp hàng vẫn có thể làm chậm các gói sau. Đặt server gần hai người chơi và so sánh phân vị độ trễ cao của hai phương án trên cùng điều kiện mạng. Khi nối lại, gửi toàn bộ trạng thái hiện hành trước khi nhận lệnh mới. [Chuẩn WebTransport của W3C](https://www.w3.org/TR/webtransport/), [chuẩn WebSocket của WHATWG](https://websockets.spec.whatwg.org/#dom-websocket-bufferedamount).

## Mục tiêu độ trễ và cách đo

Đo sau khi mô hình đã tải, trên cấu hình chuẩn có webcam 60 fps, màn hình 60 Hz trở lên và kết nối online với RTT tới server khoảng 40–60 ms. Mốc là phân vị 95 (p95) để nhìn thấy các lần phản hồi chậm. Chưa có số đo thực nghiệm.

| Mốc | Mục tiêu ban đầu |
| --- | ---: |
| Suy luận pose trong worker, tính riêng thời gian chuyển khung | ≤ 16 ms |
| Ánh xạ pose lên xương và cập nhật scene, chưa tính chờ vẽ | ≤ 3 ms |
| Thời gian giữa hai khung vẽ trên màn hình 60 Hz | ≤ 18 ms |
| Từ lúc trình duyệt nhận khung kích hoạt tới lúc gửi khung avatar đi vẽ | ≤ 50 ms |
| Từ cử chỉ thật đến găng 3D chuyển động trên màn hình tại chỗ, offline và online | ≤ 80 ms |
| Từ phát lệnh tới client nhận xác nhận lệnh của server qua mạng | ≤ 110 ms |
| Từ cử chỉ trên máy A tới đối thủ thấy avatar chuyển động trên màn hình B | ≤ 150 ms |

- Gắn timestamp lúc nhận khung, trước và sau suy luận, khi pose về luồng chính, lúc gửi lệnh, lúc nhận xác nhận và lúc gửi khung đi vẽ. Ghi số khung camera nhận được, số khung bỏ, tuổi của pose khi dùng và tỷ lệ lỡ nhịp. Web có thể đo riêng thời gian xử lý phần mềm. Dùng camera tốc độ cao quay cử chỉ cùng màn hình để đo độ trễ đến hình ảnh thật. Với online, quay đồng thời cử chỉ của A và màn hình của B trong cùng phép thử để tránh sai số do đồng hồ hai máy.
- Chạy ít nhất 100 lần kích hoạt mỗi cấu hình, ghi p50/p95/p99, cùng số lần nhận đúng, bỏ sót và kích hoạt nhầm. So camera 30/60 fps, suy luận CPU/WASM và GPU, khi võ đài chạy đủ hiệu ứng. Chọn chế độ có độ trễ từ cử chỉ tới màn hình thấp hơn và giữ mức nhận diện ổn định. GPU dùng chung cho suy luận và render có thể làm lợi thế của một bước biến mất ở toàn bộ luồng.
- Với hai thiết bị, đo lại khi RTT 20/60/120 ms, thêm dao động và mất gói. So tuổi pose, thời gian xác nhận, tỷ lệ lỡ nhịp vẽ và kết quả trận giữa WebTransport và WSS. Ghi riêng thời gian đến lúc avatar bắt đầu động tác, lúc xác nhận lệnh và lúc tính trúng đòn. Luật game có thể đặt pha hiệu lực sau lúc bắt đầu động tác.

## Kiểm chứng bản đầu

| Hạng mục | Điều kiện kiểm tra |
| --- | --- |
| Webcam và avatar | Avatar theo tay đúng bên khi xem trước dạng gương. Thử ánh sáng yếu, che tay, rời khung, camera chỉ có 30 fps và quyền camera bị từ chối. |
| Góc nhìn thứ nhất | Kiểm tra online và offline đều nhìn từ tầm mắt của nhân vật. Găng đúng bên, chuyển động khi đánh và thủ, không bị cắt khi đưa sát camera. Thử áp sát đối thủ, lùi vào dây võ đài và tạm mất dấu webcam. |
| Võ đài và va chạm | Xác minh đánh hụt theo chiều sâu, lướt qua giữa hai tick, đỡ đòn, chạm đồng thời và tính điểm đúng một lần. Phát lại cùng chuỗi lệnh trong client offline và server để so kết quả. |
| Offline với bot | Chơi trọn trận khi server trận đấu đã dừng. Để tải lại không có Internet, lưu sẵn ứng dụng, mô hình, WASM và GLB bằng service worker sau lần tải đầu. Tắt Internet rồi tải lại và chơi trọn trận để kiểm tra. [Hướng dẫn MediaPipe cho Web](https://developers.google.com/edge/mediapipe/solutions/setup_web), [chuẩn Service Workers](https://www.w3.org/TR/service-workers/). |
| Online 1v1 | Dùng hai thiết bị và camera riêng. Xác minh vào phòng, cả hai máy nhận cùng kết quả, phục hồi sau mất mạng và các gói pose cũ không phát lại trên avatar. |

Thử võ đài 3D ở góc nhìn thứ nhất với găng tay điều khiển qua webcam ngay từ đầu để đo chi phí đồ họa và nhận diện khi chạy đồng thời. Tiếp theo hoàn thành một trận với bot bằng bộ mô phỏng 60 Hz, rồi đưa bộ mô phỏng lên server và đo trận online trên hai thiết bị.

## Cân bằng va chạm và âm thanh

- **Va chạm.** Khi hai vật thể di chuyển nhanh, chúng có thể xuyên qua nhau giữa hai tick dù không chồng lấn ở hai đầu. Quét thể tích hình cầu của găng trong pha có hiệu lực và tính đến chuyển động của vùng nhận đòn trong cùng tick. Khi có nhiều vùng giao nhau, chọn tiếp xúc hợp lệ sớm nhất và chỉ giải quyết một lần cho mỗi đòn. Với tiếp xúc đầu tick và tiếp xúc sát rìa, đặt kỳ vọng rõ trong kiểm thử để tránh khác biệt do sai số số thực. [Tài liệu va chạm 3D của Box3D](https://box2d.org/documentation3d/md_collision.html).
- **Máu và thủ.** Xem sát thương, mức giảm sát thương khi đỡ và thời gian hồi là tham số cần thử với bot và người chơi. Ghi thời lượng trận, số đòn trúng trước khi hết máu, tỷ lệ đòn bị đỡ và thời gian giữ thủ. So các lượt chỉ giữ thủ, đánh liên tục và xen kẽ đánh với thủ. Nếu nhịp trận cần chỉnh, thay từng nhóm tham số rồi chạy lại cùng kịch bản để thấy tác động.
- **Âm thanh.** Tạo hoặc gọi `AudioContext.resume()` trong thao tác bấm bắt đầu, rồi kiểm tra trạng thái `running`. Gắn tiếng vung găng vào pha đánh và gắn tiếng trúng, đỡ hoặc hụt vào kết quả mô phỏng. Cho tiếng chuông, đếm ngược, kết hiệp và âm nền đi qua bộ trộn có điều khiển âm lượng. Dùng `GainNode.gain` với đường tăng và giảm biên độ theo `AudioContext.currentTime` để vào và tắt tiếng mượt, kể cả khi nhiều hiệu ứng phát cùng lúc. [Chính sách tự phát của Chrome](https://developer.chrome.com/blog/autoplay#web_audio), [chuẩn Web Audio của W3C](https://www.w3.org/TR/webaudio-1.0/#AudioParam).

| Hạng mục | Kịch bản kiểm tra |
| --- | --- |
| Va chạm | Găng cắt qua vùng nhận đòn giữa hai tick, mục tiêu di chuyển ngang, găng sát mép, ngoài tầm theo chiều sâu, găng giao nhau với nhiều vùng, và hai nhân vật ra đòn cùng tick. Kiểm tra mỗi đòn chỉ cho một kết quả. |
| Máu và thủ | Bật hoặc thả thủ ngay trước và sau lúc chạm. Kiểm tra mức máu tương ứng với trúng, đỡ và hụt. Thử khi máu còn rất ít, khi cả hai cùng hết máu và khi hết giờ. So kết quả khi phát lại cùng chuỗi lệnh. |
| Âm thanh | Dùng phiên trình duyệt mới để thử bật âm qua nút bắt đầu. Nghe phân biệt vung, trúng, đỡ, hụt và các mốc của hiệp. Thử khi nhiều tiếng chồng nhau, tắt rồi bật lại âm, và bắt đầu trận mới để phát hiện tiếng trùng hoặc còn phát từ trận cũ. |
