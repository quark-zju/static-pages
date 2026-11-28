# Video Super Resolution

启用支持 `GM.getValue` 和 `GM.setValue` 的用户脚本管理器，然后打开 [video-super-resolution.user.js](../video-super-resolution.user.js) 安装。视频增强需要安全上下文（通常是 HTTPS），以及支持 WebGPU `shader-f16` 和 `requestVideoFrameCallback` 的浏览器与设备。

脚本默认匹配所有 HTTP 和 HTTPS 网页。先播放一段 480p 或 720p 视频。把鼠标移到视频右上角，或在触屏上轻点视频，右上角会显示菜单。打开 **Presets**，选择 **Off** 或质量档位 **1–5**。鼠标悬停在预设按钮上可查看完整模型名。暂停时保留上一组实测 FPS。菜单折叠后，鼠标离开右上角或触屏闲置五秒才会隐藏按钮。面板显示原始和增强的分辨率、实测帧率，以及每两秒一格的平均帧处理耗时。跳过增强帧时，输出仍达 24 fps 的样本显示橙色，低于 24 fps 的样本显示红色。鼠标悬停在竖条上可以看该样本的总帧数和跳过比例。视频元素宽度达到视口 40% 才会显示菜单和恢复预设。预设由 Userscripts 按源视频短边分三档跨站保存（≤720p、721–1080p、>1080p），首次使用各档默认为 Off。这个原型处理页面中的普通 `<video>`。Safari 的原生视频全屏、受 DRM 保护的流、浏览器禁止取帧的跨域视频以及 iframe 播放器需要留在原始播放路径。

**1** 使用 [CuNNy VeryFast SOFT](https://github.com/funnyplanter/CuNNy/blob/906031bb00c15dd6a6bbbaa21c0eb0b724ca8437/mpv/soft/CuNNy-veryfast-SOFT.glsl)，针对抗锯齿和柔和画面训练。**2–5** 依次使用 [CuNNy 上游 DS 模型](https://github.com/funnyplanter/CuNNy/tree/906031bb00c15dd6a6bbbaa21c0eb0b724ca8437/mpv/ds) 的 Fast DS、4x12 DS、4x24 DS、8x32 DS。无法识别的已存预设按 Off 处理。

着色器由 [NijiLucid 1c9309b](https://github.com/chenmozhijin/NijiLucid/tree/1c9309bac94c991848c1b501eb34ce6642afdabf/src/engines/cunny/generated) 的 WGSL 改编，卷积和累加采用半精度，需要 WebGPU 的 `shader-f16`。五个预设都将增强的亮度与原始色度合成到 SDR 画布，输出固定为输入分辨率的两倍。GPU 忙时跳过待增强的帧。纹理尺寸超出设备上限时，面板会报错并显示原画。

脚本包装代码使用 MIT。生成的 CuNNy 着色器使用 LGPL-3.0-or-later。其对应源码及重建步骤见 [NijiLucid 的第三方声明](https://github.com/chenmozhijin/NijiLucid/blob/1c9309bac94c991848c1b501eb34ce6642afdabf/THIRD_PARTY_NOTICES.md#cunny)。许可全文见 [MIT](licenses/MIT.txt)、[LGPL-3.0-or-later](licenses/LGPL-3.0-or-later.txt) 和 [GPL-3.0](licenses/GPL-3.0.txt)。
