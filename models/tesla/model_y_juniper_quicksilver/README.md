# Model Y 焕新版 · 快银五座

[打开 Blender 工程](Tesla_Model_Y_Juniper_Long_Range_Quicksilver.blend)。整车采用 **joyemeng** 的 *Tesla Model Y 2025*，使用 **AIWrapLab** 整理的 2025 Premium 五座版本。车身、原生轮毂、制动系统、灯组、五座内饰和原有层级均保留。摄影棚提供车头、车尾、侧面和车轮等六个检查机位。[joyemeng 原作](https://sketchfab.com/3d-models/tesla-model-y-2025-a66f7673a09d4fcb84d37111433f05a9) · [AIWrapLab 的改动与署名](https://aiwraplab.com/model-credits) · [CC BY 4.0 许可](https://creativecommons.org/licenses/by/4.0/)

## 配置与精度

- 车漆按快银 PN00 设置，座椅、门饰和顶棚采用深色。整车保留前后显示屏、方向盘按键、中央扶手、安全带和带扣。两屏设为停车熄屏。工程内打包皮革与织物微纹理各一张。
- 车辆包含 623 个对象、269 个网格和 1,627,302 个三角面。已与下载的完整模型逐个比对网格坐标、拓扑、UV、父子层级和装配姿态。车辆整体旋转、平移至本项目摄影棚。适配包括快银漆、玻璃、灯具、轮毂表面和内饰材质。
- 模型包围盒约为 4,766 × 2,140 × 1,637 mm，宽度含后视镜。20 英寸 Helix 2.0 是目标配置，模型沿用作者的原生轮毂和轮胎几何。四轮外径均约 740 mm、宽约 260 mm。目标规格 255/40R20 名义外径为 712 mm。[Tesla 中国配置器](https://www.tesla.cn/modely/design#overview) · [Tesla 轮胎规格](https://service.tesla.com/docs/ModelY/ServiceManual/2025/zh-cn/GUID-92AB1F42-7358-45AD-BACC-90A41BB3E715.html)

## 导出车辆 GLB

在当前目录执行下列命令，得到只含车辆的 GLB。摄影棚、灯光和相机留在 Blender 工程中。

```sh
blender -b Tesla_Model_Y_Juniper_Long_Range_Quicksilver.blend --python-exit-code 1 -P export_glb.py -- Model_Y.glb
```
