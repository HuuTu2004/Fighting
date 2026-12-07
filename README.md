# Fighting

MVP boxing 3D góc nhìn thứ nhất trên trình duyệt. Hai người vào cùng một phòng và đấu realtime trong một hiệp 60 giây. Server xác nhận va chạm, máu và kết quả. Video webcam được xử lý trên từng máy.

## Chạy trên máy

Cần Node.js 22.12 trở lên. Lần cài đầu tải mô hình MediaPipe Pose Landmarker Lite để ứng dụng phục vụ mô hình và WASM từ cùng máy chủ.

```sh
npm ci
npm run dev
```

Mở **http://localhost:3000** ở hai cửa sổ. Cửa sổ thứ nhất chọn **Create room**, cửa sổ thứ hai nhập mã hoặc mở link mời rồi chọn **Join room**. Trận tự bắt đầu sau ba giây. Dùng hai webcam hoặc dùng bàn phím trên một máy nếu trình duyệt không cho hai phiên mở cùng một camera.

## Chơi qua Internet

Chạy bản production trên máy chủ mà cả hai người truy cập được bằng HTTPS.

```sh
npm ci
npm run build
npm start
```

Mặc định server nghe ở cổng 3000. Đặt reverse proxy HTTPS trước server và chuyển tiếp kết nối WebSocket ở đường dẫn `/match`. Giữ nguyên header `Host` gốc khi chuyển tiếp. Nếu máy chủ đã có khóa và chứng chỉ tin cậy, có thể chạy HTTPS trực tiếp.

```sh
PORT=8443 TLS_KEY=/path/to/key.pem TLS_CERT=/path/to/fullchain.pem npm start
```

Cả hai người dùng cùng tên miền và cổng. Link mời mang theo mã phòng. Trình duyệt yêu cầu HTTPS hoặc localhost để cấp quyền webcam, kể cả khi hai máy ở cùng mạng LAN. Các phòng nằm trong bộ nhớ của một tiến trình Node.js và được xóa khi người cuối cùng rời phòng.

## Dùng điện thoại làm camera cho PC hoặc TV

1. Trên PC hoặc trình duyệt TV, mở game bằng địa chỉ **HTTPS mà điện thoại cũng truy cập được**. Trình duyệt hiển thị cần WebGL 2. Có thể chạy game trên PC rồi đưa hình ra TV qua HDMI.
2. Chọn **Use phone camera** và quét QR trên điện thoại. Link cũng có thể sao chép. Mỗi màn hình ghép với một điện thoại. Mã chờ có hiệu lực hai phút.
3. Trên điện thoại, chọn **Enable camera**, cấp quyền rồi để máy cố định sao cho thấy cả đầu và chân. Nhìn trận đấu trên màn hình lớn sau khi hiệu chuẩn. Nếu hai người đều dùng điện thoại làm camera, mỗi người ghép với màn hình của mình.

Điện thoại chạy MediaPipe tại chỗ và gửi lệnh cùng dữ liệu tay/chân đã rút gọn qua WebSocket. Video ở trên điện thoại. Khi tắt camera, chuyển ứng dụng hoặc mất tín hiệu, lệnh từ điện thoại trở về trung tính. Chọn **Disconnect phone** trên màn hình để cắt ghép. Link `localhost` chỉ dùng để kiểm thử trên cùng thiết bị. Mỗi thiết bị cần mở địa chỉ HTTPS dùng chung khi chơi tách máy.

## Điều khiển

- **Webcam toàn thân** · Chọn **Full body**, giữ cả gối và bàn chân trong khung, đứng yên để hiệu chuẩn. Bước sang ngang hoặc tiến/lùi để di chuyển. Khi hai chân đứng yên, avatar dừng đi. Avatar thể hiện bước chân và độ gập gối. Nếu camera mất dấu chân, điều khiển di chuyển bằng webcam tạm dừng.
- **Webcam nửa thân** · Chọn **Upper body** khi khung hình chật. Nghiêng thân để đi ngang và thay đổi nhẹ khoảng cách tới camera để tiến/lùi. Cả hai chế độ nhận cử chỉ tay để đánh và thủ.
- **Bàn phím** · WASD để di chuyển. Chạm nhanh Q hoặc E cho đòn nhẹ. Giữ Q hoặc E tới khi hiện **HEAVY READY** rồi thả để ra đòn mạnh. Giữ Shift khi bấm Q/E để nhắm đầu. Giữ Space để hủy tích lực và thủ.
- Hạ máu đối thủ về 0 hoặc dẫn máu khi hết giờ để thắng. Chọn **Rematch** ở cả hai máy để bắt đầu hiệp mới.

Server mô phỏng ở 60 Hz, gửi trạng thái đều ở 30 Hz và đẩy sớm khi có lệnh đánh được chấp nhận, thay đổi thủ hoặc va chạm. Điện thoại gửi lệnh trực tiếp vào mô phỏng. Màn hình dùng cùng pose để vẽ tại chỗ và nội suy đối thủ theo dao động mạng. [Nghiên cứu mocap và độ trễ](NGHIEN-CUU-REALTIME-MOCAP.md) ghi các phép đo thử và những phần cần xác minh trên thiết bị thật.

Với webcam, vai, khuỷu và cổ tay điều khiển găng. Server quét quỹ đạo găng quan sát được cùng chuyển động của đối thủ. Khi dùng bàn phím, game dựng quỹ đạo găng theo pha đánh. Vùng tiếp xúc đầu tiên quyết định kết quả. Đòn trúng làm đối thủ lùi và khựng ngắn.

Webcam phân loại đòn nhẹ, thường và mạnh theo tốc độ cổ tay tiến tới giữa hai khung nhận diện. Bàn phím dùng đòn nhẹ và mạnh. Máy chủ tự tính lực từ các mẫu pose hoặc thời gian giữ phím đã nhận. Hụt mất 0 HP và vẫn phải hồi đòn. Đối thủ thấy **CHARGING** khi người chơi giữ phím để tích lực.

| Kết quả | Nhẹ | Thường | Mạnh |
| --- | ---: | ---: | ---: |
| Trúng thân | 7 HP | 10 HP | 16 HP |
| Trúng đầu | 10 HP | 14 HP | 21 HP |
| Bị đỡ | 1 HP + 18 thủ | 1 HP + 28 thủ | 2 HP + 40 thủ |
| Vỡ thủ | 4 HP | 5 HP | 7 HP |
| Hồi đòn | 300 ms | 400 ms | 567 ms |

Đỡ thông thường giữ máu ở tối thiểu 1 HP. Vỡ thủ khiến người chơi mất khả năng thủ trong 0,7 giây. Đòn mạnh đẩy lùi rõ hơn và di chuyển chậm hơn trong pha hồi. Bạn có thể lùi khỏi tầm hoặc ra đòn chặn lúc đối thủ đang tích lực.

Thanh thủ bắt đầu ở 100 điểm. Hạ thủ để hồi sau khi ngừng nhận đòn, hoặc tiến lên giữ tầm khi đòn trúng đã đẩy đối thủ lùi. Tiếng vung găng, trúng thân, trúng đầu, đỡ, vỡ thủ và chuông hiệp được phát tại chỗ. Dùng **Sound on/off** để bật hoặc tắt. Chạy `npm test` để kiểm tra các ca va chạm, thủ và tính điểm.
