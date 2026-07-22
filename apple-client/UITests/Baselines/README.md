# Apple 原生像素基线

该目录只存放经产品与设计共同批准的 XCUITest PNG 基线。文件名由设备、显示变体与页面组成，例如：

`iphone-16-pro-ios-18-5__standard__01-generator.png`

没有基线时，测试会把 `baseline-candidate__*.png` 保存到 `.xcresult` 供审核，但不会自行批准。正式发布设置 `SHICAI_REQUIRE_PIXEL_BASELINES=1`，任何缺失、尺寸变化、超过通道容差的像素变化或超过 1 px 的锚点偏移都会失败。
