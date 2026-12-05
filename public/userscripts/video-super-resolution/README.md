# Video Super Resolution

启用支持 `GM.getValue` 和 `GM.setValue` 的用户脚本管理器，然后打开 [video-super-resolution.user.js](../video-super-resolution.user.js) 安装。视频增强需要安全上下文（通常是 HTTPS），以及支持 WebGPU `shader-f16` 和 `requestVideoFrameCallback` 的浏览器与设备。

脚本默认匹配所有 HTTP 和 HTTPS 网页。先播放一段 480p 或 720p 视频。把鼠标移到视频右上角，或在触屏上轻点视频，右上角会显示菜单。打开 **Presets**，选择 **Off** 或质量档位 **1–5**。鼠标悬停在预设按钮上可查看完整模型名。暂停时保留上一组实测 FPS。菜单折叠后，鼠标离开右上角或触屏闲置五秒才会隐藏按钮。面板显示原始和增强的分辨率、实测帧率，以及每两秒一格的平均帧处理耗时。跳过增强帧时，输出仍达 24 fps 的样本显示橙色，低于 24 fps 的样本显示红色。鼠标悬停在竖条上可以看该样本的总帧数和跳过比例。视频元素宽度达到视口 40% 才会显示菜单和恢复预设。预设由 Userscripts 按源视频短边分三档跨站保存（≤720p、721–1080p、>1080p），首次使用各档默认为 Off。这个原型处理页面中的普通 `<video>`。Safari 的原生视频全屏、受 DRM 保护的流、浏览器禁止取帧的跨域视频以及 iframe 播放器需要留在原始播放路径。

**1** 使用 [CuNNy VeryFast SOFT](https://github.com/funnyplanter/CuNNy/blob/906031bb00c15dd6a6bbbaa21c0eb0b724ca8437/mpv/soft/CuNNy-veryfast-SOFT.glsl)，针对抗锯齿和柔和画面训练。**2–5** 依次使用 [CuNNy 上游 DS 模型](https://github.com/funnyplanter/CuNNy/tree/906031bb00c15dd6a6bbbaa21c0eb0b724ca8437/mpv/ds) 的 Fast DS、4x12 DS、4x24 DS、8x32 DS。无法识别的已存预设按 Off 处理。

着色器由 [NijiLucid 1c9309b](https://github.com/chenmozhijin/NijiLucid/tree/1c9309bac94c991848c1b501eb34ce6642afdabf/src/engines/cunny/generated) 的 WGSL 改编，卷积和累加采用半精度，需要 WebGPU 的 `shader-f16`。五个预设都将增强的亮度与原始色度合成到 SDR 画布，输出固定为输入分辨率的两倍。GPU 忙时跳过待增强的帧。纹理尺寸超出设备上限时，面板会报错并显示原画。

脚本包装代码使用 MIT。生成的 CuNNy 着色器使用 LGPL-3.0-or-later。其对应源码及重建步骤见 [NijiLucid 的第三方声明](https://github.com/chenmozhijin/NijiLucid/blob/1c9309bac94c991848c1b501eb34ce6642afdabf/THIRD_PARTY_NOTICES.md#cunny)。许可全文见 [MIT](licenses/MIT.txt)、[LGPL-3.0-or-later](licenses/LGPL-3.0-or-later.txt) 和 [GPL-3.0](licenses/GPL-3.0.txt)。

## GPU 计算性能实验

`tests/video-super-resolution/` 下有一个无依赖的基准：在 headless Chrome 里用 `--remote-debugging-pipe` 驱动真实的 WebGPU 管线，用 `timestamp-query` 逐 pass 计时。运行 `node run-bench.mjs --experiment=layers`，需要能访问真实 GPU 的 Chrome；`node --test *.test.mjs` 校验生成器与线上脚本逐字节一致。下面的数字来自 1920×1080（2×）和 640×360（4×）两段测试视频，在 Apple GPU（Metal 3）上测得。

已上线：带 tile 且输出路数不超过 2 的层改用 16×8 workgroup（`convolutionWorkgroup`），其余保持 8×8。受益的只有三层：VeryFast SOFT 的 luma（1→2）约 -15%，4x24 DS 的 6→1 约 -7%，8x32 DS 的 8→1 约 -12%，其余层都在 ±2% 的噪声内。整帧 compute 时间 VeryFast SOFT 约 -5%，其余档位基本持平。全局改成 16×8 会让 8x32 DS 的 luma 层变慢约 10%，所以按层选择。五个模型的输出与 8×8 逐字节一致。

实测无效、不必重复尝试的改动：

- 线程粗化（每线程算 2×1 或 2×2 个像素并复用权重常量）：8→8 层变慢 84% 到 470%。把常量改成内联、不复用的对照同样慢 78%，说明瓶颈是每线程累加器翻倍，而不是常量加载。
- 输出分片（每线程只算一半输出通道）：8→8 层 -3.7%，6→6 层 +6.3%，luma 层 +305%，随层变化，没有稳定收益。
- 把 tile 装载循环改成按行列嵌套以去掉整数除模：带 tile 的层变慢 6% 到 92%。扁平循环里的常量除法已经被编译器强度削减。
- 给 2–3 路输入的小层也开 tile（重测 `inputs >= 6` 阈值）：变慢 18% 到 37%，现有阈值是对的。
- 合并 compute pass：位置校正后收益在 -6% 到 +10% 之间，符号不稳定。
- workgroup 形状 16×4、32×2、8×16：修掉位置偏差后都在 ±1% 内。
- 按显示尺寸缩小 canvas：1080p 下每帧省不到 1 ms，输出不再逐字节一致（平均偏差约 1/255），并且需要在 resize 时重编译或新增 uniform binding。

顺带确认：关掉 tile 缓存会让 6→6、8→8 这类重层变慢 20% 到 30%。

测量方法上有三个坑，改基准或复现时要注意：

- 整帧耗时不可靠。同一份 shader 连跑三次得到 3.65、4.89、6.36 ms，GPU 频率漂移带来约 ±40% 的噪声。比较变体时要把各变体放进同一个 command buffer，按迭代求比值。
- 轮转顺序必须配平。同一帧里靠后的那条链总是更快（位置偏差 1.02 到 1.29），所以每轮要覆盖每个位置一次。最初没有配平，把 16×4 的 -19% 假象放了出来，配平后回到 ±1%。
- render pass 的起始时间戳可能早于前面 compute pass 的结束时间，因此 render pass 的区间不能单独计入；`timing.js` 的 `measureTimestamps` 会把这种区间记为 null。
