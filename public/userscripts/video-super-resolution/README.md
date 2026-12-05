# Video Super Resolution

启用支持 `GM.getValue` 和 `GM.setValue` 的用户脚本管理器，然后打开 [video-super-resolution.user.js](../video-super-resolution.user.js) 安装。视频增强需要安全上下文（通常是 HTTPS），以及支持 WebGPU `shader-f16` 和 `requestVideoFrameCallback` 的浏览器与设备。

脚本默认匹配所有 HTTP 和 HTTPS 网页。先播放一段 480p 或 720p 视频。把鼠标移到视频右上角，或在触屏上轻点视频，右上角会显示菜单。打开 **Presets**，选择 **Off** 或质量档位 **1–5**。鼠标悬停在预设按钮上可查看完整模型名。暂停时保留上一组实测 FPS。菜单折叠后，鼠标离开右上角或触屏闲置五秒才会隐藏按钮。面板显示原始和增强的分辨率、实测帧率，以及每两秒一格的平均帧处理耗时。跳过增强帧时，输出仍达 24 fps 的样本显示橙色，低于 24 fps 的样本显示红色。鼠标悬停在竖条上可以看该样本的总帧数和跳过比例。视频元素宽度达到视口 40% 才会显示菜单和恢复预设。预设由 Userscripts 按源视频短边分三档跨站保存（≤720p、721–1080p、>1080p），首次使用各档默认为 Off。这个原型处理页面中的普通 `<video>`。Safari 的原生视频全屏、受 DRM 保护的流、浏览器禁止取帧的跨域视频以及 iframe 播放器需要留在原始播放路径。

**1** 使用 [CuNNy VeryFast SOFT](https://github.com/funnyplanter/CuNNy/blob/906031bb00c15dd6a6bbbaa21c0eb0b724ca8437/mpv/soft/CuNNy-veryfast-SOFT.glsl)，针对抗锯齿和柔和画面训练。**2–5** 依次使用 [CuNNy 上游 DS 模型](https://github.com/funnyplanter/CuNNy/tree/906031bb00c15dd6a6bbbaa21c0eb0b724ca8437/mpv/ds) 的 Fast DS、4x12 DS、4x24 DS、8x32 DS。无法识别的已存预设按 Off 处理。

着色器由 [NijiLucid 1c9309b](https://github.com/chenmozhijin/NijiLucid/tree/1c9309bac94c991848c1b501eb34ce6642afdabf/src/engines/cunny/generated) 的 WGSL 改编，卷积和累加采用半精度，需要 WebGPU 的 `shader-f16`。五个预设都将增强的亮度与原始色度合成到 SDR 画布，输出固定为输入分辨率的两倍。GPU 忙时跳过待增强的帧。纹理尺寸超出设备上限时，面板会报错并显示原画。

脚本包装代码使用 MIT。生成的 CuNNy 着色器使用 LGPL-3.0-or-later。其对应源码及重建步骤见 [NijiLucid 的第三方声明](https://github.com/chenmozhijin/NijiLucid/blob/1c9309bac94c991848c1b501eb34ce6642afdabf/THIRD_PARTY_NOTICES.md#cunny)。许可全文见 [MIT](licenses/MIT.txt)、[LGPL-3.0-or-later](licenses/LGPL-3.0-or-later.txt) 和 [GPL-3.0](licenses/GPL-3.0.txt)。

## GPU 计算性能实验

在 `tests/video-super-resolution/` 下运行 `node run-bench.mjs --experiment=layers` 可以逐层比较 WebGPU 着色器，`node --test *.test.mjs` 会校验测试生成器与发布脚本生成的 WGSL 一致。以下数据来自本机 Apple GPU（Metal 3），用 headless Chrome 和 `timestamp-query` 测量两段视频，分别做 1920×1080 输入的 2× 超分和 640×360 输入的 4× 超分。

已上线的规则让使用 tile 且输出路数不超过 2 的层采用 16×8 workgroup，其余使用 8×8。三层的配对测量有较稳定的收益，VeryFast SOFT 的 luma（1→2）约快 15%，4x24 DS 的 6→1 约快 7%，8x32 DS 的 8→1 约快 12%。全局改成 16×8 时，8x32 DS 的 luma 层在试验中慢了约 10%。五个模型在测试帧上的输出与全 8×8 逐字节一致。逐层结果用于选择 workgroup，整帧收益和实时播放帧率需要分别测量。

### 试验结果与适用范围

- **线程粗化。** 让每线程算 2×1 或 2×2 个像素，可以复用权重并减少相邻 workgroup 重复加载的边界像素。在 8→8 层，部分带 tile 的粗化方案变慢约 84% 到 470%。把共享常量改回内联字面量后仍然较慢。结果与寄存器压力增大相符，同时这版也扩大了共享 tile。需要 GPU 性能计数器才能确认是否发生寄存器溢出及其影响。
- **输出分片。** 每个线程处理较少的输出通道，可以减少活跃的累加器。当前实现用多次 dispatch 读取同一份输入，使用 tile 时每次还要重新加载。收益随层变化，轻量 luma 层的额外开销尤其明显。
- **按行列加载 tile。** 扁平循环的除数在生成 WGSL 时固定，编译器可以化简。行列嵌套还改变了边界加载的线程分工，当前实现总体更慢。仅凭耗时无法拆分除模和线程分工各自的影响。
- **给小层也开 tile。** 2–3 路输入的测试层变慢约 18% 到 37%，而关闭 6→6、8→8 等重层的 tile 也会拖慢本机的测试。小层可能已从纹理缓存获得足够复用。特征层的 `inputs >= 6` 阈值适用于当前模型与测试设备。
- **合并 compute pass。** 合并可以减少 pass 边界开销，层间的纹理读写依赖仍在。改用相邻提交并交替顺序后，10 轮复测中各档整帧 GPU 耗时在约 -3% 到 +6% 之间，360p 的 VeryFast SOFT 4× 在另一次复测中到过 +17%；部分组合随测量顺序改变方向，没有稳定收益。
- **换 workgroup 形状。** 16×4、32×2 和 8×16 在配平测量顺序后没有显示出稳定收益。当前按层使用 8×8 和 16×8。
- **按显示尺寸缩小 canvas。** 1080p 复测中，单独的输出 pass 在 2× 画布上约 0.8–1.8 ms，1.1× 画布约 0.7–0.9 ms，而 1.5× 画布有一次反而更慢（1.7 ms）：收益不到 0.5 ms，且不随画布缩小单调变化。直接采样版相对双线性缩小的参考图，平均颜色通道偏差约为 1/255，峰值约为 44–52/255。这个实验的耗时覆盖输出 pass，浏览器合成和播放帧率需另测。实现还需要把目标尺寸传给着色器，例如通过 uniform。

### 测量注意事项

- 同一着色器分开跑整帧时曾测得 3.65、4.89 和 6.36 ms。GPU 频率漂移可能是原因之一。逐层实验把变体放在同一个 command buffer，再按轮比较比值。合并 pass 实验用相邻提交比较整帧，避免两条管线的工作相互重叠。
- 对比时应配平测量顺序。逐层实验轮转每个变体的位置，合并 pass 实验交替运行两种顺序。最初 16×4 的约 19% 降幅在配平后消失。
- render pass 的起始时间戳可能早于前面 compute pass 的结束时间。基准将重叠的 pass 记为 `n/a`，并单独报告从首个 pass 开始到最后一个 pass 结束的整帧 GPU 时间。画面对比用 `--experiment=verify`，出现像素差异或 GPU 错误时会返回非零退出码。
